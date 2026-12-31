//! Dónde se guarda cada cosa.
use std::path::PathBuf;

/// Carpeta de datos: %APPDATA%\FPSVoice (o la que diga FPSVOICE_DATOS, para pruebas).
pub fn datos() -> PathBuf {
    if let Some(d) = std::env::var_os("FPSVOICE_DATOS") {
        return d.into();
    }
    let base = if cfg!(windows) { std::env::var_os("APPDATA").map(PathBuf::from) } else { std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")) };
    base.unwrap_or_default().join("FPSVoice")
}

pub fn ajustes() -> PathBuf {
    datos().join("ajustes.json")
}
pub fn sonidos() -> PathBuf {
    datos().join("sonidos")
}
pub fn voces() -> PathBuf {
    datos().join("voces")
}

/// Nombre de archivo válido en Windows.
pub fn limpio(nombre: &str) -> String {
    let s: String = nombre.chars().map(|c| if c < ' ' || "/\\:*?\"<>|".contains(c) { ' ' } else { c }).collect();
    let s: String = s.trim_matches([' ', '.']).chars().take(80).collect();
    let s = s.trim().to_string();
    let base = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reservado = matches!(base.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (base.len() == 4 && (base.starts_with("COM") || base.starts_with("LPT")) && base.ends_with(|c: char| c.is_ascii_digit()));
    if reservado { format!("_{s}") } else { s }
}

/// Ruta libre: agrega " 2", " 3"… si ya existe.
pub fn libre(dir: &std::path::Path, nombre: &str, ext: &str) -> PathBuf {
    let mut p = dir.join(format!("{nombre}.{ext}"));
    let mut n = 2;
    while p.exists() {
        p = dir.join(format!("{nombre} {n}.{ext}"));
        n += 1;
    }
    p
}

/// Escribe sin dejar nunca el archivo a medias.
pub fn guardar(ruta: &std::path::Path, texto: &[u8]) -> std::io::Result<()> {
    if let Some(d) = ruta.parent() {
        std::fs::create_dir_all(d)?;
    }
    let tmp = ruta.with_extension("tmp");
    std::fs::write(&tmp, texto)?;
    std::fs::rename(tmp, ruta)
}
