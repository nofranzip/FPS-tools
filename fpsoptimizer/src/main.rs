#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

fn main() {
    if !primera() {
        return;
    }
    let pagina = std::env::args().find_map(|a| a.strip_prefix("--pagina=")?.parse().ok()).unwrap_or(0);
    if let Err(e) = fpsoptimizer::ventana::correr(pagina) {
        fallo(&format!("No se pudo abrir la ventana: {e}"));
        std::process::exit(1);
    }
    std::process::exit(0);
}

/// Falso si ya estaba abierto; en ese caso muestra esa ventana.
#[cfg(windows)]
fn primera() -> bool {
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
    use windows::Win32::System::Threading::CreateMutexW;
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, SetForegroundWindow, ShowWindow, SW_RESTORE};
    unsafe {
        let m = CreateMutexW(None, false, w!("FPSOptimizerAbierto"));
        if m.is_ok() && GetLastError() == ERROR_ALREADY_EXISTS {
            if let Ok(h) = FindWindowW(PCWSTR::null(), w!("FPS Optimizer")) {
                let _ = ShowWindow(h, SW_RESTORE);
                let _ = SetForegroundWindow(h);
            }
            return false;
        }
    }
    true
}
#[cfg(windows)]
fn fallo(t: &str) {
    use windows::core::{w, HSTRING};
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR};
    unsafe { MessageBoxW(None, &HSTRING::from(t), w!("FPS Optimizer"), MB_ICONERROR) };
}
#[cfg(not(windows))]
fn primera() -> bool {
    true
}
#[cfg(not(windows))]
fn fallo(t: &str) {
    eprintln!("{t}");
}
