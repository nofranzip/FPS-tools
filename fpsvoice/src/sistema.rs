//! Lo que depende de Windows: bandeja, teclas globales, inicio automático y el micrófono virtual.
use crate::clics::Golpe;
use std::collections::BTreeMap;

/// Lo que piden la bandeja o las teclas.
pub enum Pedido {
    Mostrar,
    Salir,
    Accion(String),
}

pub use so::*;

/// "Ctrl+Alt+M" -> modificadores de Windows y código de tecla.
pub fn combinacion(texto: &str) -> Option<(u32, u32)> {
    let (mut mods, mut vk) = (0, None);
    for parte in texto.split('+') {
        match parte {
            "Alt" => mods |= 1,
            "Ctrl" => mods |= 2,
            "Shift" => mods |= 4,
            t => vk = codigo(t),
        }
    }
    vk.map(|v| (mods, v))
}

fn codigo(t: &str) -> Option<u32> {
    let b = t.as_bytes();
    match b {
        [c] if c.is_ascii_uppercase() || c.is_ascii_digit() => Some(*c as u32),
        [b'F', ..] => t[1..].parse::<u32>().ok().filter(|n| (1..=24).contains(n)).map(|n| 0x6F + n),
        _ => t.strip_prefix("Num").and_then(|n| n.parse::<u32>().ok()).filter(|n| *n <= 9).map(|n| 0x60 + n),
    }
}

pub fn nombre(vk: u32) -> Option<String> {
    match vk {
        0x30..=0x39 | 0x41..=0x5A => Some((vk as u8 as char).to_string()),
        0x60..=0x69 => Some(format!("Num{}", vk - 0x60)),
        0x70..=0x87 => Some(format!("F{}", vk - 0x6F)),
        _ => None,
    }
}

/// Letras y números solos no sirven: dejarían de escribirse en los juegos y en el chat.
pub fn sirve(texto: &str) -> bool {
    combinacion(texto).is_some_and(|(mods, vk)| mods & 3 != 0 || vk >= 0x60)
}

#[cfg(not(windows))]
mod so {
    use super::*;
    pub fn iniciar(_: impl Fn(Pedido) + Send + Sync + 'static, _: impl Fn(Golpe) + Send + Sync + 'static) {}
    pub fn oir_entrada(_: bool, _: bool) {}
    pub fn primera() -> bool {
        true
    }
    pub fn teclas(_: BTreeMap<String, String>) {}
    pub fn pausar_teclas(_: bool) {}
    pub fn capturar() -> Option<String> {
        None
    }
    pub fn con_windows(_: bool) {}
    pub fn instalar_cable() -> Result<(), String> {
        Err("solo en Windows".into())
    }
    pub fn abrir(_: &std::ffi::OsStr) {}
    pub fn quitar_icono() {}
}

