//! Audio en Windows: WASAPI y el micrófono virtual de VB-CABLE. Viene de PalMix (GPL-3.0).
//!
//! Windows no deja crear un micrófono sin un driver: el mezclador suena dentro de "CABLE Input" y
//! las demás apps lo escuchan en "CABLE Output". Sin el cable, el mezclador funciona igual pero
//! solo para ti, por los audífonos: así se puede probar todo antes de instalarlo.
//!
//! Cada flujo tiene su hilo. El ritmo lo pone el cable; los demás dispositivos tienen un reloj un
//! poco distinto y pasan por un `Ring` que sigue la deriva.
use super::Devices;
use crate::ajustes::Ajustes;
use crate::motor::{Mixer, Shared};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};
use std::sync::mpsc::sync_channel;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use wasapi::{AudioClient, Device, DeviceEnumerator, Direction, SampleType, StreamMode, WaveFormat};

const RATE: u32 = 48000;
const CABLE_IN: &str = "CABLE Input";

type Frame = [f32; 2];

// --- ponte tra due orologi ---------------------------------------------------------------

/// Buffer stereo che varia di poco la velocità di lettura, così non si svuota né accumula ritardo.
struct Ring(Mutex<RingState>);

struct RingState {
    buf: Vec<Frame>,
    target: f64,
    written: u64,
    read: f64,
    average: f64,
    ready: bool,
}

impl Ring {
    fn new(target_ms: u32) -> Arc<Self> {
        let target = (target_ms * RATE / 1000) as f64;
        Arc::new(Ring(Mutex::new(RingState {
            buf: vec![[0.0; 2]; (target as usize * 8).max(RATE as usize / 2)], target, written: 0, read: 0.0, average: target, ready: false,
        })))
    }

    fn write(&self, x: &[Frame]) {
        let mut s = self.0.lock().unwrap();
        let size = s.buf.len();
        for f in &x[x.len().saturating_sub(size)..] {
            let i = (s.written % size as u64) as usize;
            s.buf[i] = *f;
            s.written += 1;
        }
        if s.written as f64 - s.read > s.target * 4.0 {
            s.read = s.written as f64 - s.target; // troppo indietro: recupera
            s.average = s.target;
        }
    }

