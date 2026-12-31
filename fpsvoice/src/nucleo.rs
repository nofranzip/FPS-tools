//! El corazón de la app: ajustes, voces y sonidos. La ventana y las teclas pasan por aquí.
use crate::ajustes::Ajustes;
use crate::clics::{self, Clicador, Golpe};
use crate::efectos::{self, Receta};
use crate::motor::{es_audio, leer_audio, Engine};
use crate::voces::{self, Voz};
use crate::{rutas, sistema};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::Duration;

macro_rules! de_fabrica {
    ($($n:literal),*) => { [$(($n, include_bytes!(concat!("../assets/sonidos/", $n)).as_slice())),*] };
}
static SONIDOS: [(&str, &[u8]); 8] =
    de_fabrica!["Bocina.wav", "Error.wav", "Campana.wav", "Fracaso.wav", "Laser.wav", "Redoble.wav", "Moneda.wav", "Grillos.wav"];

pub struct Core {
    aj: Mutex<Ajustes>,
    pub voces: Mutex<Vec<Voz>>,
    pub sonidos: Mutex<Vec<String>>,
    pub motor: Arc<Engine>,
    pub clicador: Clicador,
    pub cambios: AtomicU32,
    ultima_voz: Mutex<String>,
    por_guardar: AtomicBool,
    pub cerrando: AtomicBool,
}

impl Core {
    pub fn new() -> Arc<Self> {
        let mut aj = Ajustes::cargar();
        let _ = std::fs::create_dir_all(rutas::sonidos());
        let _ = std::fs::create_dir_all(rutas::voces());
        if !aj.sonidos_puestos {
            for (n, b) in SONIDOS {
                let _ = std::fs::write(rutas::sonidos().join(n), b);
            }
            for (i, n) in ["Bocina.wav", "Fracaso.wav", "Redoble.wav"].iter().enumerate() {
                aj.teclas.insert(format!("sonido:{n}"), format!("Ctrl+Alt+{}", i + 1));
            }
            aj.sonidos_puestos = true;
            aj.guardar();
        }
        let clicador = Clicador::new(&aj.clics);
        let core = Arc::new(Core {
            clicador,
            aj: Mutex::new(aj), voces: Mutex::new(voces::cargar()), sonidos: Mutex::default(), motor: Engine::new(), cambios: AtomicU32::new(1),
            ultima_voz: Mutex::default(), por_guardar: AtomicBool::new(false), cerrando: AtomicBool::new(false),
        });
        core.releer_sonidos();
        sistema::teclas(core.get().teclas);
        sistema::oir_entrada(core.get().clics.teclado, core.get().clics.mouse);
        core
    }

    /// Una vez por segundo mientras la app esté abierta.
    pub fn vigilar(&self) {
        while !self.cerrando.load(Relaxed) {
            let a = self.get();
            self.motor.tick(&a, self.receta(&a), false);
            if self.por_guardar.swap(false, Relaxed) {
                self.guardar_todo();
            }
            std::thread::park_timeout(Duration::from_secs(1));
        }
        self.guardar_todo();
        self.motor.cerrar();
    }

    fn guardar_todo(&self) {
        self.get().guardar();
        for v in self.voces.lock().unwrap().iter_mut() {
            let _ = voces::guardar(v);
        }
    }

    pub fn get(&self) -> Ajustes {
        self.aj.lock().unwrap().clone()
    }

    fn receta(&self, a: &Ajustes) -> Option<Receta> {
        let f = a.voz.strip_prefix("p:")?;
        self.voces.lock().unwrap().iter().find(|v| v.archivo == f).map(|v| v.receta)
    }

    /// Cambia ajustes y los lleva al audio. Se guardan al rato, no en cada movimiento.
    pub fn editar(&self, f: impl FnOnce(&mut Ajustes)) {
        let (antes, a) = {
            let mut a = self.aj.lock().unwrap();
            let antes = a.clone();
            f(&mut a);
            (antes, a.clone())
        };
        self.cambios.fetch_add(1, Relaxed);
        self.por_guardar.store(true, Relaxed);
        self.motor.aplicar(&a, self.receta(&a));
        if antes.teclas != a.teclas {
            sistema::teclas(a.teclas.clone());
        }
        if antes.clics != a.clics {
            self.clicador.aplicar(&a.clics, false);
            sistema::oir_entrada(a.clics.teclado, a.clics.mouse);
        }
        if antes.con_windows != a.con_windows {
            sistema::con_windows(a.con_windows);
        }
        if antes.auriculares != a.auriculares && !self.motor.con_cable() {
            self.motor.arrancar(&a, self.receta(&a));
        } else if (&antes.mic, &antes.auriculares, antes.oirme, antes.oir_sonidos, antes.oir_clics()) != (&a.mic, &a.auriculares, a.oirme, a.oir_sonidos, a.oir_clics()) {
            self.motor.tick(&a, self.receta(&a), true);
        }
    }

