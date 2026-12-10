//! FPSgames' FPS counter on Windows: a small box in a corner of the game's
//! monitor with its frames per second and its 1 % low.
//!
//! The frames come from PresentMon (Intel's, the one benchmark tools use),
//! which reads Windows' own graphics events (ETW): it never opens nor
//! touches the game's process, so anti-cheats are not bothered. It needs the
//! "Performance Log Users" group (the installer offers it, once) or
//! administrator rights. Only the processes of the game FPSgames started
//! count, the one drawing the most frames wins: never the launcher, the
//! desktop or a browser (which would show the monitor's refresh rate).
//!
//! The box is a window of its own, always on top, that the mouse goes
//! through and that never takes the focus. Exclusive fullscreen games would
//! drop out of fullscreen under a topmost window, so it hides for them.

use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, CreateFontW, CreateSolidBrush, DeleteObject, DrawTextW, EndPaint, FillRect, GetMonitorInfoW, InvalidateRect,
    MonitorFromWindow, SelectObject, SetBkMode, SetTextColor, CLEARTYPE_QUALITY, DT_CENTER, DT_SINGLELINE, DT_VCENTER, FW_BOLD, MONITORINFO,
    MONITOR_DEFAULTTOPRIMARY, PAINTSTRUCT, TRANSPARENT,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Threading::GetCurrentThreadId;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW, KillTimer, PostThreadMessageW, RegisterClassW,
    SetLayeredWindowAttributes, SetTimer, SetWindowPos, ShowWindow, TranslateMessage, HWND_TOPMOST, LWA_ALPHA, MSG, SWP_NOACTIVATE,
    SW_HIDE, SW_SHOWNOACTIVATE, WM_DESTROY, WM_PAINT, WM_QUIT, WM_TIMER, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
};

/// Where the box goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Corner {
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const BOX_W: i32 = 170;
const BOX_H: i32 = 34;
const MARGIN: i32 = 12;

/// The text the box shows, shared with its window procedure.
static TEXT: Mutex<String> = Mutex::new(String::new());

/// PresentMon next to FPSgames (the installer puts it in `helpers`).
pub fn presentmon() -> Option<PathBuf> {
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    [dir.join("helpers").join("PresentMon.exe"), dir.join("PresentMon.exe")].into_iter().find(|p| p.is_file())
}

/// The counter while a game runs. Dropping it closes the box and PresentMon.
pub struct FpsCounter {
    stop: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
    threads: Vec<JoinHandle<()>>,
    ui_thread: u32,
}

impl FpsCounter {
    /// Starts measuring the game whose process is `game_pid`.
    pub fn start(game_pid: u32, corner: Corner) -> Option<FpsCounter> {
        *TEXT.lock().unwrap() = "FPS …".into();
        let stop = Arc::new(AtomicBool::new(false));
        let child: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));
        let mut threads = Vec::new();

        match presentmon() {
            Some(exe) => {
                let (s, c) = (stop.clone(), child.clone());
                threads.push(std::thread::Builder::new().name("fps-presentmon".into()).spawn(move || measure(&exe, game_pid, &s, &c)).ok()?);
            }
            None => *TEXT.lock().unwrap() = "FPS: falta PresentMon".into(),
        }

        let (tx, rx) = std::sync::mpsc::channel();
        let s = stop.clone();
        threads.push(std::thread::Builder::new().name("fps-box".into()).spawn(move || run_box(game_pid, corner, &s, tx)).ok()?);
        let ui_thread = rx.recv_timeout(Duration::from_secs(5)).unwrap_or(0);
        Some(FpsCounter { stop, child, threads, ui_thread })
    }
}

impl Drop for FpsCounter {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(mut c) = self.child.lock().unwrap().take() {
            let _ = c.kill();
            let _ = c.wait();
        }
        if self.ui_thread != 0 {
            // SAFETY: posting to a thread id; failing means it already ended.
            unsafe { PostThreadMessageW(self.ui_thread, WM_QUIT, 0, 0) };
        }
        for t in self.threads.drain(..) {
            let _ = t.join();
        }
    }
}