    /// Falso se l'audio si è interrotto adesso.
    fn read(&self, out: &mut [Frame]) -> bool {
        let mut s = self.0.lock().unwrap();
        let fill = s.written as f64 - s.read;
        if !s.ready {
            if fill < s.target {
                out.fill([0.0; 2]);
                return true;
            }
            (s.ready, s.average) = (true, fill);
        }
        s.average += 0.02 * (fill - s.average);
        let ratio = 1.0 + ((s.average - s.target) / s.target * 0.01).clamp(-0.005, 0.005);
        if fill < ratio * out.len() as f64 + 2.0 {
            s.ready = false;
            out.fill([0.0; 2]);
            return false;
        }
        let size = s.buf.len();
        for (k, o) in out.iter_mut().enumerate() {
            let pos = s.read + ratio * k as f64;
            let (i, frac) = (pos as usize, pos.fract() as f32);
            let (a, b) = (s.buf[i % size], s.buf[(i + 1) % size]);
            *o = [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
        }
        s.read += ratio * out.len() as f64;
        true
    }
}

// --- flussi ------------------------------------------------------------------------------

/// Un flusso audio nel suo thread. Si ferma quando viene eliminato.
struct Stream {
    stop: Arc<AtomicBool>,
    alive: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

type Failure = Box<dyn std::error::Error>;

impl Stream {
    /// `body` apre il dispositivo, chiama `ready` e poi lavora finché `stop` non diventa vero.
    fn start(body: impl FnOnce(&AtomicBool, &dyn Fn()) -> Result<(), Failure> + Send + 'static, ended: impl FnOnce() + Send + 'static) -> Result<Self, String> {
        let (stop, alive) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(true)));
        let (tell, opened) = sync_channel::<Result<(), String>>(2);
        let thread = {
            let (stop, alive) = (stop.clone(), alive.clone());
            std::thread::spawn(move || {
                let _ = wasapi::initialize_mta();
                crate::prioridad_audio();
                crate::sin_denormales();
                let result = body(&stop, &|| drop(tell.try_send(Ok(()))));
                alive.store(false, Relaxed);
                if let Err(e) = result {
                    eprintln!("audio: {e}");
                    let _ = tell.try_send(Err(e.to_string()));
                }
                if !stop.load(Relaxed) {
                    ended();
                }
            })
        };
        let stream = Stream { stop, alive, thread: Some(thread) };
        match opened.recv_timeout(Duration::from_secs(5)) {
            Ok(Ok(())) => Ok(stream),
            Ok(Err(e)) => Err(e),
            Err(_) => {
                let mut stream = stream;
                stream.thread = None; // Windows non risponde: non si aspetta anche la fine del thread
                Err("timeout".into())
            }
        }
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        self.stop.store(true, Relaxed);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

fn format() -> WaveFormat {
    WaveFormat::new(32, 32, SampleType::Float, RATE as usize, 2, None)
}

fn mode() -> StreamMode {
    StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 200_000 } // 20 ms
}

fn bytes(frames: &mut [Frame]) -> &mut [u8] {
    // f32 non ha valori non validi e u8 non ha allineamento
    unsafe { std::slice::from_raw_parts_mut(frames.as_mut_ptr().cast(), std::mem::size_of_val(frames)) }
}

/// Suona su un dispositivo ciò che `fill` prepara. `gap` conta le interruzioni.
fn play(name: String, gap: Option<Arc<AtomicU32>>, mut fill: impl FnMut(&mut [Frame]) + Send + 'static, ended: impl FnOnce() + Send + 'static) -> Result<Stream, String> {
    Stream::start(move |stop, ready| {
        let mut client = find(Direction::Render, &name).ok_or("missing")?.get_iaudioclient()?;
        client.initialize_client(&format(), Direction::Render, mode(), None)?;
        let (event, render, size) = (client.set_get_eventhandle()?, client.get_audiorenderclient()?, client.get_buffer_size()?);
        let mut buffer = vec![[0f32; 2]; size as usize];
        render.write_to_device(bytes(&mut buffer), None)?; // si parte con il buffer pieno di silenzio
        client.start_stream()?;
        ready();
        while !stop.load(Relaxed) {
            event.wait_for_event(2000)?;
            let free = client.get_available_space_in_frames()?;
            if free == 0 {
                continue;
            }
            if let (Some(gap), true) = (&gap, free >= size) {
                gap.fetch_add(1, Relaxed);
            }
            let block = &mut buffer[..free as usize];
            fill(block);
            render.write_to_device(bytes(block), None)?;
        }
        client.stop_stream()?;
        Ok(())
    }, ended)
}

fn pump(client: &AudioClient, ring: &Ring, stop: &AtomicBool, ready: &dyn Fn()) -> Result<(), Failure> {
    let (event, capture) = (client.set_get_eventhandle()?, client.get_audiocaptureclient()?);
    client.start_stream()?;
    ready();
    let mut buffer = vec![[0f32; 2]; 4800];
    while !stop.load(Relaxed) {
        event.wait_for_event(2000)?;
        while let Some(n) = capture.get_next_packet_size()?.filter(|n| *n > 0) {
            if buffer.len() < n as usize {
                buffer.resize(n as usize, [0.0; 2]);
            }
            let (n, _) = capture.read_from_device(bytes(&mut buffer))?;
            ring.write(&buffer[..n as usize]);
        }
    }
    client.stop_stream()?;
    Ok(())
}

fn record(name: String, ring: Arc<Ring>) -> Result<Stream, String> {
    Stream::start(move |stop, ready| {
        let mut client = find(Direction::Capture, &name).ok_or("missing")?.get_iaudioclient()?;
        client.initialize_client(&format(), Direction::Capture, mode(), None)?;
        pump(&client, &ring, stop, ready)
    }, || {})
}

// --- dispositivi e app -------------------------------------------------------------------

fn all(direction: Direction) -> Vec<(String, Device)> {
    let list = || -> Result<Vec<_>, wasapi::WasapiError> {
        let devices = DeviceEnumerator::new()?.get_device_collection(direction)?;
        Ok((&devices).into_iter().flatten().filter_map(|d| Some((d.get_friendlyname().ok()?, d))).collect())
    };
    list().unwrap_or_else(|e| {
        eprintln!("audio: {e}");
        Vec::new()
    })
}

fn cable_name(n: &str) -> bool {
    n.contains("VB-Audio") || n.starts_with("CABLE")
}

fn find(direction: Direction, name: &str) -> Option<Device> {
    let mut devices = all(direction);
    let at = devices.iter().position(|(n, _)| n == name).or_else(|| devices.iter().position(|(n, _)| n.starts_with(name)))?;
    Some(devices.swap_remove(at).1)
}

/// Predefinito di sistema, evitando il cavo virtuale (farebbe un anello).
fn default(direction: Direction) -> Option<String> {
    let name = DeviceEnumerator::new().and_then(|e| e.get_default_device(direction)).and_then(|d| d.get_friendlyname()).ok();
    name.filter(|n| !cable_name(n)).or_else(|| all(direction).into_iter().map(|d| d.0).find(|n| !cable_name(n)))
}

// --- backend -----------------------------------------------------------------------------

pub struct Backend {
    shared: Arc<Shared>,
    xruns: Arc<AtomicU32>,
    out: Option<Stream>,
    con_cable: bool,
    mic: Option<(Stream, String)>,
    monitor: Option<(Stream, String)>,
    rings: Arc<Rings>,
    checked: Option<Instant>,
}

/// Lo que lee el mezclador: cambia cuando cambian los dispositivos.
#[derive(Default)]
struct Rings {
    mic: Mutex<Option<Arc<Ring>>>,
    monitor: Mutex<Option<Arc<Ring>>>,
}

impl Backend {
    pub fn new(shared: Arc<Shared>, xruns: Arc<AtomicU32>) -> Self {
        Backend { shared, xruns, out: None, con_cable: false, mic: None, monitor: None, rings: Arc::default(), checked: None }
    }

