//! The music and chat boxes on Windows: one thread owns both windows, reads
//! what plays (the system media controls, once a second), the lyrics
//! (LRCLIB, once per song) and the chat (Twitch, as messages come), and
//! draws a box again only when what it shows changes.

use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use heronite_data::paths::AppPaths;
use heronite_data::stream_prefs::{BoxPrefs, StreamPrefs};
use tiny_skia::Pixmap;
use windows_sys::Win32::Foundation::POINT;
use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY};
use windows_sys::Win32::UI::WindowsAndMessaging::{DispatchMessageW, PeekMessageW, TranslateMessage, MSG, PM_REMOVE};

use super::lyrics::{self, Lyrics};
use super::render::{self, Message, Song};
use super::twitch::TwitchChat;
use super::window::{self, Event, LayeredBox};

/// Which box.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Which {
    Music,
    Chat,
}

enum Cmd {
    Game { running: bool, pid: Option<u32> },
    /// FPSgames' window opened or closed (to the tray).
    Window(bool),
    Move(Option<Which>),
    Changed,
    Quit,
}

/// The boxes, for the whole life of the app. Cheap to clone.
#[derive(Clone)]
pub struct StreamOverlays {
    tx: Sender<Cmd>,
    prefs: Arc<Mutex<StreamPrefs>>,
    moving: Arc<Mutex<Option<Which>>>,
    app: AppPaths,
    _thread: Arc<ThreadGuard>,
}

struct ThreadGuard {
    tx: Sender<Cmd>,
    thread: Mutex<Option<JoinHandle<()>>>,
}

impl Drop for ThreadGuard {
    fn drop(&mut self) {
        // Not waited for: quitting must never hang on a box (the process
        // ending takes its windows with it).
        let _ = self.tx.send(Cmd::Quit);
        drop(self.thread.lock().unwrap().take());
    }
}

impl StreamOverlays {
    pub fn start(app: AppPaths, lyrics_cache: PathBuf) -> Self {
        let prefs = Arc::new(Mutex::new(StreamPrefs::load(&app)));
        let moving = Arc::new(Mutex::new(None));
        let (tx, rx) = mpsc::channel();
        let (p, m, a) = (prefs.clone(), moving.clone(), app.clone());
        let thread = std::thread::Builder::new().name("stream-boxes".into()).spawn(move || run(rx, &p, &m, &a, lyrics_cache)).ok();
        let guard = Arc::new(ThreadGuard { tx: tx.clone(), thread: Mutex::new(thread) });
        Self { tx, prefs, moving, app, _thread: guard }
    }

    /// The options as they are now (a box dragged changes them too).
    pub fn prefs(&self) -> StreamPrefs {
        self.prefs.lock().unwrap().clone()
    }

    /// Changes the options, saves them and redraws.
    pub fn change(&self, f: impl FnOnce(&mut StreamPrefs)) {
        let snapshot = {
            let mut p = self.prefs.lock().unwrap();
            f(&mut p);
            p.clone()
        };
        if let Err(e) = snapshot.save(&self.app) {
            log::warn!("stream: saving the options: {e:#}");
        }
        let _ = self.tx.send(Cmd::Changed);
    }

    pub fn game(&self, running: bool, pid: Option<u32>) {
        let _ = self.tx.send(Cmd::Game { running, pid });
    }

    /// FPSgames' window was opened or closed: with it closed the boxes only
    /// show while a game runs, whatever "without a game" says.
    pub fn window(&self, open: bool) {
        let _ = self.tx.send(Cmd::Window(open));
    }

    /// The app is quitting: the boxes go now.
    pub fn quit(&self) {
        let _ = self.tx.send(Cmd::Quit);
    }

    /// Starts moving a box (or stops, with `None`).
    pub fn set_moving(&self, which: Option<Which>) {
        *self.moving.lock().unwrap() = which;
        let _ = self.tx.send(Cmd::Move(which));
    }

    pub fn moving(&self) -> Option<Which> {
        *self.moving.lock().unwrap()
    }
}

fn sample_song() -> Song {
    Song {
        title: "Tu canción".into(),
        artist: "Artista".into(),
        lines: Some((String::new(), "Aquí va la letra de lo que suena".into(), "y aquí la siguiente línea".into())),
        note: String::new(),
        progress: Some(0.35),
    }
}

