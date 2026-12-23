//! A Twitch channel's chat, read anonymously (`justinfan`, the same way the
//! web player does before you log in): no account, no token, only the
//! channel's name.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use super::render::Message;

const HOST: &str = "irc.chat.twitch.tv:6667";
const KEEP: usize = 40;

struct Shared {
    stop: AtomicBool,
    messages: Mutex<VecDeque<(Instant, Message)>>,
    /// Bumped by every message: the box redraws when it changes.
    serial: AtomicU64,
    connected: AtomicBool,
}

/// Reading a channel until dropped.
pub struct TwitchChat {
    pub channel: String,
    shared: Arc<Shared>,
    thread: Option<JoinHandle<()>>,
}

impl TwitchChat {
    pub fn start(channel: &str) -> Self {
        let channel = channel.trim().trim_start_matches('#').trim_start_matches("https://www.twitch.tv/").trim_start_matches("twitch.tv/").to_lowercase();
        let shared = Arc::new(Shared {
            stop: AtomicBool::new(false),
            messages: Mutex::new(VecDeque::new()),
            serial: AtomicU64::new(0),
            connected: AtomicBool::new(false),
        });
        let (s, ch) = (shared.clone(), channel.clone());
        let thread = std::thread::Builder::new().name("twitch-chat".into()).spawn(move || run(&s, &ch)).ok();
        Self { channel, shared, thread }
    }

    /// The last `n` messages younger than `max_age`.
    pub fn recent(&self, n: usize, max_age: Duration) -> Vec<Message> {
        let list = self.shared.messages.lock().unwrap();
        let now = Instant::now();
        let mut out: Vec<Message> = list.iter().rev().filter(|(t, _)| now.duration_since(*t) <= max_age).take(n).map(|(_, m)| m.clone()).collect();
        out.reverse();
        out
    }

    pub fn serial(&self) -> u64 {
        self.shared.serial.load(Ordering::Relaxed)
    }

    pub fn connected(&self) -> bool {
        self.shared.connected.load(Ordering::Relaxed)
    }
}

impl Drop for TwitchChat {
    fn drop(&mut self) {
        // The thread sees it within half a second; not waited for (a slow
        // connection must not hold anything up).
        self.shared.stop.store(true, Ordering::Relaxed);
        drop(self.thread.take());
    }
}

fn run(shared: &Shared, channel: &str) {
    let mut wait = 2;
    while !shared.stop.load(Ordering::Relaxed) {
        if let Err(e) = session(shared, channel) {
            log::info!("twitch: {e}; connecting again in {wait} s");
        }
        shared.connected.store(false, Ordering::Relaxed);
        for _ in 0..wait * 10 {
            if shared.stop.load(Ordering::Relaxed) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        wait = (wait * 2).min(60);
    }
}

fn session(shared: &Shared, channel: &str) -> std::io::Result<()> {
    let mut stream = TcpStream::connect(HOST)?;
    stream.set_read_timeout(Some(Duration::from_millis(500)))?;
    let nick = format!("justinfan{}", 10_000 + std::process::id() % 80_000);
    write!(stream, "CAP REQ :twitch.tv/tags twitch.tv/commands\r\nPASS SCHMOOPIIE\r\nNICK {nick}\r\nJOIN #{channel}\r\n")?;
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    loop {
        if shared.stop.load(Ordering::Relaxed) {
            return Ok(());
        }
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => return Err(std::io::Error::other("Twitch closed the connection")),
            Ok(_) => {}
            Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => continue,
            Err(e) => return Err(e),
        }
        let l = line.trim_end();
        if let Some(rest) = l.strip_prefix("PING") {
            write!(stream, "PONG{rest}\r\n")?;
            continue;
        }
        if l.contains(" 366 ") || l.contains(" ROOMSTATE ") {
            shared.connected.store(true, Ordering::Relaxed);
        }
        if let Some(m) = parse_privmsg(l) {
            let mut list = shared.messages.lock().unwrap();
            list.push_back((Instant::now(), m));
            while list.len() > KEEP {
                list.pop_front();
            }
            shared.serial.fetch_add(1, Ordering::Relaxed);
        }
    }
}

/// `@tags :nick!nick@host PRIVMSG #chan :text` → the message.
pub fn parse_privmsg(line: &str) -> Option<Message> {
    let (tags, rest) = match line.strip_prefix('@') {
        Some(r) => r.split_once(' ')?,
        None => ("", line),
    };
    let rest = rest.strip_prefix(':')?;
    let (prefix, rest) = rest.split_once(' ')?;
    let rest = rest.strip_prefix("PRIVMSG ")?;
    let (_chan, text) = rest.split_once(" :")?;
    let tag = |k: &str| tags.split(';').find_map(|t| t.strip_prefix(k).and_then(|v| v.strip_prefix('='))).unwrap_or("");
    let login = prefix.split('!').next().unwrap_or(prefix);
    let name = match tag("display-name") {
        "" => login.to_string(),
        d => d.replace("\\s", " "),
    };
    // `/me` arrives wrapped in ACTION.
    let text = text.strip_prefix("\u{1}ACTION ").map(|t| t.trim_end_matches('\u{1}')).unwrap_or(text);
    Some(Message { name, color: tag("color").to_string(), text: text.to_string() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_message_with_tags() {
        let m = parse_privmsg("@badge-info=;color=#FF69B4;display-name=Luna_GG;emotes= :luna_gg!luna_gg@luna_gg.tmi.twitch.tv PRIVMSG #nova :GG wp").unwrap();
        assert_eq!(m, Message { name: "Luna_GG".into(), color: "#FF69B4".into(), text: "GG wp".into() });
        let m = parse_privmsg(":x!x@x.tmi.twitch.tv PRIVMSG #nova :\u{1}ACTION baila\u{1}").unwrap();
        assert_eq!((m.name.as_str(), m.text.as_str()), ("x", "baila"));
        assert!(parse_privmsg(":tmi.twitch.tv 001 justinfan1 :Welcome").is_none());
    }
}
