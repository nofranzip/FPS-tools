//! Teclado y mouse simulados: cada tecla o clic que haces suena por el micrófono (ASMR, videos…).
//!
//! Los sonidos se fabrican aquí: un golpe es un chasquido corto que hace vibrar varias resonancias.
//! Hay ocho versiones de cada uno para que teclear no suene repetido. De lo que escribes solo se usa
//! la posición de la tecla para elegir el lado; no se guarda ni sale del programa.
use crate::motor::{leer_audio, Engine, RATE};
use crate::rutas;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
use std::sync::{Arc, Mutex};

pub const PROPIO: u8 = 9;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Clics {
    pub teclado: bool,
    pub mouse: bool,
    pub tipo_teclado: u8, // 0 mecánico, 1 suave, 2 máquina de escribir, 9 propio
    pub tipo_mouse: u8,   // 0 clásico, 1 suave, 9 propio
    pub vol_teclado: f32,
    pub vol_mouse: f32,
    pub lados: bool,
    pub soltar: bool,
    pub oir: bool,
}

impl Default for Clics {
    fn default() -> Self {
        Clics { teclado: false, mouse: false, tipo_teclado: 0, tipo_mouse: 0, vol_teclado: 0.7, vol_mouse: 0.7, lados: true, soltar: true, oir: true }
    }
}

/// Lo que llega de Windows.
#[derive(Clone, Copy, Debug)]
pub enum Golpe {
    Tecla { vk: u16, baja: bool },
    Mouse { boton: u8, baja: bool }, // 0 izquierdo, 1 derecho, 2 rueda
}

type Muestra = Arc<Vec<[i16; 2]>>;
const VERSIONES: usize = 8;

#[derive(Default)]
struct Juego {
    baja: Vec<Muestra>,
    sube: Vec<Muestra>,
    grande: Vec<Muestra>, // espacio, Enter…
}

struct Estado {
    conf: Clics,
    teclado: Juego,
    mouse: Juego,
    apretadas: HashSet<u16>,
}

pub struct Clicador {
    e: Mutex<Estado>,
    azar: AtomicU32,
}

impl Clicador {
    pub fn new(conf: &Clics) -> Self {
        let e = Estado { conf: conf.clone(), teclado: teclado(conf.tipo_teclado), mouse: mouse(conf.tipo_mouse), apretadas: HashSet::new() };
        Clicador { e: Mutex::new(e), azar: AtomicU32::new(0x1234_5678) }
    }

    pub fn aplicar(&self, conf: &Clics, releer: bool) {
        let mut e = self.e.lock().unwrap();
        if releer || conf.tipo_teclado != e.conf.tipo_teclado {
            e.teclado = teclado(conf.tipo_teclado);
        }
        if releer || conf.tipo_mouse != e.conf.tipo_mouse {
            e.mouse = mouse(conf.tipo_mouse);
        }
        if !conf.teclado {
            e.apretadas.clear();
        }
        e.conf = conf.clone();
    }

    pub fn golpe(&self, motor: &Engine, g: Golpe) {
        self.sonar(motor, g, false);
    }

    /// `prueba`: suena aunque esté apagado, y solo lo oye el usuario.
    pub fn sonar(&self, motor: &Engine, g: Golpe, prueba: bool) {
        let mut e = self.e.lock().unwrap();
        let (baja, lado, vol) = match g {
            Golpe::Tecla { vk, baja } => {
                // con la tecla sostenida Windows la repite: solo cuenta la primera
                let nueva = if baja { e.apretadas.insert(vk) } else { e.apretadas.remove(&vk) };
                if !nueva || !(e.conf.teclado || prueba) {
                    return;
                }
                (baja, lado(vk), e.conf.vol_teclado)
            }
            Golpe::Mouse { boton, baja } => {
                if !(e.conf.mouse || prueba) {
                    return;
                }
                (baja, [0.25, 0.4, 0.32][boton.min(2) as usize], e.conf.vol_mouse)
            }
        };
        if !baja && !e.conf.soltar {
            return;
        }
        let (juego, grande) = match g {
            Golpe::Tecla { vk, .. } => (&e.teclado, matches!(vk, 0x20 | 0x0D | 0x08 | 0x10 | 0x14 | 0x09)),
            Golpe::Mouse { .. } => (&e.mouse, false),
        };
        let lista = if !baja { &juego.sube } else if grande && !juego.grande.is_empty() { &juego.grande } else { &juego.baja };
        if lista.is_empty() {
            return;
        }
        let n = self.azar.fetch_add(0x9E37_79B9, Relaxed);
        let n = (n ^ n >> 15).wrapping_mul(0x2C1B_3C6D);
        let muestra = lista[(n >> 8) as usize % lista.len()].clone();
        let vol = vol * (0.8 + 0.4 * (n >> 24) as f32 / 255.0); // nadie teclea siempre igual de fuerte
        let l = if e.conf.lados { lado } else { 0.0 };
        let pan = [vol * (1.0 - l.max(0.0) * 0.75), vol * (1.0 + l.min(0.0) * 0.75)];
        drop(e);
        motor.clic(muestra, pan, prueba);
    }
}

