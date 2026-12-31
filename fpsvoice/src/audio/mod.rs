//! Dispositivos de audio. En Windows, WASAPI; fuera de Windows, una simulación para pruebas y capturas.
#[cfg(not(windows))]
#[path = "simulado.rs"]
mod sistema;
#[cfg(windows)]
#[path = "windows.rs"]
mod sistema;
pub use sistema::Backend;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Devices {
    pub mics: Vec<String>,
    pub salidas: Vec<String>,
    pub mic: String,    // el predeterminado
    pub salida: String, // ídem
}
