//! La ventana: une la interfaz (ui/) con el núcleo. Lo que puede demorar corre en otro hilo.
use crate::ajustes::{Ajustes, PRESETS};
use crate::audio::Devices;
use crate::efectos::{self, Receta as R};
use crate::motor::{es_audio, leer_audio, Toma, TIPOS};
use crate::nucleo::Core;
use crate::sistema::{self, Pedido};
use crate::{clics, rutas, voces};
use slint::winit_030::{winit, EventResult, WinitWindowAccessor};
use slint::{ComponentHandle, Model, ModelRc, SharedString, VecModel};
use std::cell::{Cell, RefCell};
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::atomic::Ordering::Relaxed;
use std::sync::mpsc::{channel, Sender};
use std::sync::Arc;
use std::time::Duration;

slint::include_modules!();

const BARRAS: usize = 110;

thread_local!(static UI: RefCell<Option<Rc<Ui>>> = const { RefCell::new(None) });

fn luego(f: impl FnOnce(&Rc<Ui>) + Send + 'static) {
    let _ = slint::invoke_from_event_loop(move || {
        if let Some(ui) = UI.with_borrow(Clone::clone) {
            f(&ui);
        }
    });
}

type Tarea = Box<dyn FnOnce(&Arc<Core>) + Send>;

/// Para qué se está grabando.
#[derive(Clone, Copy, PartialEq)]
enum Graba {
    Prueba,
    Mia,
    Persona,
}

pub struct Ui {
    w: App,
    core: Arc<Core>,
    tareas: Sender<Tarea>,
    entra: Rc<VecModel<f32>>,
    sale: Rc<VecModel<f32>>,
    sonidos: Rc<VecModel<Sonido>>,
    visto: Cell<u32>,
    elegido: RefCell<String>,
    toma: RefCell<Option<Toma>>,
    graba: Cell<Option<Graba>>,
    persona: RefCell<Option<Vec<f32>>>,
    captura: RefCell<Option<String>>, // acción que espera tecla
    suelta: Cell<bool>,               // hay que soltar las teclas antes de capturar
    disp: RefCell<Devices>,
    visible: Cell<bool>,
    instalando: Cell<u32>,
    voz_mostrada: RefCell<String>,
}

pub fn pedido(p: Pedido) {
    match p {
        Pedido::Mostrar => luego(|ui| ui.mostrar()),
        Pedido::Salir => {
            let _ = slint::invoke_from_event_loop(|| drop(slint::quit_event_loop()));
        }
        Pedido::Accion(a) => luego(move |ui| ui.hacer(move |c| c.accion(&a))),
    }
}

pub fn correr(core: &Arc<Core>, escondida: bool) -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new().backend_name("winit".into()).renderer_name("software".into()).select()?;
    let w = App::new()?;
    let (tareas, cola) = channel::<Tarea>();
    {
        let core = core.clone();
        std::thread::spawn(move || cola.into_iter().for_each(|t| t(&core)));
    }
    let ui = Rc::new(Ui {
        w, core: core.clone(), tareas, entra: Rc::new(VecModel::from(vec![0.0; BARRAS])), sale: Rc::new(VecModel::from(vec![0.0; BARRAS])),
        sonidos: Rc::default(), visto: Cell::new(0), elegido: RefCell::default(), toma: RefCell::default(), graba: Cell::new(None),
        persona: RefCell::default(), captura: RefCell::default(), suelta: Cell::new(false), disp: RefCell::default(), visible: Cell::new(!escondida),
        instalando: Cell::new(0), voz_mostrada: RefCell::new("?".into()),
    });
    UI.set(Some(ui.clone()));
    ui.conectar();
    ui.pintar();
    if !escondida {
        ui.w.show()?;
    }
    let reloj = slint::Timer::default();
    reloj.start(slint::TimerMode::Repeated, Duration::from_millis(50), || {
        if let Some(ui) = UI.with_borrow(Clone::clone) {
            ui.tic();
        }
    });
    slint::run_event_loop_until_quit()?;
    let _ = ui.w.hide();
    UI.set(None);
    Ok(())
}

/// De amplitud a parte de la barra: -54 dB es el piso.
fn barra(v: f32) -> f32 {
    ((20.0 * v.max(1e-6).log10() + 54.0) / 54.0).clamp(0.0, 1.0)
}

