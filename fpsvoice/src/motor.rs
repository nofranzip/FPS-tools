//! Mezclador y sonidos.
//!
//! ```text
//! mic -> cortes -> ruido -> solo mi voz -> estudio -> voz -> efectos --+--> micrófono virtual
//! sonidos -------------------------------------------------------------+
//!   +--> audífonos (sonidos, y tu propia voz si lo pides)
//! ```
//!
//! El reparto entre hilos (parámetros copiados, nada que espere en el hilo de audio) sigue a PalMix.
use crate::ajustes::{Ajustes, FUERTE, SUAVE};
use crate::audio::Backend;
use crate::decodificar::{decode, DecodeError};
use crate::efectos::{mask_of, Mask, Receta, VoiceFx};
use crate::estudio::{AppSettings, StudioDsp};
use crate::ruido::{Fuerte, SoloVoz, Suave};
use crate::rutas;
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering::Relaxed};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::Instant;

pub const RATE: u32 = 48000;
pub const TIPOS: [&str; 8] = ["mp3", "wav", "ogg", "flac", "m4a", "aac", "oga", "mp4"];
const CACHE: usize = 60_000_000; // bytes de audio ya decodificado

#[derive(Clone, Copy)]
pub struct Params {
    vol_mic: f32,
    vol_sonidos: f32,
    silencio: bool,
    ruido: u8,
    resto: f32,
    solo_voz: bool,
    estudio: Option<AppSettings>,
    fx: Mask,
    receta: Option<Receta>,
    intensidad: f32,
    oirme: bool,
    oir_sonidos: bool,
    oir_clics: bool,
}

impl Params {
    pub fn de(a: &Ajustes, receta: Option<Receta>) -> Self {
        let mut fx: Vec<&str> = a.efectos.iter().map(String::as_str).collect();
        if let Some(v) = a.voz.strip_prefix("f:") {
            fx.push(v);
        }
        Params {
            vol_mic: a.vol_mic, vol_sonidos: a.vol_sonidos, silencio: a.silencio, ruido: a.ruido,
            resto: if a.ruido_fuerza >= 0.99 { 0.0 } else { 10f32.powf(-limite(a.ruido_fuerza) / 20.0) },
            solo_voz: a.solo_voz, estudio: a.estudio.on.then(|| a.cadena()), fx: mask_of(&fx), receta, intensidad: a.intensidad,
            oirme: a.oirme, oir_sonidos: a.oir_sonidos, oir_clics: a.clics.oir,
        }
    }
}

/// Cuántos dB baja el ruido como máximo, según el control de 0 a 1.
fn limite(fuerza: f32) -> f32 {
    if fuerza >= 0.99 { 100.0 } else { 6.0 + 34.0 * fuerza }
}

/// Un sonido que está sonando.
pub struct Player {
    data: Arc<Vec<[i16; 2]>>,
    pos: AtomicUsize,
    done: AtomicBool,
    vol: [f32; 2], // izquierda y derecha
    canal: Canal,
}

#[derive(Clone, Copy, PartialEq)]
enum Canal {
    Sonido,
    SoloYo,
    Clic,
}

/// Unos segundos grabados del micrófono: como entra, ya limpio, y como sale.
pub struct Toma {
    pub crudo: Vec<f32>,
    pub limpio: Vec<f32>,
    pub salida: Vec<f32>,
    total: usize,
}

#[derive(Default)]
pub struct Shared {
    params: Mutex<Option<Params>>,
    fuerte: Mutex<Option<Arc<Fuerte>>>,
    niveles: [AtomicU32; 4], // entra, voz que sale, sonidos, total
    toma: Mutex<Option<Toma>>,
    andando: AtomicBool,
    error: Mutex<String>,
}

impl Shared {
    pub fn lost(&self, e: String) {
        *self.error.lock().unwrap() = e;
        self.andando.store(false, Relaxed);
    }
}

// --- hilo de audio ----------------------------------------------------------------------

pub struct Mixer {
    shared: Arc<Shared>,
    params: Params,
    llegan: Receiver<Arc<Player>>,
    players: Vec<Arc<Player>>,
    estudio: StudioDsp,
    suave: Suave,
    fuerte: Option<Arc<Fuerte>>,
    solo: SoloVoz,
    fx: VoiceFx,
    gains: [f32; 3],
    niveles: [f32; 4],
    voz: Vec<f32>,
    previa: [Vec<f32>; 4],
    listo: bool,
}