/// De -1 (izquierda) a 1 (derecha) según dónde está la tecla.
fn lado(vk: u16) -> f32 {
    for (fila, corrido) in [("1234567890", 0.0), ("QWERTYUIOP", 0.4), ("ASDFGHJKL", 0.7), ("ZXCVBNM", 1.2)] {
        if let Some(i) = fila.bytes().position(|c| c as u16 == vk) {
            return ((i as f32 + corrido) / 10.0 * 1.6 - 0.8).clamp(-0.8, 0.8);
        }
    }
    match vk {
        0x1B | 0x09 | 0x14 | 0xA0 | 0xA2 => -0.85, // Esc, Tab, mayúsculas y control izquierdos
        0x08 | 0x0D | 0xA1 | 0xA3 | 0x21..=0x28 | 0x2D | 0x2E => 0.8,
        0x60..=0x6F => 1.0,
        0x70..=0x7B => (vk - 0x70) as f32 / 11.0 * 1.6 - 0.8,
        _ => 0.0,
    }
}

// --- los sonidos ---------------------------------------------------------------------------

/// Un golpe: resonancias (Hz, fuerza, ms que dura) movidas por un chasquido de ruido.
struct Toque<'a> {
    ms: f32, // cuándo ocurre
    fuerza: f32,
    chasquido: f32, // ms del ruido
    modos: &'a [(f32, f32, f32)],
}

fn fabricar(toques: &[Toque], semilla: u32, pico: f32) -> Muestra {
    let r = RATE as f32;
    let mut s = semilla.wrapping_mul(0x9E37_79B9) | 1;
    let mut azar = move || {
        s ^= s << 13;
        s ^= s >> 17;
        s ^= s << 5;
        s as f32 / u32::MAX as f32 * 2.0 - 1.0
    };
    let largo = toques.iter().flat_map(|t| t.modos.iter().map(move |m| t.ms + m.2 * 6.0)).fold(20.0, f32::max);
    let mut y = vec![0f32; (largo * r / 1000.0) as usize];
    for t in toques {
        let desde = ((t.ms * (1.0 + 0.12 * azar())) * r / 1000.0) as usize;
        let (mut antes, mut suave) = (0.0, 0.0);
        for (i, v) in y[desde..].iter_mut().enumerate().take((t.chasquido * 8.0 * r / 1000.0) as usize) {
            let ruido = azar() * (-(i as f32) / (t.chasquido * r / 1000.0)).exp();
            suave += 0.5 * (ruido - suave);
            *v += t.fuerza * 0.55 * (suave - antes); // sin graves: solo el roce
            antes = suave;
        }
        for &(hz, fuerza, ms) in t.modos {
            let (hz, fuerza, fase) = (hz * (1.0 + 0.05 * azar()), t.fuerza * fuerza * (1.0 + 0.2 * azar()), azar() * 0.6);
            for (i, v) in y[desde..].iter_mut().enumerate() {
                let x = i as f32 / r;
                *v += fuerza * (std::f32::consts::TAU * hz * x + fase).sin() * (-x * 1000.0 / ms).exp() * (x * 6000.0).min(1.0);
            }
        }
    }
    let max = y.iter().fold(1e-6f32, |m, v| m.max(v.abs()));
    let (n, cola) = (y.len(), (0.004 * r) as usize);
    Arc::new(y.iter().enumerate().map(|(i, v)| [(v / max * pico * 32767.0 * ((n - i) as f32 / cola as f32).min(1.0)) as i16; 2]).collect())
}

fn versiones(toques: &[Toque], base: u32, pico: f32) -> Vec<Muestra> {
    (0..VERSIONES as u32).map(|i| fabricar(toques, base + i, pico)).collect()
}

fn teclado(tipo: u8) -> Juego {
    let t = |ms, fuerza, chasquido, modos| Toque { ms, fuerza, chasquido, modos };
    match tipo {
        0 => Juego {
            baja: versiones(&[t(0.0, 0.8, 0.5, &[(3900.0, 0.5, 2.2), (5600.0, 0.3, 1.4)]), t(11.0, 1.0, 1.0, &[(430.0, 0.5, 9.0), (1250.0, 0.35, 5.0), (3100.0, 0.25, 2.0)])], 100, 0.6),
            sube: versiones(&[t(0.0, 1.0, 0.5, &[(4300.0, 0.4, 1.8), (900.0, 0.3, 4.0)])], 200, 0.26),
            grande: versiones(&[t(0.0, 0.7, 0.5, &[(3500.0, 0.5, 2.2)]), t(13.0, 1.0, 1.4, &[(240.0, 0.7, 14.0), (720.0, 0.4, 8.0), (2400.0, 0.2, 3.0)])], 300, 0.7),
        },
        1 => Juego {
            baja: versiones(&[t(0.0, 1.0, 1.2, &[(210.0, 0.9, 13.0), (520.0, 0.5, 8.0), (1150.0, 0.15, 3.5)])], 400, 0.55),
            sube: versiones(&[t(0.0, 1.0, 0.8, &[(620.0, 0.5, 5.0), (1500.0, 0.12, 2.5)])], 500, 0.2),
            grande: versiones(&[t(0.0, 1.0, 1.4, &[(140.0, 1.0, 20.0), (360.0, 0.5, 11.0), (900.0, 0.12, 4.0)])], 600, 0.65),
        },
        2 => Juego {
            baja: versiones(&[t(0.0, 0.35, 0.8, &[(800.0, 0.5, 5.0)]), t(17.0, 1.0, 1.6, &[(170.0, 0.6, 16.0), (1900.0, 0.4, 9.0), (3300.0, 0.3, 14.0), (5200.0, 0.2, 11.0)])], 700, 0.7),
            sube: versiones(&[t(0.0, 1.0, 0.9, &[(1100.0, 0.4, 6.0), (2700.0, 0.2, 8.0)])], 800, 0.25),
            grande: versiones(&[t(0.0, 0.5, 1.0, &[(600.0, 0.5, 7.0)]), t(20.0, 1.0, 2.2, &[(120.0, 1.0, 26.0), (1500.0, 0.3, 14.0), (2900.0, 0.2, 18.0)])], 900, 0.75),
        },
        _ => propio("teclado"),
    }
}

