// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Nova_323 (FPSedit)

//! FPSedit's "Destacados de directo": the best moments of a stream's VOD,
//! found and cut into clips.
//!
//! A link goes in. yt-dlp, shipped beside the program, downloads the video;
//! a Twitch VOD's chat is read from Twitch's own API, and a YouTube one's
//! from the live chat yt-dlp saves beside it. Each second of the stream is
//! then scored by how much the chat moved (messages, laughs, emotes, "clip")
//! and how loud the stream got against its own usual level, the peaks a
//! minute apart are taken, and ffmpeg, shipped too, cuts each one into its
//! own file - and, when asked, a vertical 9:16 copy for shorts and reels.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

/// One moment found.
#[derive(Clone, Debug)]
pub struct Highlight {
    /// Where the clip starts and ends in the VOD, in seconds.
    pub start: f64,
    pub end: f64,
    /// 0..100, the best moment of the stream near 100.
    pub score: f64,
    /// Why it was picked, in words.
    pub reason: String,
    /// The cut file, and the vertical one when asked for.
    pub file: Option<PathBuf>,
    pub vertical: Option<PathBuf>,
}

/// What a search was asked for.
pub struct Request {
    pub url: String,
    /// How many clips at most.
    pub count: usize,
    /// Also a 9:16 copy of each.
    pub vertical: bool,
    /// Where the run's folder goes.
    pub out_root: PathBuf,
}

/// The finished search: the folder its files are in and the moments.
pub struct Found {
    pub folder: PathBuf,
    pub video: PathBuf,
    pub highlights: Vec<Highlight>,
}

/// A program shipped beside FPSedit, or the one on the PATH.
fn tool(name: &str) -> PathBuf {
    let file = if cfg!(windows) { format!("{name}.exe") } else { name.to_owned() };
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        for candidate in [dir.join(&file), dir.join("tools").join(&file)] {
            if candidate.is_file() {
                return candidate;
            }
        }
    }
    PathBuf::from(file)
}

fn command(name: &str) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(tool(name));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window flashing up over the editor.
        command.creation_flags(0x0800_0000);
    }
    command
}

/// Runs the whole search, telling `say` how it goes (a line of text and,
/// when known, a fraction done).
pub fn find(request: &Request, say: &dyn Fn(&str, Option<f32>)) -> Result<Found, String> {
    let url = request.url.trim();
    if url.is_empty() {
        return Err("Pega el link del directo (Twitch o YouTube).".into());
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let folder = request.out_root.join(format!("destacados-{stamp}"));
    std::fs::create_dir_all(&folder).map_err(|e| format!("No pude crear la carpeta: {e}"))?;

    // ── the video, and YouTube's chat beside it ──
    say("Descargando el directo…", Some(0.0));
    let video = download(url, &folder, say)?;
    let duration = probe_duration(&video).unwrap_or(0.0);

    // ── the chat ──
    say("Leyendo el chat…", None);
    let mut chat: Vec<(f64, String)> = Vec::new();
    if let Some(id) = twitch_vod_id(url) {
        match twitch_chat(&id, duration, say) {
            Ok(messages) => chat = messages,
            Err(error) => log::warn!("highlights: Twitch chat: {error}"),
        }
    }
    if chat.is_empty() {
        chat = youtube_chat(&folder);
    }

    // ── the sound ──
    say("Escuchando el audio…", None);
    let loudness = loudness(&video).unwrap_or_default();
    let seconds = (duration.ceil() as usize).max(loudness.len()).max(1);

    // ── the score ──
    say("Buscando los mejores momentos…", None);
    let mut picked = score(&chat, &loudness, seconds, request.count.clamp(1, 50));
    if picked.is_empty() {
        return Err("No encontré momentos destacados en ese video.".into());
    }

    // ── the clips ──
    let total = picked.len();
    for (n, highlight) in picked.iter_mut().enumerate() {
        say(
            &format!("Cortando el clip {} de {total}…", n + 1),
            Some(n as f32 / total as f32),
        );
        let name = format!("clip-{:02}-{}", n + 1, clock(highlight.start).replace(':', "."));
        let file = folder.join(format!("{name}.mp4"));
        if cut(&video, highlight.start, highlight.end, &file, false) {
            highlight.file = Some(file);
        }
        if request.vertical {
            let file = folder.join(format!("{name}-vertical.mp4"));
            if cut(&video, highlight.start, highlight.end, &file, true) {
                highlight.vertical = Some(file);
            }
        }
    }
    say("Listo.", Some(1.0));
    Ok(Found { folder, video, highlights: picked })
}

/// `h:mm:ss`, or `m:ss` under an hour.
pub fn clock(seconds: f64) -> String {
    let s = seconds.max(0.0) as u64;
    if s >= 3600 {
        format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)
    } else {
        format!("{}:{:02}", s / 60, s % 60)
    }
}

