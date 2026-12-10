//! FPSgames: the music box (the song playing, its cover and its lyrics) and
//! the Twitch chat box over the game, in `stream.json`.

use anyhow::Result;
use serde_json::{json, Value};

use crate::json_store;
use crate::paths::AppPaths;

/// One box: its style, its size and where it goes.
#[derive(Debug, Clone, PartialEq)]
pub struct BoxPrefs {
    pub on: bool,
    /// A style id (`portada`, `clasico`...).
    pub style: String,
    /// `top-left`, `top-right`, `bottom-left`, `bottom-right`, or `free`
    /// (where it was dragged: `x`, `y`).
    pub corner: String,
    pub x: i32,
    pub y: i32,
    /// Percent, 60 to 200.
    pub scale: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StreamPrefs {
    pub music: BoxPrefs,
    pub chat: BoxPrefs,
    /// The Twitch channel whose chat shows (no account needed).
    pub twitch_channel: String,
    /// Show them on the desktop too, not only while a game runs.
    pub without_game: bool,
}

impl Default for StreamPrefs {
    fn default() -> Self {
        Self {
            music: BoxPrefs { on: false, style: "portada".into(), corner: "top-right".into(), x: 0, y: 0, scale: 100 },
            chat: BoxPrefs { on: false, style: "clasico".into(), corner: "bottom-left".into(), x: 0, y: 0, scale: 100 },
            twitch_channel: String::new(),
            without_game: false,
        }
    }
}

fn read_box(v: &Value, d: &BoxPrefs) -> BoxPrefs {
    let s = |k: &str, d: &str| v.get(k).and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or(d).to_string();
    let i = |k: &str, d: i64| v.get(k).and_then(Value::as_i64).unwrap_or(d);
    BoxPrefs {
        on: v.get("on").and_then(Value::as_bool).unwrap_or(d.on),
        style: s("style", &d.style),
        corner: s("corner", &d.corner),
        x: i("x", d.x.into()) as i32,
        y: i("y", d.y.into()) as i32,
        scale: i("scale", d.scale.into()).clamp(60, 200) as u32,
    }
}

fn write_box(b: &BoxPrefs) -> Value {
    json!({"on": b.on, "style": b.style, "corner": b.corner, "x": b.x, "y": b.y, "scale": b.scale})
}

impl StreamPrefs {
    pub fn load(paths: &AppPaths) -> Self {
        let v = json_store::read_value(&paths.stream_prefs()).unwrap_or(Value::Null);
        let d = Self::default();
        Self {
            music: read_box(&v["music"], &d.music),
            chat: read_box(&v["chat"], &d.chat),
            twitch_channel: v.get("twitchChannel").and_then(Value::as_str).unwrap_or("").trim().to_string(),
            without_game: v.get("withoutGame").and_then(Value::as_bool).unwrap_or(false),
        }
    }

    pub fn save(&self, paths: &AppPaths) -> Result<()> {
        json_store::update_value(&paths.stream_prefs(), |doc| {
            if !doc.is_object() {
                *doc = json!({});
            }
            doc["music"] = write_box(&self.music);
            doc["chat"] = write_box(&self.chat);
            doc["twitchChannel"] = json!(self.twitch_channel);
            doc["withoutGame"] = json!(self.without_game);
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let paths = AppPaths::for_data(&crate::DataPaths::at(dir.path().join("d")));
        assert_eq!(StreamPrefs::load(&paths), StreamPrefs::default());
        let mut p = StreamPrefs::default();
        p.chat.on = true;
        p.chat.corner = "free".into();
        p.chat.x = 40;
        p.twitch_channel = "nova_323".into();
        p.music.scale = 150;
        p.save(&paths).unwrap();
        assert_eq!(StreamPrefs::load(&paths), p);
    }
}