fn textos(l: impl IntoIterator<Item = String>) -> ModelRc<SharedString> {
    ModelRc::new(VecModel::from_iter(l.into_iter().map(SharedString::from)))
}

fn titulo(archivo: &str) -> String {
    archivo.rsplit_once('.').map_or(archivo, |(t, _)| t).into()
}

fn filtro() -> Vec<String> {
    TIPOS.iter().flat_map(|t| [t.to_string(), t.to_uppercase()]).collect()
}

macro_rules! con {
    ($ui:ident . $m:ident ( $($a:ident),* ) $b:block) => {{
        let debil = Rc::downgrade($ui);
        $ui.w.$m(move |$($a),*| if let Some($ui) = debil.upgrade() { $b });
    }};
}

impl Ui {
    fn hacer(&self, f: impl FnOnce(&Arc<Core>) + Send + 'static) {
        let _ = self.tareas.send(Box::new(f));
    }

    fn mostrar(&self) {
        self.visible.set(true);
        self.visto.set(0);
        let _ = self.w.show();
        self.w.window().with_winit_window(|v: &winit::window::Window| {
            v.set_minimized(false);
            v.focus_window();
        });
    }

    fn conectar(self: &Rc<Self>) {
        let ui = self;
        ui.w.set_version(env!("CARGO_PKG_VERSION").into());
        ui.w.set_onda_entra(ModelRc::from(ui.entra.clone()));
        ui.w.set_onda_sale(ModelRc::from(ui.sale.clone()));
        ui.w.set_sonidos(ModelRc::from(ui.sonidos.clone()));
        ui.w.set_andando(true);

        con!(ui.on_cambiar(que, v) {
            let (que, uno) = (que.to_string(), ui.elegido.borrow().clone());
            // los controles responden al tiro; el audio lo recibe el otro hilo, en orden
            let si = v > 0.5;
            ui.hacer(move |c| c.editar(|a| {
                let e = &mut a.estudio;
                let a_mano = matches!(que.as_str(), "cuerpo" | "claridad" | "brillo" | "calidez" | "compresor" | "eses" | "cuarto");
                if a_mano {
                    e.preset.clear();
                }
                match que.as_str() {
                    "ruido" => a.ruido = v as u8,
                    "fuerza" => a.ruido_fuerza = v,
                    "solo" => a.solo_voz = si,
                    "estudio" => e.on = si,
                    "cuerpo" => e.cuerpo = v,
                    "claridad" => e.claridad = v,
                    "brillo" => e.brillo = v,
                    "calidez" => e.calidez = v,
                    "compresor" => e.compresor = v,
                    "eses" => e.eses = v,
                    "cuarto" => e.cuarto = v,
                    "nivel" => e.nivel = si,
                    "zumbido" => e.zumbido = si,
                    "vol_mic" => a.vol_mic = v,
                    "vol_sonidos" => a.vol_sonidos = v,
                    "vol_uno" => { a.volumenes.insert(uno, v); }
                    "intensidad" => a.intensidad = v,
                    "silencio" => a.silencio = si,
                    "oirme" => a.oirme = si,
                    "oir_sonidos" => a.oir_sonidos = si,
                    "con_windows" => a.con_windows = si,
                    "bandeja" => a.bandeja = si,
                    "teclado" => a.clics.teclado = si,
                    "mouse" => a.clics.mouse = si,
                    "tipo_teclado" => a.clics.tipo_teclado = v as u8,
                    "tipo_mouse" => a.clics.tipo_mouse = v as u8,
                    "vol_teclado" => a.clics.vol_teclado = v,
                    "vol_mouse" => a.clics.vol_mouse = v,
                    "lados" => a.clics.lados = si,
                    "soltar" => a.clics.soltar = si,
                    "oir_clics" => a.clics.oir = si,
                    _ => {}
                }
            }));
        });
        con!(ui.on_preset(p) { ui.hacer(move |c| c.editar(|a| a.estudio.usar(&p))); });
        con!(ui.on_poner_voz(v) { ui.hacer(move |c| c.poner_voz(&v)); });
        con!(ui.on_efecto(e) {
            ui.hacer(move |c| c.editar(|a| match a.efectos.iter().position(|x| *x == e.as_str()) {
                Some(i) => drop(a.efectos.remove(i)),
                None => a.efectos.push(e.into()),
            }));
        });
        con!(ui.on_receta_cambia(que, v) {
            ui.hacer(move |c| c.retocar(|z| {
                let r = &mut z.receta;
                match que.as_str() {
                    "tono" => r.tono = v,
                    "garganta" => r.garganta = v,
                    "aire" => r.aire = v,
                    "robot" => r.robot = v,
                    "grunido" => r.grunido = v,
                    "temblor" => r.temblor = v,
                    "eco" => r.eco = v,
                    "sala" => r.sala = v,
                    _ => {}
                }
            }));
        });
        con!(ui.on_renombrar_voz(t) {
            let t: String = t.trim().chars().take(40).collect();
            if !t.is_empty() {
                ui.hacer(move |c| c.retocar(|z| z.nombre = t));
            }
        });
        con!(ui.on_accion_voz(que) { ui.accion_voz(&que); });
        con!(ui.on_tocar(n) { ui.hacer(move |c| c.alternar(&n)); });
        con!(ui.on_elegir_sonido(n) {
            let igual = *ui.elegido.borrow() == n.as_str();
            *ui.elegido.borrow_mut() = if igual { String::new() } else { n.into() };
            ui.w.set_elegido_titulo(titulo(&ui.elegido.borrow()).into());
            ui.visto.set(0);
        });
        con!(ui.on_accion_sonido(que) { ui.accion_sonido(&que); });
        con!(ui.on_renombrar_sonido(t) {
            let viejo = ui.elegido.borrow().clone();
            ui.hacer(move |c| if let Some(n) = c.renombrar(&viejo, &t) {
                luego(move |ui| {
                    *ui.elegido.borrow_mut() = n;
                    ui.visto.set(0);
                });
            });
        });
        con!(ui.on_probar(que) {
            match que.as_str() {
                "grabar" => ui.grabar(Graba::Prueba, 5),
                _ => if let Some(t) = &*ui.toma.borrow() {
                    let x = if que == "antes" { t.crudo.clone() } else { t.salida.clone() };
                    ui.hacer(move |c| c.escuchar(&x));
                },
            }
        });
        con!(ui.on_probar_clics(teclado) { ui.hacer(move |c| {
            // en su propio hilo: dura un par de segundos y no debe frenar los demás controles
            let c = c.clone();
            std::thread::spawn(move || c.probar_clics(teclado));
        }); });
        con!(ui.on_clic_propio(cual) {
            // si ya hay uno se usa ese; apretar de nuevo lo cambia
            let a = ui.core.get().clics;
            let puesto = if cual == "teclado" { a.tipo_teclado } else { a.tipo_mouse } == clics::PROPIO;
            let _ = &ui;
            if clics::tiene_propio(&cual) && !puesto {
                ui.w.invoke_cambiar(format!("tipo_{cual}").into(), clics::PROPIO as f32);
                return;
            }
            std::thread::spawn(move || {
                let p = rfd::FileDialog::new().set_title("Elegir el sonido (menos de 2 segundos)").add_filter("Audio", &filtro()).pick_file();
                if let Some(p) = p {
                    luego(move |ui| ui.hacer(move |c| c.motor.avisar(c.clic_propio(&cual, &p).err().unwrap_or_default())));
                }
            });
        });
        con!(ui.on_persona_hace(que) { ui.persona_hace(&que); });
        con!(ui.on_pedir_tecla(para) {
            let accion = match para.as_str() {
                "voz-actual" => format!("voz:{}", ui.core.get().voz),
                "sonido-elegido" => format!("sonido:{}", ui.elegido.borrow()),
                p => p.into(),
            };
            *ui.captura.borrow_mut() = Some(accion);
            ui.suelta.set(true);
            sistema::pausar_teclas(true);
            ui.w.set_captura_aviso("".into());
            ui.w.set_capturando(true);
        });
        con!(ui.on_fin_tecla(como) { ui.fin_tecla((como == "quitar").then(String::new)); });
        con!(ui.on_ajustes_abiertos() { ui.leer_dispositivos(); });
        con!(ui.on_dispositivo(cual, i) {
            let d = ui.disp.borrow();
            let lista = if cual == "mic" { &d.mics } else { &d.salidas };
            let nombre = if i == 0 { String::new() } else { lista.get(i as usize - 1).cloned().unwrap_or_default() };
            ui.hacer(move |c| c.editar(|a| if cual == "mic" { a.mic = nombre } else { a.auriculares = nombre }));
        });
        con!(ui.on_instalar_cable() {
            ui.instalando.set(1);
            ui.w.set_instalando(true);
            std::thread::spawn(|| {
                let r = sistema::instalar_cable();
                luego(move |ui| {
                    ui.instalando.set(0);
                    ui.w.set_instalando(false);
                    match r {
                        Ok(()) if ui.core.motor.con_cable() => {}
                        Ok(()) => ui.core.motor.avisar("Si ya apretaste Install Driver, espera unos segundos. Si este aviso sigue, reinicia el PC."),
                        Err(e) => ui.core.motor.avisar(e),
                    }
                });
            });
        });

        // la X deja el micrófono andando en la bandeja, salvo que se pida lo contrario
        let debil = Rc::downgrade(ui);
        ui.w.window().on_close_requested(move || {
            if let Some(ui) = debil.upgrade() {
                if ui.core.get().bandeja && cfg!(windows) {
                    ui.visible.set(false);
                    if ui.captura.borrow().is_some() {
                        ui.fin_tecla(None);
                    }
                } else {
                    let _ = slint::quit_event_loop();
                }
            }
            slint::CloseRequestResponse::HideWindow
        });
        // archivos arrastrados a la ventana (llegan de a uno)
        let debil = Rc::downgrade(ui);
        ui.w.window().on_winit_window_event(move |_, e| {
            if let (winit::event::WindowEvent::DroppedFile(p), Some(ui)) = (e, debil.upgrade()) {
                ui.soltar(vec![p.clone()]);
            }
            EventResult::Propagate
        });
    }

