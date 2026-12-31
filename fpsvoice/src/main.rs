#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
use fpsvoice::{nucleo::Core, sistema, ventana};
use std::sync::atomic::Ordering::Relaxed;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if !sistema::primera() {
        return; // ya estaba abierto: se mostró esa ventana
    }
    let core = Core::new();
    let vigia = {
        let core = core.clone();
        std::thread::spawn(move || core.vigilar())
    };
    let suena = core.clone();
    sistema::iniciar(ventana::pedido, move |g| suena.clicador.golpe(&suena.motor, g));
    if let Some(n) = args.iter().find_map(|a| a.strip_prefix("--pagina=")).and_then(|n| n.parse().ok()) {
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(1));
            ventana::pagina(n);
        });
    }
    let r = ventana::correr(&core, args.iter().any(|a| a == "--bandeja"));
    sistema::quitar_icono();
    core.cerrando.store(true, Relaxed);
    vigia.thread().unpark();
    let _ = vigia.join();
    if let Err(e) = r {
        rfd::MessageDialog::new().set_title("FPS Voice").set_description(format!("No se pudo abrir la ventana: {e}")).show();
        std::process::exit(1);
    }
    std::process::exit(0);
}