impl Mixer {
    fn new(shared: Arc<Shared>, llegan: Receiver<Arc<Player>>, params: Params) -> Self {
        Mixer {
            shared, params, llegan, players: Vec::with_capacity(64), estudio: StudioDsp::new(RATE), suave: Suave::default(), fuerte: None,
            solo: SoloVoz::default(), fx: VoiceFx::new(RATE), gains: [0.0; 3], niveles: [0.0; 4], voz: vec![0.0; 16384],
            previa: std::array::from_fn(|_| vec![0.0; 16384]), listo: false,
        }
    }

    /// `out`: micrófono virtual izquierda y derecha, audífonos izquierda y derecha.
    pub fn render(&mut self, mic: [&[f32]; 2], out: [&mut [f32]; 4]) {
        if !self.listo {
            crate::sin_denormales();
            self.listo = true;
        }
        let n = out[0].len();
        if let Ok(p) = self.shared.params.try_lock() {
            self.params = p.unwrap_or(self.params);
        }
        if let Ok(f) = self.shared.fuerte.try_lock() {
            self.fuerte.clone_from(&f);
        }
        while let Ok(p) = self.llegan.try_recv() {
            self.players.push(p);
        }
        let p = self.params;
        let mut buffer = std::mem::take(&mut self.voz);
        buffer.resize(buffer.len().max(n), 0.0);
        let voz = &mut buffer[..n];

        // hay interfaces que mandan el micrófono por un solo canal: promediar lo dejaría a la mitad
        let e = mic.map(|c| c.iter().map(|v| v * v).sum::<f32>());
        let (l, r) = if e[1] < e[0] * 0.01 { (1.0, 0.0) } else if e[0] < e[1] * 0.01 { (0.0, 1.0) } else { (0.5, 0.5) };
        let mut entra = 0f32;
        for i in 0..n {
            voz[i] = mic[0][i] * l + mic[1][i] * r;
            entra = entra.max(voz[i].abs());
        }
        let mut toma = self.shared.toma.try_lock().ok();
        let mut toma = toma.as_mut().and_then(|t| t.as_mut()).filter(|t| t.salida.len() < t.total);
        let cabe = toma.as_ref().map_or(0, |t| n.min(t.total - t.salida.len()));
        if let Some(t) = &mut toma {
            t.crudo.extend_from_slice(&voz[..cabe]);
        }

        let cadena = p.estudio;
        if let Some(s) = &cadena {
            self.estudio.process_pre(voz, s);
        }
        self.suave.process(voz, p.ruido == SUAVE, p.resto);
        if let Some(f) = &self.fuerte {
            f.process(voz, p.ruido == FUERTE);
        }
        if let Some(t) = &mut toma {
            t.limpio.extend_from_slice(&voz[..cabe]);
        }
        self.solo.process(voz, p.solo_voz);
        if let Some(s) = &cadena {
            self.estudio.process_post(voz, s, Some(self.solo.prob));
        }
        self.fx.propia(voz, p.receta);
        self.fx.process(voz, p.fx, p.intensidad);
        if let Some(t) = &mut toma {
            t.salida.extend_from_slice(&voz[..cabe]);
        }

        let target = [if p.silencio { 0.0 } else { p.vol_mic }, p.vol_sonidos, if p.oirme { p.vol_mic } else { 0.0 }];
        let from = std::mem::replace(&mut self.gains, target);
        let step: [f32; 3] = std::array::from_fn(|i| (target[i] - from[i]) / n.max(1) as f32);

        let [out_l, out_r, mon_l, mon_r] = out;
        for b in &mut self.previa {
            b.resize(b.len().max(n), 0.0);
            b[..n].fill(0.0);
        }
        mon_l.fill(0.0);
        mon_r.fill(0.0);
        let [pre_l, pre_r, clic_l, clic_r] = &mut self.previa;
        self.players.retain(|s| {
            if s.done.load(Relaxed) {
                return false;
            }
            let pos = s.pos.load(Relaxed).min(s.data.len());
            let fin = (pos + n).min(s.data.len());
            let g = s.vol.map(|v| v / 32767.0);
            let (a, b): (&mut [f32], &mut [f32]) = match s.canal {
                Canal::Sonido => (mon_l, mon_r),
                Canal::SoloYo => (pre_l, pre_r),
                Canal::Clic => (clic_l, clic_r),
            };
            for (i, f) in s.data[pos..fin].iter().enumerate() {
                a[i] += f[0] as f32 * g[0];
                b[i] += f[1] as f32 * g[1];
            }
            s.pos.store(fin, Relaxed);
            let sigue = fin < s.data.len();
            s.done.store(!sigue, Relaxed);
            sigue
        });

        let mut pico = [entra, 0.0, 0.0, 0.0f32];
        for i in 0..n {
            let g: [f32; 3] = std::array::from_fn(|k| from[k] + step[k] * i as f32);
            let (v, propia) = (voz[i] * g[0], voz[i] * g[2]);
            let (sl, sr) = (mon_l[i] * g[1], mon_r[i] * g[1]);
            (out_l[i], out_r[i]) = (tope(v + sl + clic_l[i]), tope(v + sr + clic_r[i]));
            let (mut hl, mut hr) = if p.oir_sonidos { (sl, sr) } else { (0.0, 0.0) };
            if p.oir_clics {
                hl += clic_l[i];
                hr += clic_r[i];
            }
            (mon_l[i], mon_r[i]) = (tope(hl + propia + pre_l[i]), tope(hr + propia + pre_r[i]));
            pico[1] = pico[1].max(v.abs());
            pico[2] = pico[2].max(sl.abs()).max(sr.abs());
            pico[3] = pico[3].max(out_l[i].abs()).max(out_r[i].abs());
        }
        let caida = 0.5f32.powf(n as f32 / 4800.0);
        for (i, p) in pico.into_iter().enumerate() {
            self.niveles[i] = p.max(self.niveles[i] * caida);
            self.shared.niveles[i].store(self.niveles[i].to_bits(), Relaxed);
        }
        self.voz = buffer;
    }
}