    /// Lo que dispara una tecla global.
    pub fn accion(&self, que: &str) {
        match que.split_once(':') {
            None if que == "silencio" => self.editar(|a| a.silencio = !a.silencio),
            None if que == "voz" => {
                let ultima = self.ultima_voz.lock().unwrap().clone();
                self.poner_voz(if self.get().voz.is_empty() { if ultima.is_empty() { "f:pitch_down" } else { &ultima } } else { "" });
            }
            None if que == "parar" => self.motor.parar_sonidos(None),
            Some(("sonido", n)) => self.alternar(n),
            Some(("voz", v)) => self.poner_voz(if self.get().voz == v { "" } else { v }),
            _ => {}
        }
    }

    // --- voces ---

    pub fn poner_voz(&self, voz: &str) {
        let vale = match voz.split_once(':') {
            Some(("f", id)) => efectos::is_voice(id),
            Some(("p", f)) => self.voces.lock().unwrap().iter().any(|v| v.archivo == f),
            _ => voz.is_empty(),
        };
        if vale {
            if !voz.is_empty() {
                *self.ultima_voz.lock().unwrap() = voz.into();
            }
            self.editar(|a| a.voz = voz.into());
        }
    }

    pub fn nombre_de(&self, voz: &str) -> String {
        match voz.split_once(':') {
            Some(("f", id)) => efectos::VOICES.iter().find(|v| v.0 == id).map(|v| v.1.into()).unwrap_or_default(),
            Some(("p", f)) => self.voces.lock().unwrap().iter().find(|v| v.archivo == f).map(|v| v.nombre.clone()).unwrap_or_default(),
            _ => "Tu voz".into(),
        }
    }

    pub fn nueva_voz(&self, nombre: &str, receta: Receta) -> Result<(), String> {
        let mut v = Voz { archivo: String::new(), nombre: nombre.into(), receta };
        voces::guardar(&mut v)?;
        let id = format!("p:{}", v.archivo);
        self.meter(v);
        self.poner_voz(&id);
        Ok(())
    }

    fn meter(&self, v: Voz) {
        let mut l = self.voces.lock().unwrap();
        l.push(v);
        l.sort_by_key(|v| v.nombre.to_lowercase());
    }

    pub fn importar_voces(&self, rutas: &[PathBuf]) -> Result<(), String> {
        let mut id = None;
        for r in rutas {
            let v = voces::importar(r).map_err(|e| format!("{}: {e}", r.file_name().unwrap_or_default().to_string_lossy()))?;
            id = Some(format!("p:{}", v.archivo));
            self.meter(v);
        }
        if let Some(id) = id {
            self.poner_voz(&id);
        }
        Ok(())
    }

    /// Cambia la voz propia que está puesta.
    pub fn retocar(&self, f: impl FnOnce(&mut Voz)) {
        let a = self.get();
        if let Some(archivo) = a.voz.strip_prefix("p:") {
            if let Some(v) = self.voces.lock().unwrap().iter_mut().find(|v| v.archivo == archivo) {
                f(v);
                v.receta = v.receta.segura();
            }
            self.editar(|_| {});
        }
    }

    pub fn borrar_voz(&self) {
        let a = self.get();
        if let Some(f) = a.voz.strip_prefix("p:") {
            self.voces.lock().unwrap().retain(|v| v.archivo != f);
            voces::borrar(f);
            if *self.ultima_voz.lock().unwrap() == a.voz {
                self.ultima_voz.lock().unwrap().clear();
            }
            let clave = format!("voz:{}", a.voz);
            self.editar(|a| {
                a.voz.clear();
                a.teclas.remove(&clave);
            });
        }
    }

    // --- teclado y mouse simulados ---

    /// Un ratito de tecleo (o de clics) solo por los audífonos.
    pub fn probar_clics(&self, teclado: bool) {
        // con el flujo de los audífonos cerrado, primero hay que abrirlo
        self.escuchar(&[0.0; 48000]);
        std::thread::sleep(Duration::from_millis(250));
        let teclas: &[u16] = if teclado { &[0x46, 0x50, 0x53, 0x20, 0x56, 0x4F, 0x49, 0x43, 0x45, 0x0D] } else { &[0, 0, 1, 0] };
        for (i, k) in teclas.iter().enumerate() {
            for baja in [true, false] {
                let g = if teclado { Golpe::Tecla { vk: *k, baja } } else { Golpe::Mouse { boton: *k as u8, baja } };
                self.clicador.sonar(&self.motor, g, true);
                std::thread::sleep(Duration::from_millis(if baja { 60 } else { 50 + 23 * (i as u64 % 3) + if teclado { 0 } else { 180 } }));
            }
        }
    }