/// Runs PresentMon and turns its frames into the box's text.
fn measure(exe: &PathBuf, game_pid: u32, stop: &AtomicBool, child_slot: &Mutex<Option<Child>>) {
    let spawned = Command::new(exe)
        .args(["--output_stdout", "--stop_existing_session", "--session_name", "FPSgames", "--no_console_stats", "--exclude", "dwm.exe"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
    let mut child = match spawned {
        Ok(c) => c,
        Err(e) => {
            log::warn!("fps: PresentMon could not start: {e}");
            *TEXT.lock().unwrap() = "FPS: sin permiso".into();
            return;
        }
    };
    let Some(stdout) = child.stdout.take() else { return };
    let stderr = child.stderr.take();
    *child_slot.lock().unwrap() = Some(child);
    if let Some(err) = stderr {
        std::thread::spawn(move || {
            for line in BufReader::new(err).lines().map_while(Result::ok) {
                let l = line.to_ascii_lowercase();
                if l.contains("access") || l.contains("denied") || l.contains("privilege") || l.contains("administrator") {
                    log::warn!("fps: PresentMon: {line}");
                    *TEXT.lock().unwrap() = "FPS: sin permiso".into();
                }
            }
        });
    }

    let mut frame_col: Option<usize> = None;
    let mut pid_col: Option<usize> = None;
    // pid → (when, ms) of its recent frames.
    let mut frames: HashMap<u32, VecDeque<(Instant, f64)>> = HashMap::new();
    let mut is_game: HashMap<u32, bool> = HashMap::new();
    let mut last_update = Instant::now();
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        if stop.load(Ordering::Relaxed) {
            break;
        }
        if frame_col.is_none() {
            let cols: Vec<&str> = line.trim().split(',').collect();
            frame_col = ["MsBetweenPresents", "FrameTime", "msBetweenPresents"].iter().find_map(|n| cols.iter().position(|c| c == n));
            pid_col = cols.iter().position(|c| *c == "ProcessID");
            continue;
        }
        let (Some(fc), Some(pc)) = (frame_col, pid_col) else { continue };
        let parts: Vec<&str> = line.splitn(fc.max(pc) + 2, ',').collect();
        let (Some(pid), Some(ms)) = (parts.get(pc).and_then(|p| p.parse::<u32>().ok()), parts.get(fc).and_then(|p| p.parse::<f64>().ok()))
        else {
            continue;
        };
        if ms <= 0. {
            continue;
        }
        // Only the game's own processes (the job FPSgames started it in).
        let game = *is_game.entry(pid).or_insert_with(|| pid == game_pid || heronite_platform::process::in_tracked_group(pid));
        if !game {
            continue;
        }
        let now = Instant::now();
        let q = frames.entry(pid).or_default();
        q.push_back((now, ms));
        while q.front().is_some_and(|(t, _)| now.duration_since(*t) > Duration::from_secs(10)) {
            q.pop_front();
        }
        if now.duration_since(last_update) >= Duration::from_millis(500) {
            last_update = now;
            if let Some(text) = compute(&frames, now) {
                *TEXT.lock().unwrap() = text;
            }
        }
    }
}

/// FPS of the last second and 1 % low of the last ten, for the process
/// drawing the most frames.
fn compute(frames: &HashMap<u32, VecDeque<(Instant, f64)>>, now: Instant) -> Option<String> {
    let recent = |q: &VecDeque<(Instant, f64)>| q.iter().filter(|(t, _)| now.duration_since(*t) <= Duration::from_secs(1)).count();
    let (_, q) = frames.iter().max_by_key(|(_, q)| recent(q))?;
    let last: Vec<f64> = q.iter().filter(|(t, _)| now.duration_since(*t) <= Duration::from_secs(1)).map(|(_, m)| *m).collect();
    if last.is_empty() {
        return None;
    }
    let fps = (1000. * last.len() as f64 / last.iter().sum::<f64>()).round();
    let mut window: Vec<f64> = q.iter().map(|(_, m)| *m).collect();
    window.sort_by(|a, b| b.total_cmp(a));
    if window.len() >= 50 {
        let low = (1000. / window[(window.len() / 100).saturating_sub(1)]).round();
        Some(format!("{fps} FPS  ·  1% {low}"))
    } else {
        Some(format!("{fps} FPS"))
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

unsafe extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_TIMER => {
            InvalidateRect(hwnd, std::ptr::null(), 0);
            0
        }
        WM_PAINT => {
            let mut ps: PAINTSTRUCT = std::mem::zeroed();
            let dc = BeginPaint(hwnd, &mut ps);
            let mut rect = RECT { left: 0, top: 0, right: BOX_W, bottom: BOX_H };
            let bg = CreateSolidBrush(0x001D1315); // BGR of #15131D
            FillRect(dc, &rect, bg);
            DeleteObject(bg as _);
            let accent = CreateSolidBrush(0x00FF8C9B); // #9B8CFF
            let bar = RECT { left: 0, top: 0, right: 4, bottom: BOX_H };
            FillRect(dc, &bar, accent);
            DeleteObject(accent as _);
            let face = wide("Segoe UI");
            let font = CreateFontW(-17, 0, 0, 0, FW_BOLD as i32, 0, 0, 0, 0, 0, 0, CLEARTYPE_QUALITY as u32, 0, face.as_ptr());
            let old = SelectObject(dc, font as _);
            SetBkMode(dc, TRANSPARENT as i32);
            SetTextColor(dc, 0x00FFFFFF);
            let text = wide(&TEXT.lock().map(|t| t.clone()).unwrap_or_default());
            rect.left = 6;
            DrawTextW(dc, text.as_ptr(), -1, &mut rect, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            SelectObject(dc, old);
            DeleteObject(font as _);
            EndPaint(hwnd, &ps);
            0
        }
        WM_DESTROY => 0,
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn place(hwnd: HWND, game_pid: u32, corner: Corner) {
    // SAFETY: plain window and monitor calls on handles Windows gave.
    unsafe {
        let game = crate::game_window::window(game_pid).map(|h| h.get() as HWND).unwrap_or(std::ptr::null_mut());
        let monitor = MonitorFromWindow(game, MONITOR_DEFAULTTOPRIMARY);
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(monitor, &mut info) == 0 {
            return;
        }
        let r = info.rcMonitor;
        let x = match corner {
            Corner::TopLeft | Corner::BottomLeft => r.left + MARGIN,
            _ => r.right - BOX_W - MARGIN,
        };
        let y = match corner {
            Corner::TopLeft | Corner::TopRight => r.top + MARGIN,
            _ => r.bottom - BOX_H - MARGIN,
        };
        SetWindowPos(hwnd, HWND_TOPMOST, x, y, BOX_W, BOX_H, SWP_NOACTIVATE);
    }
}

fn run_box(game_pid: u32, corner: Corner, stop: &AtomicBool, ready: std::sync::mpsc::Sender<u32>) {
    // SAFETY: a window class and window owned by this thread, destroyed below.
    unsafe {
        let _ = ready.send(GetCurrentThreadId());
        let instance = GetModuleHandleW(std::ptr::null());
        let class = wide("FPSgamesFpsCounter");
        let wc = WNDCLASSW {
            lpfnWndProc: Some(wnd_proc),
            hInstance: instance,
            lpszClassName: class.as_ptr(),
            ..std::mem::zeroed()
        };
        RegisterClassW(&wc); // fails harmlessly when already registered
        let title = wide("FPSgames FPS");
        let hwnd = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOACTIVATE,
            class.as_ptr(),
            title.as_ptr(),
            WS_POPUP,
            0,
            0,
            BOX_W,
            BOX_H,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            instance,
            std::ptr::null(),
        );
        if hwnd.is_null() {
            log::warn!("fps: the counter's window could not be made");
            return;
        }
        SetLayeredWindowAttributes(hwnd, 0, 225, LWA_ALPHA);
        place(hwnd, game_pid, corner);
        // Redraw twice a second; place again every few seconds (the game's
        // window shows up after it starts) and hide for exclusive fullscreen.
        SetTimer(hwnd, 1, 500, None);
        let mut shown = false;
        let mut last_check = Instant::now() - Duration::from_secs(10);
        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            if stop.load(Ordering::Relaxed) {
                break;
            }
            if msg.message == WM_TIMER && last_check.elapsed() >= Duration::from_secs(3) {
                last_check = Instant::now();
                let fullscreen = heronite_platform::overlay_window::exclusive_fullscreen();
                if fullscreen && shown {
                    ShowWindow(hwnd, SW_HIDE);
                    shown = false;
                } else if !fullscreen {
                    place(hwnd, game_pid, corner);
                    if !shown {
                        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                        shown = true;
                    }
                }
            }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        KillTimer(hwnd, 1);
        DestroyWindow(hwnd);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_busiest_process_gives_the_fps() {
        let now = Instant::now();
        let mut frames = HashMap::new();
        frames.insert(1, (0..60).map(|i| (now - Duration::from_millis(i * 16), 16.6)).collect::<VecDeque<_>>());
        frames.insert(2, (0..10).map(|i| (now - Duration::from_millis(i * 100), 100.)).collect::<VecDeque<_>>());
        let text = compute(&frames, now).unwrap();
        assert!(text.starts_with("60 FPS"), "{text}");
    }
}