/// No toca nada hasta 0,8; de ahí comprime suave sin pasar de 1.
fn tope(x: f32) -> f32 {
    let a = x.abs();
    if a <= 0.8 { x } else { x.signum() * (0.8 + 0.2 * ((a - 0.8) / 0.2).tanh()) }
}

// --- mando --------------------------------------------------------------------------------

pub struct Engine {
    pub shared: Arc<Shared>,
    pub backend: Mutex<Backend>,
    pub cortes: Arc<AtomicU32>,
    con_cable: AtomicBool,
    cache: Mutex<VecDeque<(PathBuf, Arc<Vec<[i16; 2]>>)>>,
    sonando: Mutex<Vec<(String, Arc<Player>)>>,
    envia: Mutex<Option<Sender<Arc<Player>>>>,
    aviso: Mutex<String>,
    intento: Mutex<Option<Instant>>,
}

impl Engine {
    pub fn new() -> Arc<Self> {
        let shared = Arc::<Shared>::default();
        let cortes = Arc::new(AtomicU32::new(0));
        Arc::new(Engine {
            backend: Mutex::new(Backend::new(shared.clone(), cortes.clone())), shared, cortes, con_cable: AtomicBool::new(false),
            cache: Mutex::default(), sonando: Mutex::default(), envia: Mutex::default(), aviso: Mutex::default(), intento: Mutex::default(),
        })
    }

    pub fn andando(&self) -> bool {
        self.shared.andando.load(Relaxed)
    }
    pub fn con_cable(&self) -> bool {
        self.con_cable.load(Relaxed)
    }
    pub fn niveles(&self) -> [f32; 4] {
        std::array::from_fn(|i| if self.andando() { f32::from_bits(self.shared.niveles[i].load(Relaxed)) } else { 0.0 })
    }

    pub fn arrancar(&self, a: &Ajustes, receta: Option<Receta>) {
        let mut backend = self.backend.lock().unwrap();
        *self.intento.lock().unwrap() = Some(Instant::now());
        backend.close();
        self.parar_sonidos(None);
        self.aplicar(a, receta);
        let (tx, rx) = channel();
        let resultado = backend.run(Mixer::new(self.shared.clone(), rx, Params::de(a, receta)), a);
        match resultado {
            Ok(cable) => {
                *self.envia.lock().unwrap() = Some(tx);
                self.con_cable.store(cable, Relaxed);
                self.shared.error.lock().unwrap().clear();
                self.shared.andando.store(true, Relaxed);
            }
            Err(e) => self.shared.lost(e),
        }
    }