fn sample_chat() -> Vec<Message> {
    vec![
        Message { name: "FPSgames".into(), color: "#9b8cff".into(), text: "Así se verá tu chat".into() },
        Message { name: "espectador".into(), color: "#1e90ff".into(), text: "Arrástralo donde quieras".into() },
        Message { name: "otro_más".into(), color: "#ff69b4".into(), text: "GG".into() },
    ]
}

/// The work area of the game's monitor (else the primary one).
fn work_area(game_pid: Option<u32>) -> (i32, i32, i32, i32) {
    // SAFETY: plain monitor queries.
    unsafe {
        let monitor = match game_pid.and_then(crate::game_window::window) {
            Some(h) => MonitorFromWindow(h.get() as _, MONITOR_DEFAULTTOPRIMARY),
            None => MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY),
        };
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(monitor, &mut info) == 0 {
            return (0, 0, 1920, 1040);
        }
        let r = info.rcWork;
        (r.left, r.top, r.right, r.bottom)
    }
}

fn place(b: &BoxPrefs, size: (u32, u32), game_pid: Option<u32>) -> (i32, i32) {
    let (l, t, r, btm) = work_area(game_pid);
    let (w, h) = (size.0 as i32, size.1 as i32);
    const M: i32 = 16;
    match b.corner.as_str() {
        "free" => (b.x.clamp(l - w + 40, r - 40), b.y.clamp(t, btm - 40)),
        "top-left" => (l + M, t + M),
        "bottom-left" => (l + M, btm - h - M),
        "bottom-right" => (r - w - M, btm - h - M),
        _ => (r - w - M, t + M),
    }
}

/// What is playing, kept between the once-a-second reads.
#[derive(Default)]
struct Playing {
    key: String,
    title: String,
    artist: String,
    playing: bool,
    position_ms: u64,
    duration_ms: u64,
    read_at: Option<Instant>,
    cover: Option<Pixmap>,
    lyrics: Option<Lyrics>,
    lyrics_wanted: bool,
    searching: bool,
}

impl Playing {
    fn seconds_now(&self) -> f64 {
        let extra = if self.playing { self.read_at.map(|t| t.elapsed().as_secs_f64()).unwrap_or(0.) } else { 0. };
        self.position_ms as f64 / 1000. + extra
    }

    fn song(&self) -> Song {
        let now = self.seconds_now();
        let lines = self.lyrics.as_ref().and_then(|l| l.at(now));
        let note = match &self.lyrics {
            _ if lines.is_some() => String::new(),
            Some(l) if l.instrumental => "Instrumental".into(),
            Some(l) if l.plain => "Letra sin sincronizar".into(),
            Some(_) => "Sin letra".into(),
            None if self.searching => "Buscando letra…".into(),
            None => "Sin letra".into(),
        };
        let progress = (self.duration_ms > 0).then(|| (now * 1000. / self.duration_ms as f64) as f32);
        Song { title: self.title.clone(), artist: self.artist.clone(), lines, note, progress }
    }
}