    fn soltar(&self, l: Vec<PathBuf>) {
        let (audios, otros): (Vec<_>, Vec<_>) = l.into_iter().partition(|p| es_audio(p));
        let voces: Vec<_> = otros.into_iter().filter(|p| p.extension().is_some_and(|e| e == "fpsvoz")).collect();
        if !voces.is_empty() {
            self.w.set_pagina(1);
            self.hacer(move |c| if let Err(e) = c.importar_voces(&voces) { c.motor.avisar(e) });
        } else if !audios.is_empty() {
            self.w.set_pagina(2);
            self.hacer(move |c| c.agregar(&audios));
        }
    }

    fn accion_voz(self: &Rc<Self>, que: &str) {
        match que {
            "crear" => self.hacer(|c| {
                let r = R { tono: -3.0, garganta: -1.5, ..Default::default() };
                if let Err(e) = c.nueva_voz("Mi voz nueva", r) {
                    c.motor.avisar(e);
                }
            }),
            "borrar" => self.hacer(|c| c.borrar_voz()),
            "importar" => drop(std::thread::spawn(|| {
                let l = rfd::FileDialog::new().set_title("Importar voces").add_filter("Voz de FPS Voice", &["fpsvoz"]).pick_files();
                if let Some(l) = l {
                    luego(move |ui| ui.hacer(move |c| if let Err(e) = c.importar_voces(&l) { c.motor.avisar(e) }));
                }
            })),
            _ => {
                let id = self.core.get().voz;
                let v = self.core.voces.lock().unwrap().iter().find(|v| id.strip_prefix("p:") == Some(&v.archivo)).cloned();
                let Some(v) = v else { return };
                std::thread::spawn(move || {
                    let nombre = format!("{}.fpsvoz", rutas::limpio(&v.nombre));
                    let a = rfd::FileDialog::new().set_title("Exportar voz").set_file_name(nombre).add_filter("Voz de FPS Voice", &["fpsvoz"]).save_file();
                    if let Some(Err(e)) = a.map(|a| voces::exportar(&v, &a)) {
                        luego(move |ui| ui.core.motor.avisar(e));
                    }
                });
            }
        }
    }

