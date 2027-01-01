//! FPS Optimizer. Los ajustes salen de WinUtil (Chris Titus Tech) y Win11Debloat (Raphire), ambos MIT.
pub mod ajustes;
pub mod arranque;
pub mod catalogo;
pub mod equipo;
pub mod juegos;
pub mod limpieza;
pub mod proceso;
pub mod programas;
pub mod registro;
pub mod tarjeta;
pub mod ventana;

use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

/// En `dice`: no se sabe cuánto falta y ya no se puede detener.
pub const SIN_PARAR: f32 = -2.0;

/// Cómo una tarea larga cuenta por dónde va y se entera de que la cancelaron.
pub struct Avance<'a> {
    pub parar: &'a AtomicBool,
    pub dice: &'a dyn Fn(&str, f32),
}

impl Avance<'_> {
    pub fn parado(&self) -> bool {
        self.parar.load(Relaxed)
    }
}

/// Con múltiplos de 1024, como los muestra Windows.
pub fn tamano(b: u64) -> String {
    const M: f64 = 1048576.0;
    const G: f64 = 1073741824.0;
    let b = b as f64;
    let t = if b >= G {
        format!("{:.1} GB", b / G)
    } else if b >= M {
        format!("{:.0} MB", b / M)
    } else if b >= 1024.0 {
        format!("{:.0} KB", b / 1024.0)
    } else {
        format!("{b:.0} B")
    };
    t.replace('.', ",")
}