    /// ¿Está instalado el micrófono virtual?
    pub fn cable(&mut self) -> bool {
        let _ = wasapi::initialize_mta();
        find(Direction::Render, CABLE_IN).is_some()
    }

    pub fn devices(&mut self) -> Devices {
        let _ = wasapi::initialize_mta();
        let lista = |d| all(d).into_iter().map(|d| d.0).filter(|n| !cable_name(n)).collect();
        Devices {
            mics: lista(Direction::Capture), salidas: lista(Direction::Render), mic: default(Direction::Capture).unwrap_or_default(),
            salida: default(Direction::Render).unwrap_or_default(),
        }
    }

    /// Arranca. Responde si el micrófono virtual está funcionando.
    pub fn run(&mut self, mut mixer: Mixer, ajustes: &Ajustes) -> Result<bool, String> {
        let _ = wasapi::initialize_mta();
        self.close();
        self.xruns.store(0, Relaxed);
        self.con_cable = find(Direction::Render, CABLE_IN).is_some();
        let con_cable = self.con_cable;
        let destino = if con_cable { CABLE_IN.to_string() } else { salida(&ajustes.auriculares).ok_or("No hay ningún dispositivo de audio")? };
        let (rings, xruns, shared) = (self.rings.clone(), self.xruns.clone(), self.shared.clone());
        let mut planes: [Vec<f32>; 6] = Default::default(); // micrófono, salida, audífonos
        let mut frames: Vec<Frame> = Vec::new();
        let render = move |out: &mut [Frame]| {
            let n = out.len();
            planes.iter_mut().for_each(|p| {
                p.clear();
                p.resize(n, 0.0);
            });
            frames.resize(frames.len().max(n), [0.0; 2]);
            let frames = &mut frames[..n];
            let [mic_l, mic_r, out_l, out_r, mon_l, mon_r] = &mut planes;
            if let Some(ring) = &*rings.mic.lock().unwrap() {
                if !ring.read(frames) {
                    xruns.fetch_add(1, Relaxed);
                }
                for (i, f) in frames.iter().enumerate() {
                    (mic_l[i], mic_r[i]) = (f[0], f[1]);
                }
            }
            mixer.render([mic_l, mic_r], [out_l, out_r, mon_l, mon_r]);
            if let Some(ring) = &*rings.monitor.lock().unwrap() {
                for (i, f) in frames.iter_mut().enumerate() {
                    *f = [mon_l[i], mon_r[i]];
                }
                ring.write(frames);
            }
            for (i, f) in out.iter_mut().enumerate() {
                *f = if con_cable { [out_l[i], out_r[i]] } else { [mon_l[i], mon_r[i]] };
            }
        };
        self.out = Some(play(destino, Some(self.xruns.clone()), render, move || shared.lost("Windows cerró el dispositivo de audio. Reconectando…".into()))?);
        self.sync(ajustes, false, true);
        if self.mic.is_none() {
            self.close();
            return Err("No puedo abrir el micrófono. Revisa que esté conectado y que Windows deje usarlo: Configuración > Privacidad > Micrófono > Permitir que las aplicaciones de escritorio accedan al micrófono.".into());
        }
        Ok(con_cable)
    }