    fn accion_sonido(self: &Rc<Self>, que: &str) {
        let uno = self.elegido.borrow().clone();
        match que {
            "agregar" => drop(std::thread::spawn(|| {
                let l = rfd::FileDialog::new().set_title("Agregar sonidos").add_filter("Audio", &filtro()).pick_files();
                if let Some(l) = l {
                    luego(move |ui| ui.hacer(move |c| c.agregar(&l)));
                }
            })),
            "carpeta" => sistema::abrir(rutas::sonidos().as_os_str()),
            "parar" => self.core.motor.parar_sonidos(None),
            "solo-yo" => self.hacer(move |c| c.tocar(&uno, true)),
            _ => {
                self.elegido.borrow_mut().clear();
                self.hacer(move |c| c.borrar_sonido(&uno));
            }
        }
    }

    fn grabar(&self, para: Graba, segundos: usize) {
        if self.graba.get().is_none() {
            self.graba.set(Some(para));
            self.core.motor.grabar(segundos);
        }
    }

    fn persona_hace(self: &Rc<Self>, que: &str) {
        let w = &self.w;
        w.set_persona_error("".into());
        match que {
            "abrir" => w.set_persona(true),
            "cerrar" => {
                if matches!(self.graba.get(), Some(Graba::Mia | Graba::Persona)) {
                    self.graba.set(None);
                    self.core.motor.recoger();
                }
                self.persona.take();
                w.set_persona_paso(0);
                w.set_persona_audio("".into());
                w.set_persona_nombre("".into());
                w.set_persona(false);
            }
            "mia" => self.grabar(Graba::Mia, 8),
            "grabar" => self.grabar(Graba::Persona, 12),
            "archivo" => drop(std::thread::spawn(|| {
                let Some(p) = rfd::FileDialog::new().set_title("Audio de la persona").add_filter("Audio", &filtro()).pick_file() else { return };
                let r = leer_audio(&p);
                luego(move |ui| match r {
                    Ok(a) => {
                        let nombre = p.file_stem().unwrap_or_default().to_string_lossy().into_owned();
                        // con un minuto sobra
                        ui.audio_persona(a.iter().take(60 * 48000).map(|f| (f[0] as f32 + f[1] as f32) / 65536.0).collect(), &nombre);
                    }
                    Err(e) => ui.w.set_persona_error(e.into()),
                });
            })),
            _ => {
                let Some(x) = self.persona.borrow().clone() else { return };
                let nombre = w.get_persona_nombre().trim().chars().take(40).collect::<String>();
                let nombre = if nombre.is_empty() { "Voz nueva".into() } else { nombre };
                w.set_persona_paso(3);
                self.hacer(move |c| {
                    let r = voces::leer_mi_voz().ok_or_else(|| "Primero graba tu voz".to_string()).and_then(|yo| voces::imitar(&yo, &x)).and_then(|r| c.nueva_voz(&nombre, r));
                    luego(move |ui| {
                        ui.w.set_persona_paso(0);
                        match r {
                            Ok(()) => ui.persona_hace("cerrar"),
                            Err(e) => ui.w.set_persona_error(e.into()),
                        }
                    });
                });
            }
        }
    }