fn mouse(tipo: u8) -> Juego {
    let t = |ms, fuerza, chasquido, modos| Toque { ms, fuerza, chasquido, modos };
    match tipo {
        0 => Juego {
            baja: versiones(&[t(0.0, 1.0, 0.4, &[(2900.0, 0.6, 2.4), (4700.0, 0.35, 1.5), (780.0, 0.3, 4.0)])], 1000, 0.55),
            sube: versiones(&[t(0.0, 1.0, 0.3, &[(3700.0, 0.6, 1.8), (5500.0, 0.3, 1.2), (1000.0, 0.2, 3.0)])], 1100, 0.32),
            grande: vec![],
        },
        1 => Juego {
            baja: versiones(&[t(0.0, 1.0, 0.7, &[(640.0, 0.7, 6.0), (1500.0, 0.4, 3.0)])], 1200, 0.45),
            sube: versiones(&[t(0.0, 1.0, 0.5, &[(950.0, 0.6, 4.0), (1900.0, 0.3, 2.2)])], 1300, 0.2),
            grande: vec![],
        },
        _ => propio("mouse"),
    }
}

// --- sonidos del usuario -------------------------------------------------------------------

fn archivo_propio(cual: &str) -> Option<PathBuf> {
    std::fs::read_dir(rutas::datos().join("clics")).ok()?.flatten().map(|e| e.path()).find(|p| p.file_stem().is_some_and(|s| s == cual))
}

pub fn tiene_propio(cual: &str) -> bool {
    archivo_propio(cual).is_some()
}

/// Guarda el sonido elegido como "teclado" o "mouse". Con dos segundos sobra para un clic.
pub fn poner_propio(cual: &str, p: &Path) -> Result<(), String> {
    let x = leer_audio(p)?;
    if x.len() > 2 * RATE as usize {
        return Err("Para teclas y clics usa un sonido de menos de 2 segundos".into());
    }
    let viejo = archivo_propio(cual);
    let dir = rutas::datos().join("clics");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let bytes = std::fs::read(p).map_err(|e| e.to_string())?;
    if let Some(v) = viejo {
        let _ = std::fs::remove_file(v);
    }
    let ext = p.extension().unwrap_or_default().to_string_lossy().to_lowercase();
    std::fs::write(dir.join(format!("{cual}.{ext}")), bytes).map_err(|e| e.to_string())
}

fn propio(cual: &str) -> Juego {
    let Some(x) = archivo_propio(cual).and_then(|p| leer_audio(&p).ok()) else { return Juego::default() };
    // el mismo sonido un poco más agudo o más grave, para que no canse
    let version = |paso: f32| -> Muestra {
        let n = ((x.len() - 1) as f32 / paso) as usize;
        Arc::new((0..n).map(|i| {
            let at = i as f32 * paso;
            let (k, f) = (at as usize, at.fract());
            std::array::from_fn(|c| (x[k][c] as f32 * (1.0 - f) + x[(k + 1).min(x.len() - 1)][c] as f32 * f) as i16)
        }).collect())
    };
    Juego { baja: [0.94, 0.97, 1.0, 1.03, 1.06].map(version).into(), sube: vec![], grande: [0.82, 0.85].map(version).into() }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn golpes_cortos_y_distintos() {
        for j in [teclado(0), teclado(1), teclado(2), mouse(0), mouse(1)] {
            for l in [&j.baja, &j.sube] {
                assert_eq!(l.len(), VERSIONES);
                assert!(l[0] != l[1] && l[0].len() < RATE as usize / 5);
                assert!(l.iter().all(|m| m.iter().any(|v| v[0].abs() > 5000) && m.last().unwrap()[0].abs() < 200));
            }
        }
        assert!(lado(b'Q' as u16) < -0.5 && lado(b'P' as u16) > 0.5 && lado(0x20) == 0.0);
    }
}
