//! Voces propias: guardarlas, compartirlas (.fpsvoz) y sacarlas de la grabación de una persona.
//!
//! Sacar una voz compara dos perfiles, el tuyo y el de la grabación: altura media, tamaño de
//! garganta (dónde caen las resonancias) y timbre por bandas. Es procesado de sonido, no una red
//! que clona: se acerca a la voz sin cambiar tu forma de hablar, y pesa casi nada.
use crate::efectos::{en_bandas, Receta, VoiceFx, BANDAS};
use crate::rutas;
use realfft::RealFftPlanner;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Perfil {
    pub tono: f32, // Hz
    pub timbre: [f32; 20],
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Voz {
    #[serde(default)]
    pub archivo: String,
    pub nombre: String,
    pub receta: Receta,
}

#[derive(Serialize, Deserialize)]
struct Archivo {
    fpsvoice: u32,
    nombre: String,
    receta: Receta,
}

const EXT: &str = "fpsvoz";

pub fn cargar() -> Vec<Voz> {
    let mut v: Vec<Voz> = std::fs::read_dir(rutas::voces()).into_iter().flatten().flatten().filter_map(|e| leer(&e.path()).ok()).collect();
    v.sort_by_key(|v| v.nombre.to_lowercase());
    v
}

fn leer(p: &Path) -> Result<Voz, String> {
    if p.extension().is_none_or(|e| !e.eq_ignore_ascii_case(EXT)) || p.metadata().map_or(true, |m| m.len() > 100_000) {
        return Err("no es una voz de FPS Voice".into());
    }
    let a: Archivo = serde_json::from_slice(&std::fs::read(p).map_err(|e| e.to_string())?).map_err(|_| "el archivo está dañado o no es una voz de FPS Voice")?;
    let nombre: String = a.nombre.trim().chars().take(40).collect();
    let nombre = if nombre.is_empty() { "Voz".into() } else { nombre };
    Ok(Voz { archivo: p.file_name().unwrap_or_default().to_string_lossy().into(), nombre, receta: a.receta.segura() })
}

pub fn guardar(v: &mut Voz) -> Result<(), String> {
    let ruta = if v.archivo.is_empty() {
        let base = rutas::limpio(&v.nombre);
        rutas::libre(&rutas::voces(), if base.is_empty() { "Voz" } else { &base }, EXT)
    } else {
        rutas::voces().join(&v.archivo)
    };
    exportar(v, &ruta)?;
    v.archivo = ruta.file_name().unwrap_or_default().to_string_lossy().into();
    Ok(())
}

pub fn exportar(v: &Voz, a: &Path) -> Result<(), String> {
    let datos = Archivo { fpsvoice: 1, nombre: v.nombre.clone(), receta: v.receta };
    rutas::guardar(a, &serde_json::to_vec_pretty(&datos).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

pub fn importar(p: &PathBuf) -> Result<Voz, String> {
    let mut v = leer(p)?;
    v.archivo.clear();
    guardar(&mut v)?;
    Ok(v)
}

pub fn borrar(archivo: &str) {
    if !archivo.is_empty() && !archivo.contains(['/', '\\']) {
        let _ = std::fs::remove_file(rutas::voces().join(archivo));
    }
}

const N: usize = 2048;
const RATE: f32 = 48000.0;

/// Mide una voz (mono, 48 kHz). Falla si casi no hay habla.
pub fn medir(x: &[f32]) -> Result<Perfil, String> {
    let hop = N / 2;
    let energia = |f: &[f32]| f.iter().map(|v| v * v).sum::<f32>() / f.len() as f32;
    let cuadros: Vec<&[f32]> = x.windows(N).step_by(hop).collect();
    let mut e: Vec<f32> = cuadros.iter().map(|f| energia(f)).collect();
    e.sort_by(f32::total_cmp);
    let alto = e.get(e.len() * 9 / 10).copied().unwrap_or(0.0);
    if alto < 1e-6 {
        return Err("No se escucha ninguna voz en la grabación".into());
    }
    let fft = RealFftPlanner::<f32>::new().plan_fft_forward(N);
    let mut espectro = fft.make_output_vec();
    let mut tonos = Vec::new();
    let (mut suma, mut usados) = ([0f64; 20], 0);
    for f in cuadros {
        if energia(f) < alto * 0.02 {
            continue;
        }
        let Some(hz) = altura(f) else { continue };
        tonos.push(hz);
        let mut t: Vec<f32> = f.iter().enumerate().map(|(i, v)| v * (0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos())).collect();
        let _ = fft.process(&mut t, &mut espectro);
        for (b, s) in suma.iter_mut().enumerate() {
            let lado = |i: usize| (BANDAS[i] * BANDAS[i + 1]).sqrt();
            let desde = if b == 0 { 80.0 } else { lado(b - 1) };
            let hasta = if b == 19 { 13500.0 } else { lado(b) };
            let (a, z) = ((desde * N as f32 / RATE) as usize, (hasta * N as f32 / RATE) as usize + 1);
            let p = espectro[a..z].iter().map(|c| c.norm_sqr()).sum::<f32>() / (z - a) as f32;
            *s += 0.5 * (p as f64 + 1e-9).ln();
        }
        usados += 1;
    }
    if usados < 40 {
        return Err("Hay muy poca voz: hacen falta al menos unos 3 segundos hablando".into());
    }
    tonos.sort_by(f32::total_cmp);
    let mut timbre = suma.map(|s| (s / usados as f64) as f32);
    let media = timbre.iter().sum::<f32>() / 20.0;
    timbre.iter_mut().for_each(|t| *t -= media);
    Ok(Perfil { tono: tonos[tonos.len() / 2], timbre })
}

/// Altura de un cuadro con voz, por autocorrelación a 12 kHz.
fn altura(f: &[f32]) -> Option<f32> {
    let d: Vec<f32> = f.chunks_exact(4).map(|c| c.iter().sum::<f32>() * 0.25).collect();
    let (min, max) = (24, 200); // 500 a 60 Hz
    let n = d.len() - max;
    let e0: f32 = d[..n].iter().map(|v| v * v).sum();
    let r: Vec<f32> = (min..=max)
        .map(|k| {
            let (mut s, mut e) = (0.0, 0.0);
            for i in 0..n {
                s += d[i] * d[i + k];
                e += d[i + k] * d[i + k];
            }
            s / (e0 * e + 1e-12).sqrt()
        })
        .collect();
    let top = r.iter().copied().fold(0.0, f32::max);
    if top < 0.6 {
        return None;
    }
    // el primer pico casi tan alto como el mayor: evita leer una octava más abajo
    let i = (1..r.len() - 1).find(|&i| r[i] > 0.88 * top && r[i] >= r[i - 1] && r[i] >= r[i + 1])?;
    let (a, b, c) = (r[i - 1], r[i], r[i + 1]);
    let ajuste = 0.5 * (a - c) / (a - 2.0 * b + c - 1e-9);
    Some(RATE / 4.0 / ((min + i) as f32 + ajuste.clamp(-0.5, 0.5)))
}

/// Lo que hay que hacerle a `mia` para acercarla a `otra`.
pub fn acercar(mia: &Perfil, otra: &Perfil) -> Receta {
    let tono = (12.0 * (otra.tono / mia.tono).log2()).clamp(-14.0, 14.0);
    let diferencia = |q: f32| -> [f32; 20] {
        let r = 2f32.powf(q / 12.0);
        let mut d: [f32; 20] = std::array::from_fn(|i| otra.timbre[i] - en_bandas(&mia.timbre, BANDAS[i] / r));
        let m = d.iter().sum::<f32>() / 20.0;
        d.iter_mut().for_each(|v| *v -= m);
        d
    };
    // voces más agudas suelen venir de gargantas más chicas: se parte de ahí
    let previsto = (tono * 0.28).clamp(-4.0, 4.0);
    let (mut garganta, mut mejor) = (previsto, f32::MAX);
    for k in -24..=24 {
        let q = k as f32 * 0.25;
        let costo = diferencia(q)[2..17].iter().map(|v| v * v).sum::<f32>() / 15.0 + 0.012 * (q - previsto).powi(2);
        if costo < mejor {
            (garganta, mejor) = (q, costo);
        }
    }
    let d = diferencia(garganta);
    let timbre = std::array::from_fn(|i| {
        let (a, c) = (d[i.saturating_sub(1)], d[(i + 1).min(19)]);
        (0.25 * a + 0.5 * d[i] + 0.25 * c).clamp(-1.2, 1.0)
    });
    Receta { tono, garganta, timbre, ..Default::default() }.segura()
}

/// Saca la receta y la afina: la aplica a tu grabación, mide lo que sale y corrige lo que falta.
pub fn imitar(yo: &[f32], persona: &[f32]) -> Result<Receta, String> {
    let (mia, otra) = (medir(yo)?, medir(persona)?);
    let mut r = acercar(&mia, &otra);
    let (mut mejor, mut menor) = (r, f32::MAX);
    for _ in 0..4 {
        let mut x = yo.to_vec();
        let mut fx = VoiceFx::new(RATE as u32);
        x.chunks_mut(480).for_each(|c| fx.propia(c, Some(r)));
        let Ok(sale) = medir(&x) else { break };
        let tono = 12.0 * (otra.tono / sale.tono).log2();
        let falta: [f32; 20] = std::array::from_fn(|i| otra.timbre[i] - sale.timbre[i]);
        let error = tono.powi(2) * 0.15 + falta.iter().map(|v| v * v).sum::<f32>() / 20.0;
        if error < menor {
            (mejor, menor) = (r, error);
        }
        // un salto de casi una octava es un error de lectura, no algo que corregir
        if tono.abs() < 6.0 {
            r.tono += 0.8 * tono;
        }
        for (i, t) in r.timbre.iter_mut().enumerate() {
            *t += 0.5 * (0.25 * falta[i.saturating_sub(1)] + 0.5 * falta[i] + 0.25 * falta[(i + 1).min(19)]);
        }
        r = r.segura();
    }
    Ok(mejor)
}

fn mi_voz() -> PathBuf {
    rutas::datos().join("mi_voz.pcm")
}

pub fn guardar_mi_voz(x: &[f32]) -> Result<(), String> {
    medir(x)?;
    let b: Vec<u8> = x.iter().flat_map(|v| ((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()).collect();
    rutas::guardar(&mi_voz(), &b).map_err(|e| e.to_string())
}

pub fn leer_mi_voz() -> Option<Vec<f32>> {
    let b = std::fs::read(mi_voz()).ok()?;
    Some(b.chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0).collect())
}

pub fn tengo_mi_voz() -> bool {
    mi_voz().exists()
}