    pub fn cerrar(&self) {
        self.shared.andando.store(false, Relaxed);
        self.backend.lock().unwrap().close();
    }

    pub fn aplicar(&self, a: &Ajustes, receta: Option<Receta>) {
        if a.ruido == FUERTE {
            let falta = self.shared.fuerte.lock().unwrap().is_none();
            if falta {
                match Fuerte::load() {
                    Ok(f) => *self.shared.fuerte.lock().unwrap() = Some(f),
                    Err(e) => *self.aviso.lock().unwrap() = format!("No se pudo cargar el filtro fuerte: {e}"),
                }
            }
            if let Some(f) = &*self.shared.fuerte.lock().unwrap() {
                f.limite(limite(a.ruido_fuerza));
            }
        }
        *self.shared.params.lock().unwrap() = Some(Params::de(a, receta));
    }

    /// Cada segundo: dispositivos que se enchufan, cable recién instalado, audio que se cayó.
    pub fn tick(&self, a: &Ajustes, receta: Option<Receta>, ya: bool) {
        self.sonando.lock().unwrap().retain(|(_, p)| !p.done.load(Relaxed));
        if self.andando() {
            let escuchar = self.sonando.lock().unwrap().iter().any(|(_, p)| p.canal == Canal::SoloYo);
            let mut b = self.backend.lock().unwrap();
            b.sync(a, escuchar, ya);
            let aparecio = !self.con_cable() && b.cable();
            drop(b);
            if aparecio {
                self.arrancar(a, receta);
            }
        } else if self.intento.lock().unwrap().is_none_or(|t| t.elapsed().as_secs() >= 4) {
            self.arrancar(a, receta);
        }
    }

    pub fn error(&self) -> String {
        let e = self.shared.error.lock().unwrap().clone();
        if e.is_empty() { self.aviso.lock().unwrap().clone() } else { e }
    }

    pub fn avisar(&self, texto: impl Into<String>) {
        *self.aviso.lock().unwrap() = texto.into();
    }

    // --- sonidos ---

    fn abrir(&self, ruta: &Path) -> Result<Arc<Vec<[i16; 2]>>, String> {
        let mut cache = self.cache.lock().unwrap();
        if let Some(i) = cache.iter().position(|(p, _)| p == ruta) {
            let hit = cache.remove(i).unwrap();
            cache.push_back(hit);
            return Ok(cache.back().unwrap().1.clone());
        }
        drop(cache);
        let data = Arc::new(leer_audio(ruta)?);
        let peso = |d: &Arc<Vec<[i16; 2]>>| d.len() * 4;
        if peso(&data) <= CACHE {
            let mut cache = self.cache.lock().unwrap();
            cache.push_back((ruta.into(), data.clone()));
            while cache.iter().map(|(_, d)| peso(d)).sum::<usize>() > CACHE {
                cache.pop_front();
            }
        }
        Ok(data)
    }

    pub fn olvidar(&self, ruta: &Path) {
        self.cache.lock().unwrap().retain(|(p, _)| p != ruta);
    }

    /// Un sonido de la carpeta. `solo_yo`: suena en los audífonos y nadie más lo oye.
    pub fn tocar(&self, nombre: &str, vol: f32, solo_yo: bool) -> Result<(), String> {
        let data = self.abrir(&rutas::sonidos().join(nombre))?;
        self.parar_sonidos(Some(nombre));
        self.soltar(nombre, data, vol, solo_yo)
    }

    /// Audio suelto (una toma) solo por los audífonos.
    pub fn escuchar(&self, x: &[f32]) -> Result<(), String> {
        self.parar_sonidos(Some("(toma)"));
        let data = x.iter().map(|v| [(v.clamp(-1.0, 1.0) * 32767.0) as i16; 2]).collect();
        self.soltar("(toma)", Arc::new(data), 1.0, true)
    }

