//! Supresión de ruido, todo en el PC.
//!
//! *Suave*: RNNoise, liviana, corre dentro del propio mezclador.
//! *Fuerte*: DeepFilterNet3. Limpia mucho más; corre en su hilo y el mezclador nunca la espera.
//! *Solo mi voz*: un detector de voz que cierra el micrófono cuando no estás hablando.
//! El paso de muestras entre hilos sigue el esquema de PalMix (GPL-3.0).
use df::tract::{DfParams, DfTract, RuntimeParams};
use ndarray::{ArrayView2, ArrayViewMut2};
use nnnoiseless::DenoiseState;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
use std::sync::{Arc, Condvar, Mutex};

const HOP: usize = 480;
static MODELO: &[u8] = include_bytes!("../modelos/DeepFilterNet3_onnx.tar.gz");

pub struct Suave {
    state: Box<DenoiseState<'static>>,
    input: Vec<f32>,
    antes: [f32; HOP],
    ready: VecDeque<f32>,
    active: bool,
}

impl Default for Suave {
    fn default() -> Self {
        Suave { state: DenoiseState::new(), input: Vec::with_capacity(HOP), antes: [0.0; HOP], ready: VecDeque::with_capacity(16384), active: false }
    }
}

impl Suave {
    /// `resto`: cuánto del sonido original se deja (0 = limpieza total).
    pub fn process(&mut self, x: &mut [f32], on: bool, resto: f32) {
        if !on {
            self.active = false;
            return;
        }
        if !self.active {
            self.active = true;
            self.state = DenoiseState::new();
            self.input.clear();
            self.antes = [0.0; HOP];
            self.ready.clear();
            self.ready.extend([0.0; HOP - 1]);
        }
        for v in x {
            self.input.push(v.clamp(-1.0, 1.0) * 32767.0);
            if self.input.len() == HOP {
                let mut out = [0f32; HOP];
                self.state.process_frame(&mut out, &self.input);
                // RNNoise responde un bloque tarde: el original que se mezcla también
                self.ready.extend(out.iter().zip(&self.antes).map(|(o, a)| (o * (1.0 - resto) + a * resto) / 32767.0));
                self.antes.copy_from_slice(&self.input);
                self.input.clear();
            }
            *v = self.ready.pop_front().unwrap_or(0.0);
        }
    }
}

#[derive(Default)]
struct Queue {
    waiting: VecDeque<f32>,
    ready: VecDeque<f32>,
    cushion: usize,
    flush: u32,
    active: bool,
}

pub struct Fuerte {
    queue: Mutex<Queue>,
    wake: Condvar,
    limite: AtomicU32, // dB como máximo que baja el ruido, bits de f32
    pub late: AtomicU32,
}

impl Fuerte {
    pub fn load() -> Result<Arc<Self>, String> {
        let me = Arc::new(Fuerte { queue: Mutex::default(), wake: Condvar::new(), limite: AtomicU32::new(100f32.to_bits()), late: AtomicU32::new(0) });
        let worker = me.clone();
        let (told, answer) = std::sync::mpsc::channel();
        std::thread::Builder::new()
            .name("ruido".into())
            .stack_size(16 << 20)
            .spawn(move || {
                crate::prioridad_audio();
                let net = DfParams::from_bytes(MODELO).and_then(|p| DfTract::new(p, &RuntimeParams::default_with_ch(1).with_post_filter(0.02)));
                match net {
                    Ok(mut net) => {
                        // sin esto, un clic de teclado tras un silencio pasa entero (visto en MaskCue)
                        (net.min_db_thresh, net.max_db_erb_thresh, net.max_db_df_thresh) = (-10.0, 100.0, 100.0);
                        let _ = told.send(Ok(()));
                        worker.work(net);
                    }
                    Err(e) => drop(told.send(Err(e.to_string()))),
                }
            })
            .map_err(|e| e.to_string())?;
        answer.recv().map_err(|e| e.to_string())??;
        Ok(me)
    }

    pub fn limite(&self, db: f32) {
        self.limite.store(db.to_bits(), Relaxed);
    }

