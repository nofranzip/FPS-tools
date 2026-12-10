//! FPSgames' replay on Windows: FFmpeg instead of gpu-screen-recorder.
//!
//! - The screen comes from Desktop Duplication (`ddagrab`), straight from
//!   the graphics card; the game's process is never opened.
//! - The card's own encoder: NVENC (NVIDIA), AMF (AMD), Quick Sync (Intel),
//!   else Media Foundation's H.264. Never the CPU's libx264 (it would take
//!   time from the game).
//! - What the PC plays comes through a named pipe from a WASAPI loopback
//!   (`heronite_platform::recording::Loopback`).
//! - The buffer is a ring of two-second MPEG-TS pieces on disk
//!   (`-segment_wrap`): a save joins the last ones without encoding again.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime};

use heronite_data::proc::Run;
use heronite_platform::recording::{self, AudioFormat};

use super::info::{Info, Screen};
use super::plan::{Plan, AUDIO_KBPS};

/// Length of each piece of the buffer.
const PIECE_SECONDS: u32 = 2;
/// The folder of the pieces inside the staging folder. Named like
/// gpu-screen-recorder's buffers so the staging clean-up removes it.
const PIECES_DIR: &str = "gsr-replay-ffmpeg";

/// FFmpeg next to FPSgames (the installer puts it in `helpers`), else the
/// one on the PATH.
pub fn find() -> Option<PathBuf> {
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf));
    let mut candidates = Vec::new();
    if let Some(dir) = exe_dir {
        candidates.push(dir.join("helpers").join("ffmpeg.exe"));
        candidates.push(dir.join("ffmpeg.exe"));
    }
    if let Some(paths) = std::env::var_os("PATH") {
        candidates.extend(std::env::split_paths(&paths).map(|d| d.join("ffmpeg.exe")));
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn has_encoder(list: &str, name: &str) -> bool {
    list.lines().any(|l| l.split_whitespace().nth(1) == Some(name))
}

/// What this PC can record with: the card's encoders FFmpeg has, and the
/// monitors. Blocking.
pub fn info(ffmpeg: &Path) -> Result<Info, String> {
    let mut cmd = Command::new(ffmpeg);
    cmd.args(["-hide_banner", "-encoders"]);
    let out = Run::new().timeout(Duration::from_secs(15)).run(&mut cmd).map_err(|e| format!("FFmpeg: {e}"))?;
    let list = out.stdout_text();
    let (vendor, family) = match recording::gpu_vendor() {
        Some(0x10DE) => ("nvidia", "nvenc"),
        Some(0x1002 | 0x1022) => ("amd", "amf"),
        Some(0x8086) => ("intel", "qsv"),
        _ => ("unknown", ""),
    };
    let mut info = Info { version: Some((6, 0, 0)), vendor: vendor.into(), ..Default::default() };
    if !family.is_empty() {
        for codec in ["h264", "hevc"] {
            let encoder = format!("{codec}_{family}");
            if has_encoder(&list, &encoder) {
                info.codecs.push(codec.into());
                info.ffmpeg_encoders.push((codec.into(), encoder));
            }
        }
    }
    // Media Foundation picks the card's encoder by itself: the fallback.
    if !info.codecs.iter().any(|c| c == "h264") && has_encoder(&list, "h264_mf") {
        info.codecs.push("h264".into());
        info.ffmpeg_encoders.push(("h264".into(), "h264_mf".into()));
    }
    info.screens = recording::outputs().into_iter().map(|o| Screen { name: o.name, width: o.width, height: o.height }).collect();
    if info.screens.is_empty() {
        return Err("No monitor to record was found".into());
    }
    Ok(info)
}

/// The monitor the game's window is on.
pub fn game_monitor(game_pid: Option<u32>) -> Option<String> {
    let hwnd = crate::game_window::window(game_pid?)?;
    recording::window_output(hwnd.get())
}

fn encoder_args(encoder: &str, kbps: u32) -> Vec<String> {
    let mut a: Vec<String> = match encoder.rsplit('_').next() {
        Some("nvenc") => vec!["-preset".into(), "p4".into(), "-tune".into(), "ll".into(), "-rc".into(), "cbr".into()],
        Some("amf") => vec!["-usage".into(), "lowlatency".into(), "-rc".into(), "cbr".into()],
        Some("qsv") => vec!["-preset".into(), "veryfast".into()],
        Some("mf") => vec!["-rate_control".into(), "cbr".into(), "-hw_encoding".into(), "1".into()],
        _ => Vec::new(),
    };
    a.extend([
        "-b:v".into(),
        format!("{kbps}k"),
        "-maxrate".into(),
        format!("{kbps}k"),
        "-bufsize".into(),
        format!("{}k", kbps * 2),
    ]);
    a
}

/// FFmpeg's command line for `plan`; `audio`: the pipe and its format.
pub fn args(plan: &Plan, audio: Option<(&str, AudioFormat)>) -> Vec<OsString> {
    let index = recording::outputs().into_iter().find(|o| o.name == plan.screen.name).map(|o| o.index).unwrap_or(0);
    let encoder = if plan.ffmpeg_encoder.is_empty() { "h264_mf" } else { plan.ffmpeg_encoder.as_str() };
    let pieces = plan.out_dir.join(PIECES_DIR);
    let _ = std::fs::create_dir_all(&pieces);
    let mut a: Vec<String> = vec!["-hide_banner".into(), "-loglevel".into(), "warning".into(), "-y".into()];
    a.extend(["-f".into(), "lavfi".into(), "-i".into(), format!("ddagrab=output_idx={index}:framerate={}:draw_mouse=0", plan.fps)]);
    if let Some((pipe, f)) = audio {
        a.extend([
            "-f".into(),
            f.sample.into(),
            "-ar".into(),
            f.rate.to_string(),
            "-ac".into(),
            f.channels.to_string(),
            "-i".into(),
            format!(r"\\.\pipe\{pipe}"),
        ]);
    }
    a.extend(["-map".into(), "0:v".into()]);
    if audio.is_some() {
        a.extend([
            "-map".into(),
            "1:a".into(),
            "-c:a".into(),
            "aac".into(),
            "-b:a".into(),
            format!("{AUDIO_KBPS}k"),
            "-ac".into(),
            "2".into(),
            "-af".into(),
            "aresample=async=1000".into(),
        ]);
    }
    // NVENC takes the card's frames as they are; the others want them in
    // memory, and so does a smaller video.
    let nvenc = encoder.ends_with("_nvenc");
    let mut vf: Vec<String> = Vec::new();
    if !nvenc || plan.scale_to.is_some() {
        vf.extend(["hwdownload".into(), "format=bgra".into()]);
        if let Some((w, h)) = plan.scale_to {
            vf.push(format!("scale={w}:{h}"));
        }
        vf.push("format=nv12".into());
    }
    if !vf.is_empty() {
        a.extend(["-vf".into(), vf.join(",")]);
    }
    a.extend(["-c:v".into(), encoder.into()]);
    a.extend(encoder_args(encoder, plan.video_kbps));
    let gop = plan.fps * PIECE_SECONDS;
    a.extend([
        "-g".into(),
        gop.to_string(),
        "-force_key_frames".into(),
        format!("expr:gte(t,n_forced*{PIECE_SECONDS})"),
        "-f".into(),
        "segment".into(),
        "-segment_time".into(),
        PIECE_SECONDS.to_string(),
        "-segment_wrap".into(),
        (plan.buffer_seconds / PIECE_SECONDS + 3).to_string(),
        "-reset_timestamps".into(),
        "1".into(),
        "-segment_format".into(),
        "mpegts".into(),
    ]);
    let mut out: Vec<OsString> = a.into_iter().map(OsString::from).collect();
    out.push(pieces.join("buf_%03d.ts").into_os_string());
    out
}

/// Joins the pieces holding the last `seconds` into one MP4 in the staging
/// folder and returns it. Blocking.
pub fn save(ffmpeg: &Path, out_dir: &Path, seconds: u32) -> Result<PathBuf, String> {
    let pieces_dir = out_dir.join(PIECES_DIR);
    let mut pieces: Vec<(SystemTime, PathBuf)> = std::fs::read_dir(&pieces_dir)
        .map_err(|e| format!("{}: {e}", pieces_dir.display()))?
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().ends_with(".ts"))
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .collect();
    pieces.sort();
    // The newest one is still being written.
    pieces.pop();
    let wanted = (seconds.div_ceil(PIECE_SECONDS) + 1) as usize;
    let start = pieces.len().saturating_sub(wanted);
    let chosen = &pieces[start..];
    if chosen.is_empty() {
        return Err("Nothing recorded yet: try again in a few seconds".into());
    }
    let list = pieces_dir.join("list.txt");
    let text: String =
        chosen.iter().map(|(_, p)| format!("file '{}'\n", p.to_string_lossy().replace('\\', "/").replace('\'', r"'\''"))).collect();
    std::fs::write(&list, text).map_err(|e| e.to_string())?;
    let stamp = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let target = out_dir.join(format!("Replay_{stamp}.mp4"));
    let mut cmd = Command::new(ffmpeg);
    cmd.args(["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i"])
        .arg(&list)
        .args(["-c", "copy", "-bsf:a", "aac_adtstoasc", "-movflags", "+faststart"])
        .arg(&target);
    let out = Run::new().timeout(Duration::from_secs(120)).run(&mut cmd).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&list);
    if !out.success() || !target.is_file() {
        let err = out.stderr_text();
        return Err(err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("FFmpeg could not join the replay").trim().to_string());
    }
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_encoders_by_name() {
        let list = " V....D h264_nvenc           NVIDIA NVENC H.264 encoder (codec h264)\n V....D h264_mf              H264 via MediaFoundation";
        assert!(has_encoder(list, "h264_nvenc"));
        assert!(has_encoder(list, "h264_mf"));
        assert!(!has_encoder(list, "hevc_nvenc"));
    }
}