    pub fn close(&mut self) {
        (self.mic, self.monitor, self.out) = (None, None, None);
        *self.rings.mic.lock().unwrap() = None;
        *self.rings.monitor.lock().unwrap() = None;
    }

    /// `escuchar`: algo va a sonar por los audífonos aunque los ajustes no lo pidan.
    pub fn sync(&mut self, ajustes: &Ajustes, escuchar: bool, now: bool) {
        if self.out.is_none() || !now && self.checked.is_some_and(|c| c.elapsed() < Duration::from_secs(2)) {
            return;
        }
        let _ = wasapi::initialize_mta();
        self.checked = Some(Instant::now());
        self.sync_mic(&ajustes.mic);
        self.sync_monitor(self.con_cable && (ajustes.oir_sonidos || ajustes.oirme || ajustes.oir_clics() || escuchar), &ajustes.auriculares);
    }

    fn sync_mic(&mut self, wanted: &str) {
        // si el elegido no está enchufado, se usa el predeterminado
        let elegido = if wanted.is_empty() { None } else { find(Direction::Capture, wanted).map(|_| wanted.to_owned()) };
        let name = elegido.or_else(|| default(Direction::Capture));
        if let Some((stream, now)) = &self.mic {
            if stream.alive.load(Relaxed) && name.as_ref() == Some(now) {
                return;
            }
        }
        *self.rings.mic.lock().unwrap() = None;
        self.mic = None;
        let Some(name) = name else { return };
        let ring = Ring::new(25);
        if let Ok(stream) = record(name.clone(), ring.clone()) {
            self.mic = Some((stream, name));
            *self.rings.mic.lock().unwrap() = Some(ring);
        }
    }

    fn sync_monitor(&mut self, on: bool, wanted: &str) {
        let name = if on { salida(wanted) } else { None };
        if let Some((stream, now)) = &self.monitor {
            if stream.alive.load(Relaxed) && name.as_ref() == Some(now) {
                return;
            }
        }
        *self.rings.monitor.lock().unwrap() = None;
        self.monitor = None;
        let Some(name) = name else { return };
        let ring = Ring::new(30);
        let source = ring.clone();
        if let Ok(stream) = play(name.clone(), None, move |out| {
            source.read(out);
        }, || {}) {
            self.monitor = Some((stream, name));
            *self.rings.monitor.lock().unwrap() = Some(ring);
        }
    }
}

fn salida(wanted: &str) -> Option<String> {
    let elegida = if wanted.is_empty() { None } else { find(Direction::Render, wanted).map(|_| wanted.to_owned()) };
    elegida.or_else(|| default(Direction::Render))
}

impl Drop for Backend {
    fn drop(&mut self) {
        self.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Due orologi diversi dello 0,1 %: niente buchi, ritardo stabile, segnale intatto.
    #[test]
    fn drift() {
        let ring = Ring::new(25);
        let (mut written, mut gaps, mut peak) = (0u64, 0, 0f32);
        let mut out = [[0f32; 2]; 480];
        for block in 0..6000u64 {
            let until = ((block + 1) as f64 * 480.0 * 1.001) as u64;
            let x: Vec<Frame> = (written..until).map(|i| [(i as f32 * 0.05).sin(); 2]).collect();
            written = until;
            ring.write(&x);
            gaps += u32::from(!ring.read(&mut out));
            peak = out.iter().fold(peak, |p, f| p.max(f[0].abs()));
        }
        let s = ring.0.lock().unwrap();
        let fill = s.written as f64 - s.read;
        assert!(gaps == 0 && (0.99..=1.0).contains(&peak) && (600.0..2000.0).contains(&fill), "{gaps} {peak} {fill}");
    }
}
