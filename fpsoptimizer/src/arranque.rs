//! Programas que se abren al prender el PC. Usa el mismo interruptor que el Administrador de tareas.
use crate::registro::{self, Dato, Raiz};
use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct Arranca {
    pub nombre: String,
    pub orden: String,
    pub activo: bool,
    raiz: Raiz,
    lista: &'static str,
}

const APROBADOS: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved";

pub fn leer() -> Vec<Arranca> {
    if cfg!(not(windows)) {
        return [("Discord", "Discord", true), ("Steam", "steam.exe", true), ("Spotify", "Spotify.exe", true), ("OneDrive", "OneDrive.exe", false), ("EpicGamesLauncher", "EpicGamesLauncher.exe", true)]
            .map(|(n, o, activo)| Arranca { nombre: n.into(), orden: o.into(), activo, raiz: Raiz::Usuario, lista: "Run" })
            .into();
    }
    let mut v = vec![];
    for (raiz, ruta, lista) in [
        (Raiz::Usuario, r"Software\Microsoft\Windows\CurrentVersion\Run", "Run"),
        (Raiz::Pc, r"Software\Microsoft\Windows\CurrentVersion\Run", "Run"),
        (Raiz::Pc, r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", "Run32"),
    ] {
        for n in registro::valores(raiz, ruta) {
            // el ícono del antivirus de Windows se queda
            if n.is_empty() || n == "SecurityHealth" {
                continue;
            }
            let orden = registro::texto(raiz, ruta, &n).unwrap_or_default();
            v.push(nuevo(n, exe(&orden), raiz, lista));
        }
    }
    for (raiz, var) in [(Raiz::Usuario, "APPDATA"), (Raiz::Pc, "ProgramData")] {
        let Some(d) = std::env::var_os(var) else { continue };
        for e in std::fs::read_dir(PathBuf::from(d).join(r"Microsoft\Windows\Start Menu\Programs\Startup")).into_iter().flatten().flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.to_lowercase() != "desktop.ini" {
                v.push(nuevo(n, "Acceso directo".into(), raiz, "StartupFolder"));
            }
        }
    }
    v.sort_by_key(|a| a.nombre.to_lowercase());
    v
}

fn nuevo(nombre: String, orden: String, raiz: Raiz, lista: &'static str) -> Arranca {
    let d = registro::leer(raiz, &format!(r"{APROBADOS}\{lista}"), &nombre).ok().flatten();
    // impar: apagado
    let activo = d.and_then(|d| d.bytes.first().copied()).is_none_or(|b| b & 1 == 0);
    Arranca { nombre, orden, activo, raiz, lista }
}

/// El nombre del programa dentro de la orden completa.
fn exe(orden: &str) -> String {
    let o = orden.trim();
    let ruta = match o.strip_prefix('"') {
        Some(r) => r.split('"').next().unwrap_or(r),
        None => o.to_lowercase().find(".exe").map_or(o, |i| o.get(..i + 4).unwrap_or(o)),
    };
    ruta.rsplit(['\\', '/']).next().unwrap_or(ruta).into()
}

pub fn cambiar(a: &Arranca, activo: bool) -> Result<(), String> {
    let mut b = [0u8; 12];
    b[0] = if activo { 2 } else { 3 };
    registro::escribir(a.raiz, &format!(r"{APROBADOS}\{}", a.lista), &a.nombre, &Dato::binario(&b)).map_err(|e| format!("{}: {e}", a.nombre))
}

#[test]
fn saca_el_programa() {
    assert_eq!(exe(r#""C:\Program Files\Steam\steam.exe" -silent"#), "steam.exe");
    assert_eq!(exe(r"C:\Archivos de programa\X y\App.EXE /tray"), "App.EXE");
    assert_eq!(exe("raro"), "raro");
}
