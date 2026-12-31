//! FPS Voice: micrófono limpio, cambiador de voz y sonidos.
pub mod ajustes;
pub mod audio;
pub mod clics;
pub mod decodificar;
pub mod efectos;
pub mod estudio;
pub mod motor;
pub mod nucleo;
pub mod ruido;
pub mod rutas;
pub mod sistema;
pub mod ventana;
pub mod voces;

/// Los números diminutos que quedan en los filtros durante el silencio frenan mucho a la CPU.
pub fn sin_denormales() {
    #[cfg(target_arch = "x86_64")]
    #[allow(deprecated)]
    unsafe {
        use std::arch::x86_64::{_mm_getcsr, _mm_setcsr};
        _mm_setcsr(_mm_getcsr() | 0x8040);
    }
}

/// Prioridad de audio: sin ella un juego pesado hace saltar la voz.
pub fn prioridad_audio() {
    #[cfg(windows)]
    unsafe {
        let _ = windows::Win32::System::Threading::AvSetMmThreadCharacteristicsW(windows::core::w!("Pro Audio"), &mut 0);
    }
}