    fn audio_persona(&self, x: Vec<f32>, nombre: &str) {
        let s = x.len() / 48000;
        *self.persona.borrow_mut() = Some(x);
        self.w.set_persona_audio(format!("{nombre} ({s} s)").into());
        if self.w.get_persona_nombre().is_empty() {
            self.w.set_persona_nombre(nombre.chars().take(40).collect::<String>().into());
        }
    }

    /// `None` deja la tecla como estaba; un texto vacío la quita.
    fn fin_tecla(&self, combo: Option<String>) {
        let accion = self.captura.take();
        self.w.set_capturando(false);
        if let (Some(accion), Some(combo)) = (accion, combo) {
            self.hacer(move |c| c.editar(|a| {
                a.teclas.retain(|k, v| *k != accion && *v != combo); // una tecla, una sola acción
                if !combo.is_empty() {
                    a.teclas.insert(accion, combo);
                }
            }));
        }
        sistema::pausar_teclas(false);
    }

    fn leer_dispositivos(&self) {
        self.hacer(|c| {
            let d = c.motor.backend.lock().unwrap().devices();
            luego(move |ui| {
                *ui.disp.borrow_mut() = d;
                ui.visto.set(0);
            });
        });
    }

    fn tic(self: &Rc<Self>) {
        self.tic_captura();
        self.tic_grabacion();
        if !self.visible.get() {
            return;
        }
        let m = &self.core.motor;
        if self.visto.get() != self.core.cambios.load(Relaxed) {
            self.pintar();
        }
        let n = m.niveles();
        if self.w.get_pagina() == 0 {
            for (l, v) in [(&self.entra, n[0]), (&self.sale, n[1])] {
                // se corren los valores en vez de rehacer la lista
                for i in 1..BARRAS {
                    let v = l.row_data(i).unwrap_or(0.0);
                    if l.row_data(i - 1) != Some(v) {
                        l.set_row_data(i - 1, v);
                    }
                }
                l.set_row_data(BARRAS - 1, barra(v));
            }
        }
        self.w.set_nivel_entra(barra(n[0]));
        self.w.set_nivel_sale(barra(n[3]));
        self.w.set_andando(m.andando());
        self.w.set_cable(m.con_cable());
        self.w.set_error(m.error().into());
        let suenan = m.sonando();
        for i in 0..self.sonidos.row_count() {
            let Some(mut s) = self.sonidos.row_data(i) else { continue };
            let avance = suenan.iter().find(|(k, _)| *k == s.nombre.as_str()).map_or(-1.0, |x| x.1);
            if s.avance != avance {
                s.avance = avance;
                self.sonidos.set_row_data(i, s);
            }
        }
    }

