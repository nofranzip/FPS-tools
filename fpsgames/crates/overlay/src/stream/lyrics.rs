//! Song lyrics in step with the music, from LRCLIB (free, no account):
//! asked once per song and kept on disk, so a song heard again needs no
//! internet.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::Value;

/// What LRCLIB knows of a song.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Lyrics {
    /// `(seconds, line)` in order, when it has them in step.
    pub synced: Vec<(f64, String)>,
    /// Lyrics without times.
    pub plain: bool,
    pub instrumental: bool,
}

impl Lyrics {
    /// Previous, current and next lines at `seconds`.
    pub fn at(&self, seconds: f64) -> Option<(String, String, String)> {
        if self.synced.is_empty() {
            return None;
        }
        let i = self.synced.iter().rposition(|(t, _)| *t <= seconds + 0.25);
        let get = |i: Option<usize>| i.and_then(|i| self.synced.get(i)).map(|(_, l)| l.clone()).unwrap_or_default();
        Some(match i {
            None => (String::new(), String::new(), get(Some(0))),
            Some(i) => (get(i.checked_sub(1)), get(Some(i)), get(Some(i + 1))),
        })
    }
}

/// Parses LRC: `[mm:ss.xx] line` (several times per line allowed).
pub fn parse_lrc(text: &str) -> Vec<(f64, String)> {
    let mut out = Vec::new();
    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut times = Vec::new();
        while let Some(stripped) = rest.strip_prefix('[') {
            let Some(end) = stripped.find(']') else { break };
            let tag = &stripped[..end];
            if let Some((m, s)) = tag.split_once(':') {
                if let (Ok(m), Ok(s)) = (m.trim().parse::<f64>(), s.trim().parse::<f64>()) {
                    times.push(m * 60. + s);
                }
            }
            rest = stripped[end + 1..].trim_start();
        }
        for t in times {
            out.push((t, rest.trim().to_string()));
        }
    }
    out.sort_by(|a, b| a.0.total_cmp(&b.0));
    out
}

fn from_json(v: &Value) -> Lyrics {
    let synced = v.get("syncedLyrics").and_then(Value::as_str).map(parse_lrc).unwrap_or_default();
    let plain = v.get("plainLyrics").and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty());
    let instrumental = v.get("instrumental").and_then(Value::as_bool).unwrap_or(false);
    Lyrics { synced, plain, instrumental }
}

/// Titles from YouTube carry "(Official Video)", "[Lyrics]", "Artist - Song"...
pub fn clean_title(title: &str, artist: &str) -> (String, String) {
    let mut t = title.to_string();
    for (open, close) in [('(', ')'), ('[', ']')] {
        while let (Some(a), Some(b)) = (t.find(open), t.find(close)) {
            if b <= a {
                break;
            }
            let inside = t[a + 1..b].to_lowercase();
            let noise = ["official", "video", "lyric", "audio", "letra", "oficial", "visualizer", "hd", "4k", "mv", "remaster"];
            if noise.iter().any(|n| inside.contains(n)) {
                t.replace_range(a..=b, "");
            } else {
                break;
            }
        }
    }
    let mut a = artist.trim().trim_end_matches(" - Topic").to_string();
    if let Some((left, right)) = t.split_once(" - ") {
        if a.is_empty() || left.trim().eq_ignore_ascii_case(&a) || a.to_lowercase().contains("vevo") {
            a = left.trim().to_string();
            t = right.to_string();
        }
    }
    (t.trim().to_string(), a)
}

fn cache_file(dir: &Path, title: &str, artist: &str) -> PathBuf {
    let key: String = format!("{artist} - {title}").chars().filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-').take(80).collect();
    dir.join(format!("{}.json", key.trim()))
}

fn ask(url: &str, query: &[(&str, &str)]) -> Option<Value> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .user_agent(concat!("FPSgames/", env!("CARGO_PKG_VERSION"), " (https://github.com/nofranzip/FPS-tools)"))
        .http_status_as_error(false)
        .build()
        .into();
    let mut req = agent.get(url);
    for (k, v) in query {
        req = req.query(*k, *v);
    }
    let mut resp = req.call().ok()?;
    if resp.status() != 200 {
        return None;
    }
    let body = resp.body_mut().read_to_string().ok()?;
    serde_json::from_str(&body).ok()
}

/// The lyrics of a song: from the cache, else LRCLIB. Blocking. `None`:
/// LRCLIB does not know it (or no internet).
pub fn fetch(cache: &Path, title: &str, artist: &str, duration_s: Option<u64>) -> Option<Lyrics> {
    let (title, artist) = clean_title(title, artist);
    if title.is_empty() {
        return None;
    }
    let file = cache_file(cache, &title, &artist);
    if let Ok(text) = std::fs::read_to_string(&file) {
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            return Some(from_json(&v));
        }
    }
    let dur = duration_s.map(|d| d.to_string());
    let mut q = vec![("track_name", title.as_str()), ("artist_name", artist.as_str())];
    if let Some(d) = &dur {
        q.push(("duration", d.as_str()));
    }
    let found = ask("https://lrclib.net/api/get", &q).or_else(|| {
        let query = format!("{artist} {title}");
        let list = ask("https://lrclib.net/api/search", &[("q", query.trim())])?;
        let arr = list.as_array()?;
        arr.iter().find(|v| v.get("syncedLyrics").and_then(Value::as_str).is_some()).or_else(|| arr.first()).cloned()
    })?;
    let _ = std::fs::create_dir_all(cache);
    let _ = std::fs::write(&file, found.to_string());
    Some(from_json(&found))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_lrc_and_finds_the_line() {
        let l = Lyrics { synced: parse_lrc("[00:01.00] uno\n[00:05.50]dos\n[01:00.00] tres\n[ar:x]"), plain: true, instrumental: false };
        assert_eq!(l.synced.len(), 3);
        assert_eq!(l.at(0.2).unwrap(), (String::new(), String::new(), "uno".into()));
        assert_eq!(l.at(6.).unwrap(), ("uno".into(), "dos".into(), "tres".into()));
        assert_eq!(l.at(90.).unwrap().1, "tres");
    }

    #[test]
    fn youtube_titles_are_cleaned() {
        assert_eq!(clean_title("Artista - Canción (Official Video)", "ArtistaVEVO"), ("Canción".into(), "Artista".into()));
        assert_eq!(clean_title("Canción [Lyrics]", "Artista - Topic"), ("Canción".into(), "Artista".into()));
        assert_eq!(clean_title("Canción (feat. X)", "A"), ("Canción (feat. X)".into(), "A".into()));
    }
}