/// The video downloaded by yt-dlp, at most 1080p, as one mp4.
fn download(url: &str, folder: &Path, say: &dyn Fn(&str, Option<f32>)) -> Result<PathBuf, String> {
    let ffmpeg = tool("ffmpeg");
    let mut child = command("yt-dlp")
        .arg("--no-playlist")
        .arg("--newline")
        .arg("--no-part")
        .args(["-f", "bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b"])
        .args(["--merge-output-format", "mp4"])
        .arg("--ffmpeg-location")
        .arg(&ffmpeg)
        // YouTube keeps a stream's chat as a subtitle track yt-dlp can save.
        .args(["--write-subs", "--sub-langs", "live_chat"])
        .arg("-o")
        .arg(folder.join("vod.%(ext)s"))
        .arg(url)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("No pude abrir yt-dlp ({e}). Reinstala FPSedit."))?;
    let errors = child.stderr.take().map(|mut stderr| {
        std::thread::spawn(move || {
            let mut text = String::new();
            let _ = stderr.read_to_string(&mut text);
            text
        })
    });
    if let Some(stdout) = child.stdout.take() {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            // [download]  42.3% of ~ 1.20GiB at ...
            if let Some(rest) = line.trim().strip_prefix("[download]")
                && let Some(percent) = rest.split('%').next()
                && let Ok(value) = percent.trim().parse::<f32>()
            {
                say(&format!("Descargando el directo… {value:.0}%"), Some(value / 100.0));
            }
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let errors = errors.and_then(|t| t.join().ok()).unwrap_or_default();
    let video = std::fs::read_dir(folder)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .find(|path| {
            path.file_stem().is_some_and(|stem| stem == "vod")
                && path
                    .extension()
                    .is_some_and(|ext| ["mp4", "mkv", "webm"].iter().any(|e| ext.eq_ignore_ascii_case(e)))
        });
    match video {
        Some(video) => Ok(video),
        None if !status.success() => {
            let last = errors.lines().rev().find(|l| l.contains("ERROR")).unwrap_or("").trim();
            Err(format!("No pude descargar el video. {last}"))
        }
        None => Err("yt-dlp terminó pero no dejó el video.".into()),
    }
}

/// How long the video is, read by ffmpeg from its header.
fn probe_duration(video: &Path) -> Option<f64> {
    let output = command("ffmpeg").arg("-hide_banner").arg("-i").arg(video).output().ok()?;
    let text = String::from_utf8_lossy(&output.stderr);
    let at = text.find("Duration: ")? + 10;
    let stamp = text[at..].split(',').next()?.trim();
    let mut total = 0.0;
    for part in stamp.split(':') {
        total = total * 60.0 + part.parse::<f64>().ok()?;
    }
    Some(total)
}

/// The VOD id of a Twitch link: twitch.tv/videos/123456789.
pub fn twitch_vod_id(url: &str) -> Option<String> {
    let lower = url.to_ascii_lowercase();
    if !lower.contains("twitch.tv") {
        return None;
    }
    let at = lower.find("/videos/")? + 8;
    let id: String = url[at..].chars().take_while(|c| c.is_ascii_digit()).collect();
    (!id.is_empty()).then_some(id)
}