    fn tic_captura(&self) {
        if self.captura.borrow().is_none() {
            return;
        }
        let combo = sistema::capturar();
        if self.suelta.get() {
            self.suelta.set(combo.is_some());
            return;
        }
        if let Some(c) = combo {
            if sistema::sirve(&c) {
                self.fin_tecla(Some(c));
            } else {
                self.w.set_captura_aviso(format!("{c} sola se quedaría sin poder escribirse. Prueba con Ctrl+Alt+{c}.").into());
            }
        }
    }

    fn tic_grabacion(self: &Rc<Self>) {
        let Some(para) = self.graba.get() else { return };
        let avance = self.core.motor.avance().unwrap_or(1.0);
        match para {
            Graba::Prueba => {
                self.w.set_prueba(1);
                self.w.set_prueba_avance(avance);
            }
            _ => {
                self.w.set_persona_paso(if para == Graba::Mia { 1 } else { 2 });
                self.w.set_persona_avance(avance);
            }
        }
        if avance < 1.0 {
            return;
        }
        self.graba.set(None);
        let toma = self.core.motor.recoger();
        match para {
            Graba::Prueba => {
                self.w.set_prueba(if toma.is_some() { 2 } else { 0 });
                *self.toma.borrow_mut() = toma;
            }
            Graba::Mia => {
                self.w.set_persona_paso(3);
                self.hacer(move |c| {
                    let error = voces::guardar_mi_voz(&toma.map(|t| t.limpio).unwrap_or_default()).err().unwrap_or_default();
                    c.editar(|_| {});
                    luego(move |ui| {
                        ui.w.set_persona_paso(0);
                        ui.w.set_persona_error(error.into());
                    });
                });
            }
            Graba::Persona => {
                self.w.set_persona_paso(0);
                self.audio_persona(toma.map(|t| t.limpio).unwrap_or_default(), "Grabación");
            }
        }
    }