fn run(rx: Receiver<Cmd>, prefs: &Mutex<StreamPrefs>, moving_slot: &Mutex<Option<Which>>, app: &AppPaths, cache: PathBuf) {
    let mut music_box: Option<LayeredBox> = None;
    let mut chat_box: Option<LayeredBox> = None;
    let mut games = 0u32;
    let mut game_pid: Option<u32> = None;
    let mut moving: Option<Which> = None;
    let mut window_open = true;
    let mut chat: Option<TwitchChat> = None;
    let mut playing = Playing::default();
    let (lyrics_tx, lyrics_rx) = mpsc::channel::<(String, Option<Lyrics>)>();
    let mut last_media = Instant::now() - Duration::from_secs(10);
    let mut last_fullscreen = Instant::now() - Duration::from_secs(10);
    let mut fullscreen = false;
    let mut music_key = String::new();
    let mut chat_key = String::new();
    let mut force = true;

    loop {
        // SAFETY: this thread's message queue; `msg` is a local.
        unsafe {
            let mut msg: MSG = std::mem::zeroed();
            while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        while let Ok(cmd) = rx.try_recv() {
            match cmd {
                Cmd::Quit => {
                    if let Some(b) = music_box.as_mut() {
                        b.hide();
                    }
                    if let Some(b) = chat_box.as_mut() {
                        b.hide();
                    }
                    return;
                }
                Cmd::Game { running: true, pid } => {
                    games += 1;
                    game_pid = pid.or(game_pid);
                }
                Cmd::Game { running: false, .. } => {
                    games = games.saturating_sub(1);
                    if games == 0 {
                        game_pid = None;
                    }
                }
                Cmd::Move(w) => {
                    moving = w;
                    for (b, which) in [(&music_box, Which::Music), (&chat_box, Which::Chat)] {
                        if let Some(b) = b {
                            b.set_movable(moving == Some(which));
                        }
                    }
                }
                Cmd::Window(open) => {
                    window_open = open;
                    if !open {
                        // Nobody left to press "Done": the move ends here.
                        moving = None;
                        *moving_slot.lock().unwrap() = None;
                        for bx in [&music_box, &chat_box].into_iter().flatten() {
                            bx.set_movable(false);
                        }
                    }
                }
                Cmd::Changed => {}
            }
            force = true;
        }

        // A box dragged, resized with the wheel, or done.
        for (hwnd, ev) in window::take_events() {
            let which = if music_box.as_ref().is_some_and(|b| b.hwnd as isize == hwnd) { Which::Music } else { Which::Chat };
            let pos = if which == Which::Music { music_box.as_ref() } else { chat_box.as_ref() }.map(|b| b.position());
            let mut p = prefs.lock().unwrap();
            let b = if which == Which::Music { &mut p.music } else { &mut p.chat };
            match ev {
                Event::Moved => {
                    if let Some((x, y)) = pos {
                        b.corner = "free".into();
                        // Without the dashed frame of the move mode.
                        b.x = x + 4;
                        b.y = y + 4;
                    }
                }
                Event::Wheel(d) => {
                    if let Some((x, y)) = pos {
                        b.corner = "free".into();
                        b.x = x + 4;
                        b.y = y + 4;
                    }
                    b.scale = (b.scale as i32 + d * 10).clamp(60, 200) as u32;
                }
                Event::Done => {
                    moving = None;
                    *moving_slot.lock().unwrap() = None;
                    for bx in [&music_box, &chat_box].into_iter().flatten() {
                        bx.set_movable(false);
                    }
                }
            }
            let snapshot = p.clone();
            drop(p);
            if let Err(e) = snapshot.save(app) {
                log::warn!("stream: saving the position: {e:#}");
            }
            force = true;
        }

        let p = prefs.lock().unwrap().clone();
        let active = games > 0 || (p.without_game && window_open);

        if last_fullscreen.elapsed() >= Duration::from_secs(2) {
            last_fullscreen = Instant::now();
            let now = heronite_platform::overlay_window::exclusive_fullscreen();
            if now != fullscreen {
                fullscreen = now;
                force = true;
            }
        }

        // ---- music
        let want_music = (p.music.on && active) || moving == Some(Which::Music);
        if want_music && !fullscreen && last_media.elapsed() >= Duration::from_secs(1) {
            last_media = Instant::now();
            let key_now = playing.key.clone();
            let sessions = heronite_platform::media::sessions(|s| format!("{}|{}", s.title, s.artist) != key_now).unwrap_or_default();
            let best = sessions
                .iter()
                .filter(|s| !s.title.is_empty())
                .max_by_key(|s| (s.playback == heronite_platform::media::Playback::Playing, s.current));
            match best {
                Some(s) => {
                    let key = format!("{}|{}", s.title, s.artist);
                    if key != playing.key {
                        playing = Playing {
                            key: key.clone(),
                            title: s.title.clone(),
                            artist: s.artist.clone(),
                            cover: s.thumbnail.as_deref().and_then(render::decode_cover),
                            lyrics_wanted: true,
                            ..Default::default()
                        };
                    } else if playing.cover.is_none() {
                        if let Some(c) = s.thumbnail.as_deref().and_then(render::decode_cover) {
                            playing.cover = Some(c);
                            force = true;
                        }
                    }
                    playing.playing = s.playback == heronite_platform::media::Playback::Playing;
                    playing.position_ms = s.position_ms;
                    playing.duration_ms = s.duration_ms;
                    playing.read_at = Some(Instant::now());
                }
                None => playing = Playing::default(),
            }
            if playing.lyrics_wanted && !playing.searching {
                playing.lyrics_wanted = false;
                playing.searching = true;
                let (tx, key, title, artist, dur, dir) = (
                    lyrics_tx.clone(),
                    playing.key.clone(),
                    playing.title.clone(),
                    playing.artist.clone(),
                    (playing.duration_ms > 0).then_some(playing.duration_ms / 1000),
                    cache.clone(),
                );
                std::thread::spawn(move || {
                    let found = lyrics::fetch(&dir, &title, &artist, dur);
                    let _ = tx.send((key, found));
                });
            }
        }
        while let Ok((key, found)) = lyrics_rx.try_recv() {
            if key == playing.key {
                playing.searching = false;
                playing.lyrics = Some(found.unwrap_or_default());
            }
        }
        let show_music = !fullscreen && (moving == Some(Which::Music) || (want_music && !playing.title.is_empty()));
        if show_music {
            let mv = moving == Some(Which::Music);
            let song = if mv && playing.title.is_empty() { sample_song() } else { playing.song() };
            // The bar moves in 1 % steps: no redraw for less.
            let key = format!(
                "{}|{}|{:?}|{}|{:?}|{}|{}|{}|{}",
                p.music.style,
                p.music.scale,
                song.lines,
                song.note,
                song.progress.map(|t| (t * 100.) as i32),
                song.title,
                playing.cover.is_some(),
                mv,
                p.music.corner
            );
            if force || key != music_key {
                music_key = key;
                let img = render::music(&p.music.style, &song, playing.cover.as_ref(), p.music.scale as f32 / 100.);
                let img = if mv { render::move_frame(&img) } else { img };
                if music_box.is_none() {
                    music_box = LayeredBox::new("FPSgames música");
                    if let Some(b) = &music_box {
                        b.set_movable(mv);
                    }
                }
                if let Some(b) = music_box.as_mut() {
                    let (x, y) = if mv && b.shown() {
                        b.position()
                    } else {
                        let (x, y) = place(&p.music, (img.width(), img.height()), game_pid);
                        if mv {
                            (x - 4, y - 4)
                        } else {
                            (x, y)
                        }
                    };
                    b.show(&img, x, y);
                }
            }
        } else if let Some(b) = music_box.as_mut() {
            b.hide();
            music_key.clear();
        }

        // ---- chat
        let channel = p.twitch_channel.trim().to_lowercase();
        let want_chat = p.chat.on && active && !channel.is_empty();
        if want_chat && chat.as_ref().is_none_or(|c| c.channel != channel) {
            chat = Some(TwitchChat::start(&channel));
            force = true;
        } else if !want_chat && chat.is_some() && moving != Some(Which::Chat) {
            chat = None;
        }
        let show_chat = !fullscreen && (moving == Some(Which::Chat) || want_chat);
        if show_chat {
            let mv = moving == Some(Which::Chat);
            let title = format!("TWITCH · {}", if channel.is_empty() { "tu_canal" } else { channel.as_str() });
            let mut msgs = chat.as_ref().map(|c| c.recent(8, Duration::from_secs(90))).unwrap_or_default();
            if mv && msgs.is_empty() {
                msgs = sample_chat();
            }
            // Messages also go away after a while: check every couple of seconds.
            let key = format!(
                "{}|{}|{}|{}|{}|{}|{}",
                p.chat.style,
                p.chat.scale,
                chat.as_ref().map(|c| c.serial()).unwrap_or(0),
                msgs.len(),
                mv,
                p.chat.corner,
                title
            );
            if force || key != chat_key {
                chat_key = key;
                let img = render::chat(&p.chat.style, &title, &msgs, p.chat.scale as f32 / 100.);
                let img = if mv { render::move_frame(&img) } else { img };
                if chat_box.is_none() {
                    chat_box = LayeredBox::new("FPSgames chat");
                    if let Some(b) = &chat_box {
                        b.set_movable(mv);
                    }
                }
                if let Some(b) = chat_box.as_mut() {
                    let (x, y) = if mv && b.shown() {
                        b.position()
                    } else {
                        let (x, y) = place(&p.chat, (img.width(), img.height()), game_pid);
                        if mv {
                            (x - 4, y - 4)
                        } else {
                            (x, y)
                        }
                    };
                    b.show(&img, x, y);
                }
            }
        } else if let Some(b) = chat_box.as_mut() {
            b.hide();
            chat_key.clear();
        }

        force = false;
        // Faster while something shows or is being moved; idle otherwise.
        let busy = show_music || show_chat || moving.is_some();
        std::thread::sleep(Duration::from_millis(if busy { 100 } else { 500 }));
    }
}