/// A Twitch VOD's chat, page by page from its offset, as (second, text).
fn twitch_chat(
    id: &str,
    duration: f64,
    say: &dyn Fn(&str, Option<f32>),
) -> Result<Vec<(f64, String)>, String> {
    let mut messages: Vec<(f64, String)> = Vec::new();
    let mut offset = 0.0_f64;
    let mut seen = std::collections::HashSet::new();
    for _ in 0..20_000 {
        let body = serde_json::json!([{
            "operationName": "VideoCommentsByOffsetOrCursor",
            "variables": { "videoID": id, "contentOffsetSeconds": offset.floor() as i64 },
            "extensions": { "persistedQuery": {
                "version": 1,
                "sha256Hash": "b70a3591ff0f4e0313d126c6a1502d79a1c02baebb288227c582044aa76adf6a"
            } }
        }]);
        let text = crate::net::post_json(
            "https://gql.twitch.tv/gql",
            Duration::from_secs(20),
            &[("Client-ID", "kd1unb4b3q4t58fwlpcbzcbnm76a8fp")],
            &body,
        )?;
        let value: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        let comments = &value[0]["data"]["video"]["comments"];
        let edges = comments["edges"].as_array().cloned().unwrap_or_default();
        if edges.is_empty() {
            break;
        }
        let mut last = offset;
        for edge in &edges {
            let node = &edge["node"];
            let key = node["id"].as_str().unwrap_or("").to_owned();
            let at = node["contentOffsetSeconds"].as_f64().unwrap_or(last);
            last = last.max(at);
            if !seen.insert(key) {
                continue;
            }
            let words: String = node["message"]["fragments"]
                .as_array()
                .map(|parts| parts.iter().filter_map(|p| p["text"].as_str()).collect::<Vec<_>>().join(""))
                .unwrap_or_default();
            messages.push((at, words));
        }
        if duration > 0.0 {
            say(
                &format!("Leyendo el chat… {}", clock(last)),
                Some((last / duration).clamp(0.0, 1.0) as f32),
            );
        }
        let more = comments["pageInfo"]["hasNextPage"].as_bool().unwrap_or(false);
        // The next page starts where this one ended; a page all in one
        // second moves on by one so it never asks the same page forever.
        offset = if last > offset { last } else { offset + 1.0 };
        if !more || (duration > 0.0 && offset > duration) {
            break;
        }
    }
    messages.sort_by(|a, b| a.0.total_cmp(&b.0));
    Ok(messages)
}

/// A YouTube stream's chat from the live_chat file yt-dlp saved, if any.
fn youtube_chat(folder: &Path) -> Vec<(f64, String)> {
    let Some(file) = std::fs::read_dir(folder)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .find(|p| p.to_string_lossy().contains("live_chat"))
    else {
        return Vec::new();
    };
    let Ok(text) = std::fs::read_to_string(file) else { return Vec::new() };
    let mut out = Vec::new();
    for line in text.lines() {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line) else { continue };
        let replay = &value["replayChatItemAction"];
        let at = replay["videoOffsetTimeMsec"]
            .as_str()
            .and_then(|t| t.parse::<f64>().ok())
            .unwrap_or(-1.0)
            / 1000.0;
        if at < 0.0 {
            continue;
        }
        for action in replay["actions"].as_array().into_iter().flatten() {
            let item = &action["addChatItemAction"]["item"]["liveChatTextMessageRenderer"];
            let words: String = item["message"]["runs"]
                .as_array()
                .map(|runs| {
                    runs.iter()
                        .map(|r| {
                            r["text"].as_str().map(str::to_owned).unwrap_or_else(|| {
                                r["emoji"]["shortcuts"][0].as_str().unwrap_or(":emote:").to_owned()
                            })
                        })
                        .collect::<Vec<_>>()
                        .join("")
                })
                .unwrap_or_default();
            if !words.is_empty() {
                out.push((at, words));
            }
        }
    }
    out
}