    /// Lleva los ajustes a la ventana.
    fn pintar(&self) {
        self.visto.set(self.core.cambios.load(Relaxed));
        let (a, w): (Ajustes, _) = (self.core.get(), &self.w);
        let tecla = |k: &str| -> SharedString { a.teclas.get(k).cloned().unwrap_or_default().into() };
        let e = &a.estudio;
        w.set_mic(Mic {
            ruido: a.ruido as i32, fuerza: a.ruido_fuerza, solo: a.solo_voz, estudio: e.on, preset: e.preset.clone().into(), cuerpo: e.cuerpo,
            claridad: e.claridad, brillo: e.brillo, compresor: e.compresor, eses: e.eses, cuarto: e.cuarto, calidez: e.calidez, nivel: e.nivel,
            zumbido: e.zumbido, volumen: a.vol_mic,
        });
        debug_assert!(e.preset.is_empty() || PRESETS.iter().any(|p| p.0 == e.preset));
        w.set_silencio(a.silencio);
        w.set_oirme(a.oirme);
        w.set_tengo_mi_voz(voces::tengo_mi_voz());

        // voces: la tuya, las propias y las de fábrica
        let ficha = |id: String, nombre: String, propia| Ficha { puesta: a.voz == id, tecla: tecla(&format!("voz:{id}")), id: id.into(), nombre: nombre.into(), propia };
        let mut l = vec![ficha(String::new(), "Tu voz".into(), false)];
        {
            let propias = self.core.voces.lock().unwrap();
            l.extend(propias.iter().map(|v| ficha(format!("p:{}", v.archivo), v.nombre.clone(), true)));
            let actual = propias.iter().find(|v| a.voz.strip_prefix("p:") == Some(&v.archivo));
            w.set_es_propia(actual.is_some());
            if let Some(v) = actual {
                let r = v.receta;
                w.set_receta(Receta {
                    tono: r.tono, garganta: r.garganta, aire: r.aire, robot: r.robot, grunido: r.grunido, temblor: r.temblor, eco: r.eco, sala: r.sala,
                    timbre: r.timbre.iter().any(|t| *t != 0.0),
                });
                if *self.voz_mostrada.borrow() != a.voz {
                    w.set_nombre_voz(v.nombre.clone().into());
                }
            }
        }
        l.extend(efectos::VOICES.iter().map(|(id, n)| ficha(format!("f:{id}"), n.to_string(), false)));
        poner(w.get_voces(), l, |m| w.set_voces(m));
        *self.voz_mostrada.borrow_mut() = a.voz.clone();
        w.set_voz_actual(self.core.nombre_de(&a.voz).into());
        w.set_voz_puesta(!a.voz.is_empty());
        w.set_tecla_voz(tecla(&format!("voz:{}", a.voz)));
        let l = efectos::EFFECTS.iter().map(|(id, n)| Efecto { id: (*id).into(), nombre: (*n).into(), puesto: a.efectos.iter().any(|x| x == id) }).collect();
        poner(w.get_efectos(), l, |m| w.set_efectos(m));
        w.set_intensidad(a.intensidad);

        // sonidos
        let l: Vec<Sonido> = self.core.sonidos.lock().unwrap().iter()
            .map(|n| Sonido { nombre: n.into(), titulo: titulo(n).into(), tecla: tecla(&format!("sonido:{n}")), avance: -1.0 }).collect();
        if l.len() == self.sonidos.row_count() {
            for (i, mut s) in l.into_iter().enumerate() {
                let Some(ya) = self.sonidos.row_data(i) else { continue };
                if ya.nombre == s.nombre {
                    s.avance = ya.avance;
                }
                if ya != s {
                    self.sonidos.set_row_data(i, s);
                }
            }
        } else {
            self.sonidos.set_vec(l);
        }
        let uno = self.elegido.borrow();
        w.set_elegido(uno.as_str().into());
        w.set_elegido_tecla(tecla(&format!("sonido:{uno}")));
        w.set_elegido_volumen(a.volumenes.get(uno.as_str()).copied().unwrap_or(1.0));
        w.set_vol_sonidos(a.vol_sonidos);
        w.set_oir_sonidos(a.oir_sonidos);

        let k = &a.clics;
        w.set_clics(Clics {
            teclado: k.teclado, mouse: k.mouse, tipo_teclado: k.tipo_teclado as i32, tipo_mouse: k.tipo_mouse as i32, vol_teclado: k.vol_teclado,
            vol_mouse: k.vol_mouse, lados: k.lados, soltar: k.soltar, oir: k.oir,
        });

        // ajustes
        let d = self.disp.borrow();
        let lista = |todos: &[String], defecto: &str| textos([format!("El de Windows{}", if defecto.is_empty() { String::new() } else { format!(" ({defecto})") })].into_iter().chain(todos.iter().cloned()));
        let cual = |todos: &[String], n: &str| todos.iter().position(|x| x == n).map_or(0, |i| i as i32 + 1);
        w.set_mics(lista(&d.mics, &d.mic));
        w.set_salidas(lista(&d.salidas, &d.salida));
        w.set_mic_actual(cual(&d.mics, &a.mic));
        w.set_salida_actual(cual(&d.salidas, &a.auriculares));
        w.set_tecla_silencio(tecla("silencio"));
        w.set_tecla_cambio(tecla("voz"));
        w.set_tecla_parar(tecla("parar"));
        w.set_con_windows(a.con_windows);
        w.set_bandeja(a.bandeja);
    }
}

/// Cambia solo las filas distintas: rehacer la lista cortaría un clic a medio hacer.
fn poner<T: Clone + PartialEq + 'static>(ya: ModelRc<T>, l: Vec<T>, nuevo: impl FnOnce(ModelRc<T>)) {
    if ya.row_count() != l.len() {
        return nuevo(ModelRc::new(VecModel::from(l)));
    }
    for (i, v) in l.into_iter().enumerate() {
        if ya.row_data(i).as_ref() != Some(&v) {
            ya.set_row_data(i, v);
        }
    }
}

/// Para las capturas: abre una página concreta.
pub fn pagina(n: i32) {
    luego(move |ui| {
        ui.w.set_pagina(n % 10);
        if n % 10 == 4 {
            ui.leer_dispositivos();
        }
        if n >= 10 {
            ui.w.set_persona(true);
        }
    });
}
