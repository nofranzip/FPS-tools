//! Sin dispositivos: el micrófono es un WAV en bucle (FPSVOICE_MIC) y la salida se descarta.
use super::Devices;
use crate::ajustes::Ajustes;
use crate::motor::{Mixer, Shared};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};
use std::sync::Arc;
use std::time::{Duration, Instant};

pub struct Backend {
    stop: Option<Arc<AtomicBool>>,
}

impl Backend {
    pub fn new(_: Arc<Shared>, _: Arc<AtomicU32>) -> Self {
        Backend { stop: None }
    }
    pub fn cable(&mut self) -> bool {
        std::env::var_os("FPSVOICE_SIN_CABLE").is_none()
    }
    pub fn devices(&mut self) -> Devices {
        Devices {
            mics: vec!["Micrófono (USB Audio)".into(), "Line In (Realtek)".into()], salidas: vec!["Audífonos (Realtek)".into()],
            mic: "Micrófono (USB Audio)".into(), salida: "Audífonos (Realtek)".into(),
        }
    }
    pub fn run(&mut self, mut mixer: Mixer, _: &Ajustes) -> Result<bool, String> {
        let wav = std::env::var_os("FPSVOICE_MIC").and_then(|p| std::fs::read(p).ok()).and_then(|b| crate::decodificar::decode(b, "wav", 48000).ok()).unwrap_or_default();
        let stop = Arc::new(AtomicBool::new(false));
        self.stop = Some(stop.clone());
        std::thread::spawn(move || {
            const N: usize = 480;
            let (start, mut k) = (Instant::now(), 0usize);
            let mut o = [[0f32; N]; 4];
            while !stop.load(Relaxed) {
                let mic: Vec<f32> = (0..N).map(|i| if wav.is_empty() { 0.0 } else { wav[(k * N + i) % wav.len()][0] as f32 / 32768.0 }).collect();
                let [a, b, c, d] = &mut o;
                mixer.render([&mic, &mic], [a, b, c, d]);
                k += 1;
                std::thread::sleep((start + Duration::from_millis(10 * k as u64)).saturating_duration_since(Instant::now()));
            }
        });
        Ok(self.cable())
    }
    pub fn close(&mut self) {
        if let Some(s) = self.stop.take() {
            s.store(true, Relaxed);
        }
    }
    pub fn sync(&mut self, _: &Ajustes, _: bool, _: bool) {}
}