    fn soltar(&self, nombre: &str, data: Arc<Vec<[i16; 2]>>, vol: f32, solo_yo: bool) -> Result<(), String> {
        let p = Arc::new(Player { data, pos: AtomicUsize::new(0), done: AtomicBool::new(false), vol: [vol; 2], canal: if solo_yo { Canal::SoloYo } else { Canal::Sonido } });
        let ok = self.andando() && self.envia.lock().unwrap().as_ref().is_some_and(|s| s.send(p.clone()).is_ok());
        if !ok {
            return Err("El audio todavía no está andando".into());
        }
        self.sonando.lock().unwrap().push((nombre.into(), p));
        Ok(())
    }

    /// Una tecla o un clic simulado. Va directo: no aparece entre los sonidos que se pueden parar.
    pub fn clic(&self, data: Arc<Vec<[i16; 2]>>, vol: [f32; 2], solo_yo: bool) {
        if self.andando() {
            if let Some(s) = &*self.envia.lock().unwrap() {
                let canal = if solo_yo { Canal::SoloYo } else { Canal::Clic };
                let _ = s.send(Arc::new(Player { data, pos: AtomicUsize::new(0), done: AtomicBool::new(false), vol, canal }));
            }
        }
    }

    pub fn parar_sonidos(&self, nombre: Option<&str>) {
        self.sonando.lock().unwrap().retain(|(n, p)| {
            let fuera = nombre.is_none_or(|x| x == n);
            if fuera {
                p.done.store(true, Relaxed);
            }
            !fuera
        });
    }

    /// Lo que suena ahora y cuánto lleva, de 0 a 1.
    pub fn sonando(&self) -> Vec<(String, f32)> {
        let s = self.sonando.lock().unwrap();
        s.iter().filter(|(_, p)| !p.done.load(Relaxed)).map(|(n, p)| (n.clone(), p.pos.load(Relaxed) as f32 / p.data.len().max(1) as f32)).collect()
    }

    // --- tomas ---

    pub fn grabar(&self, segundos: usize) {
        let total = segundos * RATE as usize;
        let v = || Vec::with_capacity(total);
        *self.shared.toma.lock().unwrap() = Some(Toma { crudo: v(), limpio: v(), salida: v(), total });
    }

    /// Avance de 0 a 1; `None` si no se está grabando.
    pub fn avance(&self) -> Option<f32> {
        self.shared.toma.lock().unwrap().as_ref().map(|t| t.salida.len() as f32 / t.total as f32)
    }

    pub fn recoger(&self) -> Option<Toma> {
        self.shared.toma.lock().unwrap().take()
    }
}

pub fn es_audio(p: &Path) -> bool {
    p.extension().is_some_and(|e| TIPOS.iter().any(|t| e.eq_ignore_ascii_case(t)))
}

pub fn leer_audio(ruta: &Path) -> Result<Vec<[i16; 2]>, String> {
    let nombre = ruta.file_name().unwrap_or_default().to_string_lossy();
    let ext = ruta.extension().unwrap_or_default().to_string_lossy().to_lowercase();
    let bytes = std::fs::read(ruta).map_err(|e| format!("No puedo abrir {nombre}: {e}"))?;
    decode(bytes, &ext, RATE).map_err(|e| match e {
        DecodeError::TooLong => format!("{nombre} dura más de 10 minutos"),
        DecodeError::Unreadable(_) => format!("{nombre} no es un audio que pueda leer (sirven mp3, wav, ogg, flac y m4a)"),
    })
}

/// El mezclador sin dispositivos, para pruebas.
pub fn suelto(a: &Ajustes, receta: Option<Receta>) -> Mixer {
    let shared = Arc::<Shared>::default();
    if a.ruido == FUERTE {
        let f = Fuerte::load().unwrap();
        f.limite(limite(a.ruido_fuerza));
        *shared.fuerte.lock().unwrap() = Some(f);
    }
    Mixer::new(shared, channel().1, Params::de(a, receta))
}

/// Mezclador sin dispositivos junto con su mando, para probar lo que se le envía.
pub fn suelto_con_mando(a: &Ajustes) -> (Mixer, Arc<Engine>) {
    let e = Engine::new();
    let (tx, rx) = channel();
    *e.envia.lock().unwrap() = Some(tx);
    e.shared.andando.store(true, Relaxed);
    (Mixer::new(e.shared.clone(), rx, Params::de(a, None)), e)
}