#[cfg(windows)]
mod so {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering::Relaxed};
    use std::sync::{Mutex, OnceLock};
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND, LPARAM, LRESULT, POINT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
    use windows::Win32::System::Threading::CreateMutexW;
    use windows::Win32::UI::Input::{
        GetRawInputData, RegisterRawInputDevices, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RIDEV_INPUTSINK, RIDEV_REMOVE, RID_INPUT,
        RIM_TYPEKEYBOARD, RIM_TYPEMOUSE,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_NOREPEAT};
    use windows::Win32::UI::Shell::{Shell_NotifyIconW, NIF_ICON, NIF_MESSAGE, NIF_TIP, NIM_ADD, NIM_DELETE, NOTIFYICONDATAW};
    use windows::Win32::UI::WindowsAndMessaging::*;

    const CLASE: PCWSTR = w!("FPSVoiceBandeja");
    const ICONO: u32 = WM_APP + 1;
    const TECLAS: u32 = WM_APP + 2;
    const MOSTRAR: u32 = WM_APP + 3;
    const ENTRADA: u32 = WM_APP + 4;

    static VENTANA: AtomicIsize = AtomicIsize::new(0);
    static PAUSA: AtomicBool = AtomicBool::new(false);
    static MAPA: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());
    static PUESTAS: Mutex<Vec<String>> = Mutex::new(Vec::new());
    static AVISA: OnceLock<Box<dyn Fn(Pedido) + Send + Sync>> = OnceLock::new();
    static GOLPEA: OnceLock<Box<dyn Fn(Golpe) + Send + Sync>> = OnceLock::new();
    static OIR: [AtomicBool; 2] = [AtomicBool::new(false), AtomicBool::new(false)]; // teclado, mouse
    static OYENDO: [AtomicBool; 2] = [AtomicBool::new(false), AtomicBool::new(false)];
    static REINICIO: OnceLock<u32> = OnceLock::new();

    fn ventana() -> Option<HWND> {
        let h = VENTANA.load(Relaxed);
        (h != 0).then_some(HWND(h as _))
    }

    /// Falso si FPS Voice ya estaba abierto (y le pide que se muestre).
    pub fn primera() -> bool {
        unsafe {
            let m = CreateMutexW(None, false, w!("FPSVoiceAbierto"));
            if m.is_ok() && GetLastError() == ERROR_ALREADY_EXISTS {
                if let Ok(h) = FindWindowW(CLASE, PCWSTR::null()) {
                    let _ = PostMessageW(Some(h), MOSTRAR, WPARAM(0), LPARAM(0));
                }
                return false;
            }
        }
        true
    }

    pub fn iniciar(avisa: impl Fn(Pedido) + Send + Sync + 'static, golpea: impl Fn(Golpe) + Send + Sync + 'static) {
        let _ = AVISA.set(Box::new(avisa));
        let _ = GOLPEA.set(Box::new(golpea));
        std::thread::spawn(|| unsafe {
            let Ok(modulo) = GetModuleHandleW(None) else { return };
            let clase = WNDCLASSW { lpfnWndProc: Some(proceso), hInstance: modulo.into(), lpszClassName: CLASE, ..Default::default() };
            RegisterClassW(&clase);
            let _ = REINICIO.set(RegisterWindowMessageW(w!("TaskbarCreated")));
            let Ok(h) = CreateWindowExW(WINDOW_EX_STYLE(0), CLASE, w!("FPS Voice"), WINDOW_STYLE(0), 0, 0, 0, 0, None, None, Some(modulo.into()), None) else { return };
            VENTANA.store(h.0 as isize, Relaxed);
            icono(h, true);
            registrar(h);
            entrada(h);
            let mut m = MSG::default();
            while GetMessageW(&mut m, None, 0, 0).as_bool() {
                DispatchMessageW(&m);
            }
        });
    }

    unsafe fn icono(h: HWND, poner: bool) {
        let mut d = NOTIFYICONDATAW { cbSize: size_of::<NOTIFYICONDATAW>() as u32, hWnd: h, uID: 1, ..Default::default() };
        if poner {
            d.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
            d.uCallbackMessage = ICONO;
            let modulo = GetModuleHandleW(None).unwrap_or_default();
            d.hIcon = LoadIconW(Some(modulo.into()), PCWSTR(1 as _)).unwrap_or_default();
            for (a, b) in d.szTip.iter_mut().zip("FPS Voice".encode_utf16()) {
                *a = b;
            }
        }
        let _ = Shell_NotifyIconW(if poner { NIM_ADD } else { NIM_DELETE }, &d);
    }

    pub fn quitar_icono() {
        if let Some(h) = ventana() {
            unsafe { icono(h, false) };
        }
    }

    unsafe fn registrar(h: HWND) {
        let mut puestas = PUESTAS.lock().unwrap();
        for i in 0..puestas.len() {
            let _ = UnregisterHotKey(Some(h), i as i32 + 1);
        }
        puestas.clear();
        if PAUSA.load(Relaxed) {
            return;
        }
        for (accion, combo) in MAPA.lock().unwrap().iter() {
            if let Some((mods, vk)) = combinacion(combo).filter(|_| sirve(combo)) {
                puestas.push(accion.clone());
                let _ = RegisterHotKey(Some(h), puestas.len() as i32, HOT_KEY_MODIFIERS(mods) | MOD_NOREPEAT, vk);
            }
        }
    }

    fn avisa(p: Pedido) {
        if let Some(f) = AVISA.get() {
            f(p);
        }
    }

    unsafe extern "system" fn proceso(h: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        match msg {
            WM_HOTKEY => {
                let accion = PUESTAS.lock().unwrap().get(w.0.wrapping_sub(1)).cloned();
                if let Some(a) = accion {
                    avisa(Pedido::Accion(a));
                }
            }
            TECLAS => registrar(h),
            ENTRADA => entrada(h),
            WM_INPUT => {
                leer_entrada(l);
                return DefWindowProcW(h, msg, w, l);
            }
            MOSTRAR => avisa(Pedido::Mostrar),
            ICONO => match l.0 as u32 {
                WM_LBUTTONUP => avisa(Pedido::Mostrar),
                WM_RBUTTONUP => menu(h),
                _ => {}
            },
            _ if REINICIO.get() == Some(&msg) => icono(h, true), // se reinició el explorador
            _ => return DefWindowProcW(h, msg, w, l),
        }
        LRESULT(0)
    }

    unsafe fn menu(h: HWND) {
        let Ok(m) = CreatePopupMenu() else { return };
        let _ = AppendMenuW(m, MF_STRING, 1, w!("Abrir FPS Voice"));
        let _ = AppendMenuW(m, MF_STRING, 2, w!("Silenciar o activar el micrófono"));
        let _ = AppendMenuW(m, MF_STRING, 3, w!("Poner o quitar la voz"));
        let _ = AppendMenuW(m, MF_SEPARATOR, 0, PCWSTR::null());
        let _ = AppendMenuW(m, MF_STRING, 4, w!("Salir"));
        let mut p = POINT::default();
        let _ = GetCursorPos(&mut p);
        let _ = SetForegroundWindow(h); // sin esto el menú no se cierra al hacer clic fuera
        let r = TrackPopupMenu(m, TPM_RETURNCMD | TPM_RIGHTBUTTON, p.x, p.y, None, h, None);
        let _ = DestroyMenu(m);
        match r.0 {
            1 => avisa(Pedido::Mostrar),
            2 => avisa(Pedido::Accion("silencio".into())),
            3 => avisa(Pedido::Accion("voz".into())),
            4 => avisa(Pedido::Salir),
            _ => {}
        }
    }

    /// Oír teclas y clics mientras otro programa está al frente. Se pide con Raw Input, lo mismo que
    /// usan los juegos: nada de ganchos que un antitrampas pueda tomar a mal, y solo si está encendido.
    pub fn oir_entrada(teclado: bool, mouse: bool) {
        OIR[0].store(teclado, Relaxed);
        OIR[1].store(mouse, Relaxed);
        if let Some(h) = ventana() {
            let _ = unsafe { PostMessageW(Some(h), ENTRADA, WPARAM(0), LPARAM(0)) };
        }
    }

    unsafe fn entrada(h: HWND) {
        for (i, uso) in [(0, 6), (1, 2)] {
            let quiere = OIR[i].load(Relaxed);
            if OYENDO[i].swap(quiere, Relaxed) != quiere {
                let d = RAWINPUTDEVICE {
                    usUsagePage: 1, usUsage: uso, dwFlags: if quiere { RIDEV_INPUTSINK } else { RIDEV_REMOVE },
                    hwndTarget: if quiere { h } else { HWND::default() },
                };
                let _ = RegisterRawInputDevices(&[d], size_of::<RAWINPUTDEVICE>() as u32);
            }
        }
    }

    unsafe fn leer_entrada(l: LPARAM) {
        let Some(golpea) = GOLPEA.get() else { return };
        let mut r = RAWINPUT::default();
        let mut n = size_of::<RAWINPUT>() as u32;
        let leido = GetRawInputData(HRAWINPUT(l.0 as _), RID_INPUT, Some((&mut r as *mut RAWINPUT).cast()), &mut n, size_of::<RAWINPUTHEADER>() as u32);
        if leido == u32::MAX || leido == 0 {
            return;
        }
        if r.header.dwType == RIM_TYPEKEYBOARD.0 {
            let k = r.data.keyboard;
            if k.VKey != 0xFF {
                golpea(Golpe::Tecla { vk: k.VKey, baja: k.Flags as u32 & RI_KEY_BREAK == 0 });
            }
        } else if r.header.dwType == RIM_TYPEMOUSE.0 {
            let b = r.data.mouse.Anonymous.Anonymous.usButtonFlags as u32;
            for (bit, boton, baja) in [
                (RI_MOUSE_LEFT_BUTTON_DOWN, 0, true), (RI_MOUSE_LEFT_BUTTON_UP, 0, false), (RI_MOUSE_RIGHT_BUTTON_DOWN, 1, true),
                (RI_MOUSE_RIGHT_BUTTON_UP, 1, false), (RI_MOUSE_MIDDLE_BUTTON_DOWN, 2, true), (RI_MOUSE_MIDDLE_BUTTON_UP, 2, false),
            ] {
                if b & bit != 0 {
                    golpea(Golpe::Mouse { boton, baja });
                }
            }
        }
    }

    fn renovar() {
        if let Some(h) = ventana() {
            let _ = unsafe { PostMessageW(Some(h), TECLAS, WPARAM(0), LPARAM(0)) };
        }
    }

    pub fn teclas(mapa: BTreeMap<String, String>) {
        *MAPA.lock().unwrap() = mapa;
        renovar();
    }

    /// Mientras se elige una tecla nueva, las actuales no deben dispararse.
    pub fn pausar_teclas(si: bool) {
        PAUSA.store(si, Relaxed);
        renovar();
    }

    /// La combinación que se está apretando ahora mismo.
    pub fn capturar() -> Option<String> {
        let baja = |vk: i32| unsafe { GetAsyncKeyState(vk) } < 0;
        let tecla = (0x30..=0x87u32).filter(|v| baja(*v as i32)).find_map(super::nombre)?;
        let mut t = String::new();
        for (vk, n) in [(0x11, "Ctrl+"), (0x12, "Alt+"), (0x10, "Shift+")] {
            if baja(vk) {
                t += n;
            }
        }
        Some(t + &tecla)
    }

    pub fn con_windows(si: bool) {
        let clave = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
        unsafe {
            if si {
                let Ok(exe) = std::env::current_exe() else { return };
                let v: Vec<u16> = format!("\"{}\" --bandeja", exe.display()).encode_utf16().chain([0]).collect();
                let _ = RegSetKeyValueW(HKEY_CURRENT_USER, clave, w!("FPSVoice"), REG_SZ.0, Some(v.as_ptr().cast()), v.len() as u32 * 2);
            } else {
                let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, clave, w!("FPSVoice"));
            }
        }
    }

    pub fn abrir(que: &std::ffi::OsStr) {
        let _ = std::process::Command::new("explorer.exe").arg(que).spawn();
    }

    /// Baja VB-CABLE de la página de su autor, comprueba la firma y abre su instalador.
    pub fn instalar_cable() -> Result<(), String> {
        use std::os::windows::process::CommandExt;
        let salida = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", include_str!("../installer/cable.ps1")])
            .creation_flags(0x0800_0000) // sin ventana negra
            .output()
            .map_err(|e| e.to_string())?;
        if salida.status.success() {
            return Ok(());
        }
        Err(match salida.status.code() {
            Some(2) => "No se pudo descargar el micrófono virtual. Revisa tu internet e inténtalo de nuevo.",
            Some(3) => "La descarga no trae la firma de VB-Audio, así que no la abrí.",
            _ => "No se instaló: hay que aceptar el permiso de administrador que pide Windows.",
        }
        .into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn combinaciones() {
        assert_eq!(combinacion("Ctrl+Alt+M"), Some((3, 0x4D)));
        assert_eq!(combinacion("F5"), Some((0, 0x74)));
        assert_eq!(combinacion("Shift+Num3"), Some((4, 0x63)));
        assert!(sirve("F5") && sirve("Num1") && sirve("Ctrl+1") && !sirve("A") && !sirve("Shift+A") && !sirve("Ctrl"));
        for vk in 0..255 {
            if let Some(n) = nombre(vk) {
                assert_eq!(combinacion(&n), Some((0, vk)));
            }
        }
    }
}
