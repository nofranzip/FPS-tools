//! A box over the game on Windows: a layered window showing an image with
//! real transparency (`UpdateLayeredWindow`), always on top, that the mouse
//! goes through and that never takes the focus. While it is being moved it
//! takes the mouse: drag to move, the wheel to resize, double click (or
//! right click) when done.

use std::sync::Mutex;

use tiny_skia::Pixmap;
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM};
use windows_sys::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC, SelectObject, AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, BLENDFUNCTION, DIB_RGB_COLORS,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, GetWindowLongW, GetWindowRect, RegisterClassW, SendMessageW, SetWindowLongW, SetWindowPos,
    ShowWindow, UpdateLayeredWindow, CS_DBLCLKS, GWL_EXSTYLE, HTCAPTION, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_HIDE,
    SW_SHOWNOACTIVATE, ULW_ALPHA, WM_EXITSIZEMOVE, WM_LBUTTONDBLCLK, WM_LBUTTONDOWN, WM_MOUSEWHEEL, WM_NCLBUTTONDOWN, WM_RBUTTONUP,
    WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
};

/// What the user did to a box being moved.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Event {
    Moved,
    /// Wheel up (bigger) or down.
    Wheel(i32),
    Done,
}

/// Events of the window procedure, read by the boxes' thread.
static EVENTS: Mutex<Vec<(isize, Event)>> = Mutex::new(Vec::new());

pub fn take_events() -> Vec<(isize, Event)> {
    std::mem::take(&mut *EVENTS.lock().unwrap())
}

fn push(hwnd: HWND, e: Event) {
    EVENTS.lock().unwrap().push((hwnd as isize, e));
}

unsafe extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_LBUTTONDOWN => {
            // Windows' own move loop, as if the title bar were dragged.
            ReleaseCapture();
            SendMessageW(hwnd, WM_NCLBUTTONDOWN, HTCAPTION as usize, 0);
            0
        }
        WM_EXITSIZEMOVE => {
            push(hwnd, Event::Moved);
            0
        }
        WM_MOUSEWHEEL => {
            let delta = ((wparam >> 16) & 0xFFFF) as u16 as i16;
            push(hwnd, Event::Wheel(if delta > 0 { 1 } else { -1 }));
            0
        }
        WM_LBUTTONDBLCLK | WM_RBUTTONUP => {
            push(hwnd, Event::Done);
            0
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

pub struct LayeredBox {
    pub hwnd: HWND,
    shown: bool,
    pub size: (i32, i32),
}

impl LayeredBox {
    /// Must be made and used on one thread with a message loop.
    pub fn new(name: &str) -> Option<Self> {
        // SAFETY: a window class and a window of this thread.
        unsafe {
            let instance = GetModuleHandleW(std::ptr::null());
            let class = wide("FPSgamesStreamBox");
            let wc = WNDCLASSW { style: CS_DBLCLKS, lpfnWndProc: Some(wnd_proc), hInstance: instance, lpszClassName: class.as_ptr(), ..std::mem::zeroed() };
            RegisterClassW(&wc);
            let title = wide(name);
            let hwnd = CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT,
                class.as_ptr(),
                title.as_ptr(),
                WS_POPUP,
                0,
                0,
                1,
                1,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                instance,
                std::ptr::null(),
            );
            (!hwnd.is_null()).then_some(LayeredBox { hwnd, shown: false, size: (1, 1) })
        }
    }

    /// Shows `img` with its top-left corner at `(x, y)`.
    pub fn show(&mut self, img: &Pixmap, x: i32, y: i32) {
        let (w, h) = (img.width() as i32, img.height() as i32);
        // SAFETY: a DIB section of the image's size, released below; the
        // pixels are copied in as Windows wants them (premultiplied BGRA).
        unsafe {
            let screen = GetDC(std::ptr::null_mut());
            let mem = CreateCompatibleDC(screen);
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..std::mem::zeroed()
            };
            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let bmp = CreateDIBSection(mem, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
            if bmp.is_null() || bits.is_null() {
                DeleteDC(mem);
                ReleaseDC(std::ptr::null_mut(), screen);
                return;
            }
            let dst = std::slice::from_raw_parts_mut(bits as *mut u8, (w * h * 4) as usize);
            for (d, p) in dst.chunks_exact_mut(4).zip(img.pixels()) {
                d[0] = p.blue();
                d[1] = p.green();
                d[2] = p.red();
                d[3] = p.alpha();
            }
            let old = SelectObject(mem, bmp as _);
            let pos = POINT { x, y };
            let size = SIZE { cx: w, cy: h };
            let src = POINT { x: 0, y: 0 };
            let blend = BLENDFUNCTION { BlendOp: AC_SRC_OVER as u8, BlendFlags: 0, SourceConstantAlpha: 255, AlphaFormat: AC_SRC_ALPHA as u8 };
            UpdateLayeredWindow(self.hwnd, screen, &pos, &size, mem, &src, 0, &blend, ULW_ALPHA);
            SelectObject(mem, old);
            DeleteObject(bmp as _);
            DeleteDC(mem);
            ReleaseDC(std::ptr::null_mut(), screen);
            self.size = (w, h);
            if !self.shown {
                ShowWindow(self.hwnd, SW_SHOWNOACTIVATE);
                self.shown = true;
            }
            SetWindowPos(self.hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }

    pub fn hide(&mut self) {
        if self.shown {
            // SAFETY: this thread's window.
            unsafe { ShowWindow(self.hwnd, SW_HIDE) };
            self.shown = false;
        }
    }

    pub fn shown(&self) -> bool {
        self.shown
    }

    /// Takes the mouse (to be moved) or lets it through.
    pub fn set_movable(&self, movable: bool) {
        // SAFETY: this thread's window.
        unsafe {
            let ex = GetWindowLongW(self.hwnd, GWL_EXSTYLE) as u32;
            let ex = if movable { ex & !WS_EX_TRANSPARENT } else { ex | WS_EX_TRANSPARENT };
            SetWindowLongW(self.hwnd, GWL_EXSTYLE, ex as i32);
        }
    }

    pub fn position(&self) -> (i32, i32) {
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        // SAFETY: this thread's window; `r` is a local.
        unsafe { GetWindowRect(self.hwnd, &mut r) };
        (r.left, r.top)
    }
}

impl Drop for LayeredBox {
    fn drop(&mut self) {
        // SAFETY: this thread's window.
        unsafe { DestroyWindow(self.hwnd) };
    }
}