/// The loudness of every second of the video, in dB, from ffmpeg's mono
/// 8 kHz decode of its sound.
fn loudness(video: &Path) -> Option<Vec<f64>> {
    let mut child = command("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-i"])
        .arg(video)
        .args(["-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let mut out = Vec::new();
    let mut buffer = vec![0u8; 16_000];
    let mut filled = 0;
    loop {
        let read = stdout.read(&mut buffer[filled..]).ok()?;
        if read == 0 {
            break;
        }
        filled += read;
        if filled == buffer.len() {
            out.push(rms_db(&buffer));
            filled = 0;
        }
    }
    if filled > 1000 {
        out.push(rms_db(&buffer[..filled]));
    }
    let _ = child.wait();
    Some(out)
}

fn rms_db(bytes: &[u8]) -> f64 {
    let mut sum = 0.0_f64;
    let mut n = 0.0_f64;
    for pair in bytes.chunks_exact(2) {
        let v = i16::from_le_bytes([pair[0], pair[1]]) as f64 / 32768.0;
        sum += v * v;
        n += 1.0;
    }
    20.0 * ((sum / n.max(1.0)).sqrt().max(1e-5)).log10()
}

/// Words that mean the chat is laughing or shouting about something.
const HYPE: &[&str] = &[
    "jaja", "jsjs", "jajs", "xd", "lol", "lmao", "kekw", "lul", "omegalul", "pog", "poggers",
    "clip", "wtf", "omg", "noo", "wow", "goat", "kek", "icant", "xdd", "aaa", "ajaj", "lmfao",
    "😂", "🤣", "💀", "monkas", "pepelaugh", "sadge", "f ",
];

fn weight(message: &str) -> f64 {
    let lower = message.to_lowercase();
    let mut w = 1.0;
    if HYPE.iter().any(|word| lower.contains(word)) {
        w += 1.5;
    }
    if lower.contains("clip") {
        w += 2.0;
    }
    // A message in capitals is a shout.
    let letters = message.chars().filter(|c| c.is_alphabetic()).count();
    if letters >= 4 && message.chars().filter(|c| c.is_uppercase()).count() * 10 >= letters * 7 {
        w += 0.5;
    }
    w
}

/// A robust z-score of each value against the whole: (v - median) / MAD.
fn robust_z(values: &[f64]) -> Vec<f64> {
    if values.is_empty() {
        return Vec::new();
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let median = sorted[sorted.len() / 2];
    let mut deviations: Vec<f64> = values.iter().map(|v| (v - median).abs()).collect();
    deviations.sort_by(f64::total_cmp);
    let mad = deviations[deviations.len() / 2].max(1e-6) * 1.4826;
    values.iter().map(|v| (v - median) / mad).collect()
}

fn smooth(values: &[f64], radius: usize) -> Vec<f64> {
    let mut out = vec![0.0; values.len()];
    let mut sum = 0.0;
    let n = values.len();
    let mut prefix = vec![0.0; n + 1];
    for (i, v) in values.iter().enumerate() {
        sum += v;
        prefix[i + 1] = sum;
    }
    for (i, o) in out.iter_mut().enumerate() {
        let a = i.saturating_sub(radius);
        let b = (i + radius + 1).min(n);
        *o = (prefix[b] - prefix[a]) / (b - a) as f64;
    }
    out
}

/// The best `count` moments a minute or more apart, best first by time.
fn score(chat: &[(f64, String)], loudness: &[f64], seconds: usize, count: usize) -> Vec<Highlight> {
    let mut rate = vec![0.0; seconds];
    let mut laughs = vec![0usize; seconds];
    for (at, text) in chat {
        let s = (*at as usize).min(seconds - 1);
        let w = weight(text);
        rate[s] += w;
        if w > 1.0 {
            laughs[s] += 1;
        }
    }
    let has_chat = chat.len() >= 30;
    let chat_z = robust_z(&smooth(&rate, 7));
    let mut sound = loudness.to_vec();
    sound.resize(seconds, sound.iter().copied().fold(-100.0, f64::max).min(-60.0));
    let sound_z = robust_z(&smooth(&sound, 2));
    // The chat answers what happened a few seconds after it did: its
    // score is read back onto the moment.
    const LAG: usize = 6;
    let total: Vec<f64> = (0..seconds)
        .map(|s| {
            let c = if has_chat { chat_z.get(s + LAG).copied().unwrap_or(0.0) } else { 0.0 };
            let a = sound_z[s].max(-3.0);
            if has_chat { c * 1.0 + a * 0.6 } else { a }
        })
        .collect();
    let mut order: Vec<usize> = (0..seconds).collect();
    order.sort_by(|a, b| total[*b].total_cmp(&total[*a]));
    let best = total.iter().copied().fold(f64::MIN, f64::max).max(1e-6);
    let mut picked: Vec<Highlight> = Vec::new();
    for s in order {
        if picked.len() >= count || total[s] < 1.5 {
            break;
        }
        let at = s as f64;
        if picked.iter().any(|h| (h.start + 20.0 - at).abs() < 60.0) {
            continue;
        }
        let start = (at - 20.0).max(0.0);
        let end = (at + 12.0).min(seconds as f64);
        let window = s.saturating_sub(5)..(s + 25).min(seconds);
        let lol: usize = laughs[window.clone()].iter().sum();
        let msgs: f64 = rate[window].iter().sum();
        let mut reason = Vec::new();
        if has_chat && chat_z.get(s + LAG).copied().unwrap_or(0.0) > 2.0 {
            reason.push(format!("el chat explotó ({msgs:.0} mensajes)"));
        }
        if lol >= 3 {
            reason.push(format!("{lol} risas o «clip» en el chat"));
        }
        if sound_z[s] > 2.0 {
            reason.push("gritos o subidón de audio".to_owned());
        }
        if reason.is_empty() {
            reason.push("momento movido".to_owned());
        }
        picked.push(Highlight {
            start,
            end,
            score: (total[s] / best * 100.0).clamp(0.0, 100.0),
            reason: reason.join(", "),
            file: None,
            vertical: None,
        });
    }
    picked.sort_by(|a, b| a.start.total_cmp(&b.start));
    picked
}

/// One clip cut out of `video`: re-encoded so it starts on the moment and
/// plays anywhere, with H.264 where Windows has it and MPEG-4 where not.
fn cut(video: &Path, start: f64, end: f64, out: &Path, vertical: bool) -> bool {
    let encoders: &[&[&str]] = &[
        &["-c:v", "h264_mf", "-b:v", "8M"],
        &["-c:v", "libopenh264", "-b:v", "8M"],
        &["-c:v", "mpeg4", "-q:v", "3"],
    ];
    for encoder in encoders {
        let mut command = command("ffmpeg");
        command
            .args(["-hide_banner", "-loglevel", "error", "-y", "-ss"])
            .arg(format!("{start:.2}"))
            .arg("-i")
            .arg(video)
            .arg("-t")
            .arg(format!("{:.2}", (end - start).max(1.0)));
        if vertical {
            command.args(["-vf", "crop=ih*9/16:ih,scale=1080:1920,setsar=1"]);
        }
        command
            .args(*encoder)
            .args(["-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"])
            .arg(out)
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        if command.status().is_ok_and(|s| s.success()) && out.metadata().is_ok_and(|m| m.len() > 1000) {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_twitch_link_gives_its_vod() {
        assert_eq!(twitch_vod_id("https://www.twitch.tv/videos/2345678901?t=1h"), Some("2345678901".into()));
        assert_eq!(twitch_vod_id("https://youtu.be/abc"), None);
    }

    #[test]
    fn a_burst_of_laughs_is_the_moment_picked() {
        let mut chat = Vec::new();
        for s in 0..600 {
            chat.push((s as f64, "hola".to_owned()));
        }
        for n in 0..80 {
            chat.push((306.0 + n as f64 * 0.05, "JAJAJAJA KEKW".to_owned()));
        }
        let loud = vec![-30.0; 600];
        let found = score(&chat, &loud, 600, 3);
        assert!(!found.is_empty());
        assert!(found.iter().any(|h| h.start <= 300.0 && h.end >= 300.0), "{found:?}");
    }

    #[test]
    fn clock_reads_like_a_player() {
        assert_eq!(clock(65.0), "1:05");
        assert_eq!(clock(3725.0), "1:02:05");
    }
}