    pub fn clic_propio(&self, cual: &str, p: &Path) -> Result<(), String> {
        clics::poner_propio(cual, p)?;
        self.editar(|a| if cual == "teclado" { a.clics.tipo_teclado = clics::PROPIO } else { a.clics.tipo_mouse = clics::PROPIO });
        self.clicador.aplicar(&self.get().clics, true);
        Ok(())
    }

    // --- sonidos ---

    pub fn releer_sonidos(&self) {
        let mut l: Vec<String> = std::fs::read_dir(rutas::sonidos()).into_iter().flatten().flatten().map(|e| e.path())
            .filter(|p| es_audio(p)).filter_map(|p| Some(p.file_name()?.to_string_lossy().into_owned())).collect();
        l.sort_by_key(|n| n.to_lowercase());
        *self.sonidos.lock().unwrap() = l;
        self.cambios.fetch_add(1, Relaxed);
    }

    pub fn alternar(&self, nombre: &str) {
        if self.motor.sonando().iter().any(|(n, _)| n == nombre) {
            return self.motor.parar_sonidos(Some(nombre));
        }
        self.tocar(nombre, false);
    }

    pub fn tocar(&self, nombre: &str, solo_yo: bool) {
        let a = self.get();
        let vol = a.volumenes.get(nombre).copied().unwrap_or(1.0) * if solo_yo { a.vol_sonidos } else { 1.0 };
        match self.motor.tocar(nombre, vol, solo_yo) {
            Ok(()) => {
                self.motor.avisar("");
                if solo_yo {
                    self.motor.tick(&a, self.receta(&a), true);
                }
            }
            Err(e) => self.motor.avisar(e),
        }
    }

    pub fn escuchar(&self, x: &[f32]) {
        if let Err(e) = self.motor.escuchar(x) {
            self.motor.avisar(e);
        }
        let a = self.get();
        self.motor.tick(&a, self.receta(&a), true);
    }

    /// Copia los audios a la carpeta de sonidos, comprobando antes que se puedan leer.
    pub fn agregar(&self, archivos: &[PathBuf]) {
        let mut mal = String::new();
        for p in archivos {
            if let Err(e) = self.agregar_uno(p) {
                mal = e;
            }
        }
        self.motor.avisar(mal);
        self.releer_sonidos();
    }

    fn agregar_uno(&self, p: &Path) -> Result<(), String> {
        leer_audio(p)?;
        let nombre = rutas::limpio(&p.file_stem().unwrap_or_default().to_string_lossy());
        let ext = p.extension().unwrap_or_default().to_string_lossy().to_lowercase();
        let destino = rutas::libre(&rutas::sonidos(), if nombre.is_empty() { "Sonido" } else { &nombre }, &ext);
        std::fs::copy(p, destino).map(drop).map_err(|e| e.to_string())
    }

    pub fn renombrar(&self, viejo: &str, nuevo: &str) -> Option<String> {
        let (base, ext) = viejo.rsplit_once('.')?;
        let nuevo = rutas::limpio(nuevo);
        if nuevo.is_empty() || nuevo == base {
            return None;
        }
        self.motor.parar_sonidos(Some(viejo));
        let (desde, hasta) = (rutas::sonidos().join(viejo), rutas::libre(&rutas::sonidos(), &nuevo, ext));
        std::fs::rename(&desde, &hasta).ok()?;
        self.motor.olvidar(&desde);
        let nombre = hasta.file_name()?.to_string_lossy().into_owned();
        self.editar(|a| {
            if let Some(v) = a.volumenes.remove(viejo) {
                a.volumenes.insert(nombre.clone(), v);
            }
            if let Some(t) = a.teclas.remove(&format!("sonido:{viejo}")) {
                a.teclas.insert(format!("sonido:{nombre}"), t);
            }
        });
        self.releer_sonidos();
        Some(nombre)
    }

    pub fn borrar_sonido(&self, nombre: &str) {
        self.motor.parar_sonidos(Some(nombre));
        let ruta = rutas::sonidos().join(nombre);
        let _ = std::fs::remove_file(&ruta);
        self.motor.olvidar(&ruta);
        self.editar(|a| {
            a.volumenes.remove(nombre);
            a.teclas.remove(&format!("sonido:{nombre}"));
        });
        self.releer_sonidos();
    }
}