    fn work(&self, mut net: DfTract) {
        crate::sin_denormales();
        let (mut input, mut output, mut limite) = ([0f32; HOP], [0f32; HOP], -1f32);
        loop {
            let flushing;
            {
                let mut q = self.queue.lock().unwrap();
                while q.flush == 0 && q.waiting.len() < HOP {
                    q = self.wake.wait(q).unwrap();
                }
                flushing = q.flush > 0;
                if flushing {
                    q.flush -= 1;
                    input.fill(0.0);
                } else {
                    for (i, v) in input.iter_mut().zip(q.waiting.drain(..HOP)) {
                        *i = v;
                    }
                }
            }
            let pedido = f32::from_bits(self.limite.load(Relaxed));
            if pedido != limite {
                limite = pedido;
                net.set_atten_lim(limite);
            }
            let ok = match (ArrayView2::from_shape((1, HOP), &input), ArrayViewMut2::from_shape((1, HOP), &mut output)) {
                (Ok(i), Ok(o)) => net.process(i, o).is_ok(),
                _ => false,
            };
            if !flushing {
                self.queue.lock().unwrap().ready.extend(if ok { &output } else { &input });
            }
        }
    }

    pub fn process(&self, x: &mut [f32], on: bool) {
        let mut q = self.queue.lock().unwrap();
        if !on {
            q.active = false;
            return;
        }
        let n = x.len();
        if !q.active {
            q.active = true;
            q.waiting.clear();
            q.ready.clear();
            q.cushion = HOP + n;
            q.flush = 6;
            let silence = q.cushion;
            q.ready.extend(std::iter::repeat_n(0.0, silence));
        }
        q.waiting.extend(x.iter());
        if q.ready.len() > q.cushion + 4 * HOP {
            let extra = q.ready.len() - q.cushion;
            q.ready.drain(..extra);
        }
        if q.ready.len() < n {
            self.late.fetch_add(1, Relaxed);
        }
        for v in x {
            *v = q.ready.pop_front().unwrap_or(0.0);
        }
        drop(q);
        self.wake.notify_one();
    }
}

/// "Solo mi voz". Retrasa 20 ms para abrir antes de la primera sílaba.
pub struct SoloVoz {
    state: Box<DenoiseState<'static>>,
    input: Vec<f32>,
    delay: Vec<f32>,
    at: usize,
    hold: u32,
    abierto: bool,
    gain: f32,
    pub prob: f32,
}

const ESPERA: usize = 960;

impl Default for SoloVoz {
    fn default() -> Self {
        SoloVoz { state: DenoiseState::new(), input: Vec::with_capacity(HOP), delay: vec![0.0; ESPERA], at: 0, hold: 0, abierto: false, gain: 0.0, prob: 0.0 }
    }
}

impl SoloVoz {
    /// Siempre escucha (el estudio usa la probabilidad de voz); solo cierra si `on`.
    pub fn process(&mut self, x: &mut [f32], on: bool) {
        for v in x {
            self.input.push(v.clamp(-1.0, 1.0) * 32767.0);
            if self.input.len() == HOP {
                let mut out = [0f32; HOP];
                self.prob = self.state.process_frame(&mut out, &self.input);
                let power = self.input.iter().map(|s| s * s).sum::<f32>() / HOP as f32;
                self.input.clear();
                // abre con seguridad, y ya abierto aguanta los finales de palabra
                let voz = power > 900.0 && self.prob > if self.abierto { 0.35 } else { 0.7 };
                if voz {
                    (self.abierto, self.hold) = (true, 28);
                } else if self.hold > 0 {
                    self.hold -= 1;
                } else {
                    self.abierto = false;
                }
            }
            if on {
                let out = std::mem::replace(&mut self.delay[self.at], *v);
                self.at = (self.at + 1) % ESPERA;
                let (target, speed) = if self.abierto { (1.0, 0.004) } else { (0.0, 0.0004) };
                self.gain += (target - self.gain) * speed;
                *v = out * self.gain;
            }
        }
    }
}
