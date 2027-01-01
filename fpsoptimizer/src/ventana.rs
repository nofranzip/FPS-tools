//! La ventana: une la interfaz (ui/) con el motor. Todo lo que demora corre en otro hilo.
use crate::ajustes as motor;
use crate::arranque::{self, Arranca};
use crate::catalogo::{self, AJUSTES};
use crate::equipo::{self, Equipo};
use crate::juegos::{self, Juego, Viejo};
use crate::limpieza::{self, Basura, BASURA};
use crate::programas::{self, App as Programa};
use crate::tarjeta::{self, Driver, Permite};
use crate::{proceso, tamano, Avance};
use slint::{ComponentHandle, Model, ModelRc, SharedString, VecModel};
use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::Arc;
use std::time::Duration;

slint::include_modules!();

thread_local!(static UI: RefCell<Option<Rc<Ui>>> = const { RefCell::new(None) });

fn luego(f: impl FnOnce(&Rc<Ui>) + Send + 'static) {
    let _ = slint::invoke_from_event_loop(move || {
        if let Some(ui) = UI.with_borrow(Clone::clone) {
            f(&ui);
        }
    });
}

/// Lee algo en otro hilo y lo pinta al terminar.
fn leer<R: Send + 'static>(lee: impl FnOnce() -> R + Send + 'static, pinta: impl FnOnce(&Rc<Ui>, R) + Send + 'static) {
    std::thread::spawn(move || {
        let r = lee();
        luego(move |ui| pinta(ui, r));
    });
}

type Respuesta = Box<dyn FnOnce(&Rc<Ui>, bool)>;

struct Ui {
    w: App,
    parar: Arc<AtomicBool>,
    equipo: RefCell<Equipo>,
    basura: Rc<VecModel<Cosa>>,
    basura_juegos: Rc<VecModel<Cosa>>,
    medidas: RefCell<Vec<u64>>,
    viejos: RefCell<Vec<Viejo>>,
    lista_viejos: Rc<VecModel<Cosa>>,
    instalados: RefCell<Vec<Juego>>,
    apps: RefCell<Vec<&'static Programa>>,
    lista_apps: Rc<VecModel<Cosa>>,
    arranque: RefCell<Vec<Arranca>>,
    driver: RefCell<Driver>,
    permite: RefCell<Permite>,
    puesto: Cell<tarjeta::Mando>, // cómo está la tarjeta, para saber qué cambió
    leyendo: Cell<bool>,
    responde: RefCell<Option<Respuesta>>,
    cuenta: Cell<u32>, // segundos para confirmar el cambio de la tarjeta
    vistas: Cell<u32>, // páginas ya cargadas
}

fn modelo<T: Clone + 'static>(v: impl IntoIterator<Item = T>) -> ModelRc<T> {
    ModelRc::new(VecModel::from_iter(v))
}

fn lista(juegos: bool) -> impl Iterator<Item = (usize, &'static Basura)> {
    BASURA.iter().enumerate().filter(move |b| b.1.juegos == juegos)
}

/// Lo que devolvió una lista de tareas: los errores, sin repetir.
fn fallas(v: Vec<Result<(), String>>) -> Option<String> {
    let mut e: Vec<String> = v.into_iter().filter_map(Result::err).collect();
    e.dedup();
    (!e.is_empty()).then(|| e.join("\n"))
}

pub fn correr(pagina: i32) -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new().backend_name("winit".into()).renderer_name("software".into()).select()?;
    let w = App::new()?;
    let ui = Rc::new(Ui {
        w, parar: Arc::default(), equipo: RefCell::default(), basura: Rc::default(), basura_juegos: Rc::default(), medidas: RefCell::new(vec![0; BASURA.len()]),
        viejos: RefCell::default(), lista_viejos: Rc::default(), instalados: RefCell::default(), apps: RefCell::default(), lista_apps: Rc::default(),
        arranque: RefCell::default(), driver: RefCell::default(), permite: RefCell::default(),
        puesto: Cell::new(tarjeta::Mando { energia: 0, nucleo: 0, memoria: 0, ventilador: 0 }), leyendo: Cell::new(false), responde: RefCell::default(),
        cuenta: Cell::new(0), vistas: Cell::new(0),
    });
    UI.set(Some(ui.clone()));
    ui.conectar();
    ui.w.show()?;
    let reloj = slint::Timer::default();
    reloj.start(slint::TimerMode::Repeated, Duration::from_secs(1), || {
        if let Some(ui) = UI.with_borrow(Clone::clone) {
            ui.tic();
        }
    });
    ui.abrir(pagina);
    slint::run_event_loop()?;
    ui.parar.store(true, Relaxed);
    UI.set(None);
    Ok(())
}

impl Ui {
    fn conectar(self: &Rc<Self>) {
        let w = &self.w;
        w.set_version(env!("CARGO_PKG_VERSION").into());
        for (juegos, m) in [(false, &self.basura), (true, &self.basura_juegos)] {
            m.set_vec(lista(juegos).map(|(_, b)| Cosa { nombre: b.nombre.into(), nota: b.nota.into(), valor: "…".into(), marcada: b.recomendada }).collect::<Vec<_>>());
        }
        w.set_basura(self.basura.clone().into());
        w.set_basura_juegos(self.basura_juegos.clone().into());
        w.set_viejos(self.lista_viejos.clone().into());
        w.set_apps(self.lista_apps.clone().into());
        macro_rules! con {
            ($m:ident ( $($a:ident),* ) $b:expr) => {{
                let debil = Rc::downgrade(self);
                #[allow(clippy::redundant_closure_call)]
                w.$m(move |$($a),*| if let Some(ui) = debil.upgrade() { ($b)(&ui) });
            }};
        }
        con!(on_abrir(n) |ui: &Rc<Ui>| ui.abrir(n));
        con!(on_hacer(que) |ui: &Rc<Ui>| ui.hacer(&que));
        con!(on_parar() |ui: &Rc<Ui>| ui.parar.store(true, Relaxed));
        con!(on_marcar(donde, i, si) |ui: &Rc<Ui>| ui.marcar(&donde, i as usize, si));
        con!(on_ajustar(id, si) |ui: &Rc<Ui>| ui.ajustar(&id, si));
        con!(on_arrancar(i, si) |ui: &Rc<Ui>| ui.arrancar(i as usize, si));
        con!(on_jugar(i) |ui: &Rc<Ui>| ui.precargar(i as usize));
        con!(on_ordenar(i) |ui: &Rc<Ui>| ui.ordenar(i as usize));
        con!(on_mover(que, v) |ui: &Rc<Ui>| ui.mover(&que, v));
        con!(on_contestar(si) |ui: &Rc<Ui>| ui.contestar(si));

        leer(equipo::leer, |ui, e| {
            ui.pintar_equipo(&e);
            let (gpu, w11) = (e.gpu_windows.clone(), e.windows.contains("Windows 11"));
            *ui.equipo.borrow_mut() = e;
            ui.ver_ajustes();
            leer(move || tarjeta::driver(&gpu, w11), |ui, d| ui.pintar_driver(d));
        });
        self.medir();
    }

    // --- páginas

    fn abrir(self: &Rc<Self>, n: i32) {
        self.w.set_pagina(n);
        let primera = self.vistas.get() >> n & 1 == 0;
        self.vistas.set(self.vistas.get() | 1 << n);
        match n {
            1 if primera => {
                leer(juegos::instalados, |ui, v| {
                    ui.w.set_instalados(modelo(v.iter().map(|j| Cosa { nombre: j.nombre.as_str().into(), nota: j.tienda.into(), ..Default::default() })));
                    *ui.instalados.borrow_mut() = v;
                });
                self.buscar_viejos();
            }
            2 if primera => leer(|| (tarjeta::permite(), tarjeta::mando(), tarjeta::estado()), |ui, (p, m, e)| {
                ui.puesto.set(m);
                *ui.permite.borrow_mut() = p;
                ui.pintar_mando(m);
                ui.pintar_estado(e);
            }),
            5 if primera => self.buscar_apps(),
            6 => self.ver_arranque(),
            _ => {}
        }
    }

    fn tic(self: &Rc<Self>) {
        let c = self.cuenta.get();
        if c > 0 {
            self.cuenta.set(c - 1);
            self.w.set_aviso_texto(format!("Si ves rayas, parpadeos o la imagen se congela, no hagas nada: en {} segundos vuelve sola a como estaba.", c - 1).into());
            if c == 1 {
                self.contestar(false);
            }
        }
        if self.w.get_pagina() == 2 && !self.leyendo.get() && self.vistas.get() & 4 != 0 && self.w.get_tarjeta().control && !self.w.window().is_minimized() {
            self.leyendo.set(true);
            leer(tarjeta::estado, |ui, e| {
                ui.leyendo.set(false);
                ui.pintar_estado(e);
            });
        }
        if self.w.get_pagina() == 0 && !self.w.window().is_minimized() {
            self.pintar_ram(equipo::ram());
        }
    }

    fn pintar_ram(&self, (total, libre): (u64, u64)) {
        let gb = |b: u64| format!("{:.1}", b as f64 / (1u64 << 30) as f64).replace('.', ",");
        self.w.set_ram(format!("{} GB en uso de {} GB", gb(total - libre.min(total)), gb(total)).into());
        self.w.set_ram_parte((total - libre.min(total)) as f32 / total.max(1) as f32);
    }

    fn pintar_equipo(&self, e: &Equipo) {
        self.w.set_windows(e.windows.as_str().into());
        self.w.set_cpu(e.cpu.as_str().into());
        self.w.set_gpu(e.gpu.as_str().into());
        self.pintar_ram((e.ram, e.ram_libre));
        self.w.set_discos(modelo(e.unidades.iter().map(|u| Disco {
            letra: u.letra.as_str().into(),
            texto: format!("{} libres de {}", tamano(u.libre), tamano(u.total)).into(),
            tipo: if u.mecanico { "mecánico" } else { "SSD" }.into(),
            lleno: (u.total - u.libre.min(u.total)) as f32 / u.total.max(1) as f32,
        })));
        let (n, t) = e.texturas();
        self.w.set_texturas(n.into());
        self.w.set_texturas_nota(t.into());
    }

    // --- ajustes

    fn ver_ajustes(self: &Rc<Self>) {
        let e = self.equipo.borrow().clone();
        leer(
            move || {
                let hay: Vec<_> = AJUSTES.iter().filter(|a| motor::sirve(a)).map(|a| (a, motor::puesto(a))).collect();
                (e, hay, motor::mios())
            },
            |ui, (e, hay, mios)| {
                let pinta = |nvidia: bool| {
                    let mut grupo = "";
                    modelo(hay.iter().filter(|(a, _)| (a.grupo == catalogo::NVIDIA) == nvidia).map(|(a, puesto)| {
                        let nuevo = if a.grupo == grupo { "" } else { a.grupo };
                        grupo = a.grupo;
                        let marca = if a.recomendado(&e) { "Recomendado" } else if a.id == "buscador" && e.principal().mecanico { "Bueno para tu disco" } else { "" };
                        Ajuste { id: a.id.into(), grupo: nuevo.into(), nombre: a.nombre.into(), nota: a.nota.into(), ojo: a.ojo.into(), marca: marca.into(), puesto: *puesto }
                    }).collect::<Vec<_>>())
                };
                ui.w.set_ajustes(pinta(false));
                ui.w.set_ajustes_nvidia(pinta(true));
                ui.w.set_faltan(hay.iter().filter(|(a, p)| !p && a.recomendado(&e)).count() as i32);
                ui.w.set_mios(modelo(mios.iter().map(|a| SharedString::from(a.nombre))));
            },
        );
    }

    fn ajustar(self: &Rc<Self>, id: &str, si: bool) {
        let Some(a) = AJUSTES.iter().find(|a| a.id == id) else { return };
        self.trabajar(
            a.nombre, false,
            move |_| if si { motor::poner(a) } else { motor::quitar(a) },
            move |ui, r| {
                ui.ver_ajustes();
                if let Err(e) = r {
                    ui.decir("No se pudo cambiar", &e);
                }
            },
        );
    }

    fn arrancar(self: &Rc<Self>, i: usize, si: bool) {
        let Some(a) = self.arranque.borrow().get(i).cloned() else { return };
        if let Err(e) = arranque::cambiar(&a, si) {
            self.decir("No se pudo cambiar", &e);
        }
        self.ver_arranque();
    }

    fn ver_arranque(&self) {
        let v = arranque::leer();
        self.w.set_arranque(modelo(v.iter().map(|a| Cosa { nombre: a.nombre.trim_end_matches(".lnk").into(), nota: a.orden.as_str().into(), marcada: a.activo, ..Default::default() })));
        *self.arranque.borrow_mut() = v;
    }

    // --- basura

    fn medir(self: &Rc<Self>) {
        self.w.set_midiendo(true);
        let parar = self.parar.clone();
        std::thread::spawn(move || {
            let av = Avance { parar: &parar, dice: &|_, _| {} };
            for (i, b) in BASURA.iter().enumerate() {
                let n = limpieza::medir(b, &av);
                luego(move |ui| {
                    ui.medidas.borrow_mut()[i] = n;
                    ui.pintar_basura();
                });
            }
            luego(|ui| {
                ui.w.set_midiendo(false);
                ui.pintar_basura();
            });
        });
    }

    fn pintar_basura(&self) {
        let m = self.medidas.borrow();
        let mut marcada = 0;
        for (juegos, l) in [(false, &self.basura), (true, &self.basura_juegos)] {
            for (fila, (i, _)) in lista(juegos).enumerate() {
                let mut c = l.row_data(fila).unwrap();
                c.valor = tamano(m[i]).into();
                marcada += if c.marcada && !juegos { m[i] } else { 0 };
                l.set_row_data(fila, c);
            }
        }
        self.w.set_basura_marcada(tamano(marcada).into());
        self.w.set_basura_facil(tamano(BASURA.iter().zip(m.iter()).filter(|(b, _)| b.recomendada).map(|(_, n)| n).sum()).into());
    }

    fn marcar(&self, donde: &str, i: usize, si: bool) {
        let l = match donde {
            "basura" => &self.basura,
            "juegos" => &self.basura_juegos,
            "viejos" => &self.lista_viejos,
            _ => &self.lista_apps,
        };
        if let Some(c) = l.row_data(i) {
            l.set_row_data(i, Cosa { marcada: si, ..c });
        }
        self.pintar_basura();
    }

    fn marcadas(l: &VecModel<Cosa>) -> Vec<usize> {
        l.iter().enumerate().filter(|c| c.1.marcada).map(|c| c.0).collect()
    }

    fn limpiar(self: &Rc<Self>, juegos: bool) {
        let si = Self::marcadas(if juegos { &self.basura_juegos } else { &self.basura });
        let v: Vec<_> = lista(juegos).enumerate().filter(|(f, _)| si.contains(f)).map(|(_, (_, b))| b).collect();
        if v.is_empty() {
            return self.decir("No marcaste nada", "Marca al menos una fila de la lista.");
        }
        self.trabajar("Limpiando", true, move |av| limpiar(&v, av), |ui, n| {
            ui.medir();
            ui.decir(&format!("Se liberaron {}", tamano(n)), "Lo que estaba en uso se dejó como estaba.");
        });
    }

    fn buscar_viejos(self: &Rc<Self>) {
        self.w.set_buscando_viejos(true);
        let parar = self.parar.clone();
        leer(move || juegos::viejos(&Avance { parar: &parar, dice: &|_, _| {} }), |ui, v| {
            ui.w.set_buscando_viejos(false);
            ui.lista_viejos.set_vec(v.iter().map(|v| Cosa { nombre: v.nombre.as_str().into(), nota: v.nota.as_str().into(), valor: tamano(v.bytes).into(), marcada: false }).collect::<Vec<_>>());
            *ui.viejos.borrow_mut() = v;
        });
    }

    fn precargar(self: &Rc<Self>, i: usize) {
        let Some(j) = self.instalados.borrow().get(i).cloned() else { return };
        self.trabajar("Leyendo el juego", true, move |av| (juegos::precargar(&j, av), j), |ui, (r, j)| match r {
            Ok((n, total)) if n >= total => ui.decir(&format!("{} está listo", j.nombre), "Entró completo en la memoria. Ábrelo ahora."),
            Ok((n, total)) => ui.decir(&format!("{} está listo", j.nombre), &format!("Entraron {} de {} en la memoria libre. Ábrelo ahora.", tamano(n), tamano(total))),
            Err(e) => ui.decir("No se pudo precargar", &e),
        });
    }

    fn ordenar(self: &Rc<Self>, i: usize) {
        let Some(u) = self.equipo.borrow().unidades.get(i).cloned() else { return };
        self.trabajar("Ordenando el disco", true, move |av| juegos::ordenar(&u.letra, av), |ui, r| match r {
            Ok(true) => ui.decir("Disco ordenado", "Ya puedes seguir usando el PC normalmente."),
            Ok(false) => ui.decir("Se detuvo", "Lo que alcanzó a ordenar queda hecho."),
            Err(e) => ui.decir("No se pudo ordenar", &e),
        });
    }

    fn buscar_apps(self: &Rc<Self>) {
        self.w.set_buscando_apps(true);
        leer(|| (programas::instalados(), programas::hay_edge(), programas::hay_onedrive()), |ui, (apps, edge, nube)| {
            ui.w.set_buscando_apps(false);
            ui.w.set_hay_edge(edge);
            ui.w.set_hay_onedrive(nube);
            match apps {
                Ok(v) => {
                    ui.lista_apps.set_vec(v.iter().map(|a| Cosa { nombre: a.nombre.into(), nota: a.nota.into(), marcada: a.sobra, ..Default::default() }).collect::<Vec<_>>());
                    *ui.apps.borrow_mut() = v;
                }
                Err(e) => ui.decir("No se pudo leer la lista de apps", &e),
            }
        });
    }

    // --- tarjeta de video

    fn pintar_driver(&self, d: Result<Driver, String>) {
        let w = &self.w;
        w.set_driver_hay(true);
        let d = match d {
            Ok(d) => d,
            Err(e) => {
                w.set_driver_texto(format!("No se pudo revisar si hay uno nuevo. {e}").into());
                return;
            }
        };
        let t = if d.nuevo.is_empty() {
            format!("Tienes la versión {}. Este programa solo avisa de versiones nuevas para NVIDIA.", d.puesto)
        } else if d.falta() {
            format!("Tienes el {} y NVIDIA ya publicó el {}.{}", d.puesto, d.nuevo, if d.solo_seguridad { " Es de seguridad: conviene ponerlo, pero no trae más FPS." } else { "" })
        } else {
            format!("Tienes el {}, el más nuevo para tu tarjeta.", d.puesto)
        };
        w.set_driver_texto(t.into());
        w.set_driver_falta(d.falta());
        w.set_driver_directo(d.falta() && !d.archivo.is_empty());
        *self.driver.borrow_mut() = d;
    }

    fn pintar_estado(&self, e: Option<tarjeta::Estado>) {
        let p = self.permite.borrow();
        let (a, f, b) = p.energia.unwrap_or_default();
        let w = |mw: u32| mw as f32 / 1000.0;
        let control = e.is_some();
        let e = e.unwrap_or_default();
        self.w.set_tarjeta(Tarjeta {
            nvidia: tarjeta::es_nvidia(&self.equipo.borrow().gpu), control, temperatura: e.temperatura as i32, uso: e.uso as i32, nucleo: e.nucleo as i32, memoria: e.memoria as i32,
            energia: w(e.energia).round() as i32, ventilador: e.ventilador.map_or("-".into(), |v| format!("{v} %")).into(),
            vram: format!("{} en uso de {}", tamano(e.vram_usada), tamano(e.vram)).into(), vram_parte: e.vram_usada as f32 / e.vram.max(1) as f32,
            con_energia: p.energia.is_some(), energia_min: w(a), energia_max: w(b), energia_fabrica: w(f),
            con_nucleo: p.nucleo.is_some(), con_memoria: p.memoria.is_some(), con_ventilador: p.ventilador,
        });
    }

    fn pintar_mando(&self, m: tarjeta::Mando) {
        self.w.set_mando(Mando { energia: m.energia as f32 / 1000.0, nucleo: m.nucleo as f32, memoria: m.memoria as f32, ventilador: m.ventilador as f32 });
        self.w.set_mando_cambio(false);
    }

    fn mover(&self, que: &str, v: f32) {
        let mut m = self.w.get_mando();
        match que {
            "energia" => m.energia = v.round(),
            "ventilador" => m.ventilador = if v < 50.0 { 0.0 } else { v.round() },
            "nucleo" => m.nucleo = (v / 5.0).round() * 5.0,
            _ => m.memoria = (v / 25.0).round() * 25.0,
        }
        self.w.set_mando(m);
        self.w.set_mando_cambio(true);
    }

    fn mandar(self: &Rc<Self>, m: tarjeta::Mando) {
        let antes = self.puesto.get();
        let m = m.seguro(&self.permite.borrow());
        let confirmar = m.nucleo > antes.nucleo || m.memoria > antes.memoria;
        self.trabajar("Cambiando la tarjeta de video", false, move |_| {
            let r = tarjeta::aplicar(antes, m);
            if r.is_err() {
                // a medias no se deja
                let _ = tarjeta::aplicar(tarjeta::mando(), antes);
            }
            (r, tarjeta::mando())
        }, move |ui, (r, hoy)| {
            ui.puesto.set(hoy);
            ui.pintar_mando(hoy);
            match r {
                Err(e) => ui.decir("No se pudo cambiar", &e),
                Ok(()) if confirmar => {
                    ui.preguntar("¿La pantalla se ve bien?", "", "Sí, dejarlo así", "Volver atrás", move |ui, si| {
                        ui.cuenta.set(0);
                        if !si {
                            ui.mandar(antes);
                        }
                    });
                    ui.cuenta.set(16);
                    ui.tic();
                }
                Ok(()) => {}
            }
        });
    }

    // --- botones

    fn hacer(self: &Rc<Self>, que: &str) {
        let fabrica = tarjeta::Mando { energia: self.permite.borrow().energia.map_or(0, |e| e.1), nucleo: 0, memoria: 0, ventilador: 0 };
        match que {
            "optimizar" => self.preguntar(
                "¿Optimizar ahora?",
                "Se intenta crear un punto de restauración, se borra la basura segura y se ponen los ajustes recomendados. Con un disco mecánico puede tardar varios minutos.",
                "Optimizar", "Cancelar", |ui, si| if si { ui.optimizar(true) },
            ),
            "recomendados" => self.optimizar(false),
            "medir" => self.medir(),
            "limpiar" => self.limpiar(false),
            "limpiar-juegos" => self.limpiar(true),
            "profunda" => self.preguntar(
                "¿Hacer la limpieza profunda?", "No apagues el PC mientras trabaja. Después ya no podrás desinstalar las actualizaciones de Windows que tienes puestas.", "Empezar", "Cancelar",
                |ui, si| if si {
                    ui.trabajar("Limpieza profunda de Windows. No apagues el PC", false, |_| limpieza::profunda(), |ui, r| match r {
                        Ok(()) => ui.decir("Limpieza profunda lista", "Windows quitó las piezas viejas que ya no usaba."),
                        Err(e) => ui.decir("Windows no pudo terminar", &e),
                    })
                },
            ),
            "botar" => {
                let si = Self::marcadas(&self.lista_viejos);
                let v: Vec<Viejo> = self.viejos.borrow().iter().enumerate().filter(|(i, _)| si.contains(i)).map(|x| x.1.clone()).collect();
                if v.is_empty() {
                    return self.decir("No marcaste nada", "Marca al menos una fila de la lista.");
                }
                self.preguntar("¿Mandar esto a la papelera?", &v.iter().map(|v| v.nombre.as_str()).collect::<Vec<_>>().join("\n"), "Mandar a la papelera", "Cancelar", |ui, si| if si {
                    ui.trabajar("Moviendo a la papelera", false, move |_| fallas(v.iter().map(juegos::botar).collect()), |ui, e| {
                        ui.buscar_viejos();
                        ui.medir();
                        match e {
                            Some(e) => ui.decir("Algo no se pudo mover", &e),
                            None => ui.decir("Listo", "Está en la papelera. Cuando estés seguro, vacíala en Limpieza para recuperar el espacio."),
                        }
                    })
                });
            }
            "quitar-apps" => {
                let si = Self::marcadas(&self.lista_apps);
                let v: Vec<_> = self.apps.borrow().iter().enumerate().filter(|(i, _)| si.contains(i)).map(|x| *x.1).collect();
                if v.is_empty() {
                    return self.decir("No marcaste nada", "Marca al menos una app de la lista.");
                }
                self.preguntar(&format!("¿Quitar {} {}?", v.len(), if v.len() == 1 { "app" } else { "apps" }), &format!("{}.", v.iter().map(|a| a.nombre).collect::<Vec<_>>().join(", ")), "Quitar", "Cancelar", |ui, si| if si {
                    ui.trabajar("Quitando apps", true, move |av| {
                        let mut r = vec![];
                        for (i, a) in v.iter().enumerate() {
                            if av.parado() {
                                break;
                            }
                            (av.dice)(&format!("Quitando {}", a.nombre), i as f32 / v.len() as f32);
                            r.push(programas::quitar(a));
                        }
                        fallas(r)
                    }, |ui, e| {
                        ui.buscar_apps();
                        match e {
                            Some(e) => ui.decir("Algunas no se pudieron quitar", &e),
                            None => ui.decir("Apps quitadas", "Si quieres alguna de vuelta, búscala en Microsoft Store."),
                        }
                    })
                });
            }
            "edge" => match programas::otro_navegador() {
                None => self.decir("Primero instala otro navegador", "Edge es el único que tienes. Si lo quitas te quedas sin cómo entrar a internet. Instala Brave, Firefox u otro y vuelve."),
                Some(n) => self.preguntar("¿Quitar Microsoft Edge?", &format!("Te queda {n} para navegar. Las apps que usan WebView2 siguen funcionando."), "Quitar Edge", "Cancelar", |ui, si| if si {
                    ui.trabajar("Quitando Edge", false, |_| programas::quitar_edge(), |ui, r| {
                        ui.buscar_apps();
                        match r {
                            Ok(()) => ui.decir("Edge ya no está", "Si lo necesitas, puedes reinstalarlo desde esta misma página."),
                            Err(e) => ui.decir("No se pudo quitar Edge", &e),
                        }
                    })
                }),
            },
            "edge-vuelve" => proceso::abrir("https://www.microsoft.com/edge/download"),
            "onedrive" if programas::carpetas_en_onedrive() => self.decir(
                "Tus carpetas están dentro de OneDrive",
                "Tu Escritorio, Documentos o Imágenes se guardan en OneDrive. Abre OneDrive, entra a Configuración, Sincronización y copia de seguridad, y deja de respaldar esas carpetas. Después vuelve.",
            ),
            "onedrive" => self.preguntar("¿Quitar OneDrive?", "Los archivos que solo estén en la nube ya no se verán en el PC. Siguen en onedrive.com.", "Quitar OneDrive", "Cancelar", |ui, si| if si {
                ui.trabajar("Quitando OneDrive", false, |_| programas::quitar_onedrive(), |ui, r| {
                    ui.buscar_apps();
                    match r {
                        Ok(()) => ui.decir("OneDrive ya no está", "Tu carpeta de OneDrive se dejó en el PC con lo que ya estaba descargado."),
                        Err(e) => ui.decir("No se pudo quitar OneDrive", &e),
                    }
                })
            }),
            "deshacer" => self.preguntar("¿Deshacer todos los ajustes?", "Tu PC vuelve a como estaba antes de cada ajuste.", "Deshacer todos", "Cancelar", |ui, si| if si {
                ui.trabajar("Deshaciendo", false, |_| fallas(motor::mios().into_iter().map(motor::quitar).collect()), |ui, e| {
                    ui.ver_ajustes();
                    match e {
                        Some(e) => ui.decir("Algunos no se pudieron deshacer", &e),
                        None => ui.reiniciar("Todo volvió a como estaba"),
                    }
                })
            }),
            "punto" => self.trabajar("Creando el punto de restauración", false, |_| proceso::punto_de_restauracion(), |ui, r| match r {
                Ok(()) => ui.decir("Punto de restauración creado", "Se llama FPS Optimizer."),
                Err(e) => ui.decir("Windows no pudo crearlo", &format!("Lo más común es que la protección del sistema esté apagada. Se prende buscando «Crear un punto de restauración» en el menú Inicio.\n\n{e}")),
            }),
            "restaurar" => proceso::abrir(&proceso::windows().join(r"System32\rstrui.exe").to_string_lossy()),
            "driver" => {
                let p = self.driver.borrow().pagina.clone();
                let gpu = self.equipo.borrow().gpu.to_uppercase();
                proceso::abrir(if !p.is_empty() {
                    &p
                } else if gpu.contains("AMD") || gpu.contains("RADEON") {
                    "https://www.amd.com/es/support/download/drivers.html"
                } else if gpu.contains("INTEL") {
                    "https://www.intel.la/content/www/xl/es/support/detect.html"
                } else {
                    "https://www.nvidia.com/es-la/drivers/"
                });
            }
            "actualizar" => {
                let d = self.driver.borrow().clone();
                self.preguntar(
                    &format!("¿Instalar el driver {}?", d.nuevo),
                    &format!("Se bajan {} desde NVIDIA y se instala solo. Cierra los juegos y guarda lo que tengas abierto: la pantalla puede quedarse negra unos segundos. Lo que cambiaste en velocidad y energía vuelve a lo normal.", tamano(d.peso)),
                    "Actualizar", "Cancelar", move |ui, si| if si { ui.actualizar(d) },
                );
            }
            "panel" => {
                if !tarjeta::abrir_panel() {
                    self.decir("No tienes el panel de NVIDIA", "Viene con el driver. También puedes instalar NVIDIA App desde la página de NVIDIA.");
                }
            }
            "avanzado" => self.w.set_avanzado(!self.w.get_avanzado()),
            "modo-fabrica" => self.mandar(fabrica),
            "modo-fresca" => self.mandar(tarjeta::Mando { energia: fabrica.energia / 10 * 8, ..fabrica }),
            "modo-maxima" => self.mandar(tarjeta::Mando { energia: u32::MAX / 2, ..fabrica }),
            "aplicar" => {
                let m = self.w.get_mando();
                self.mandar(tarjeta::Mando { energia: (m.energia * 1000.0) as u32, nucleo: m.nucleo as i32, memoria: m.memoria as i32, ventilador: m.ventilador as u32 });
            }
            _ => {}
        }
    }

    fn actualizar(self: &Rc<Self>, d: Driver) {
        let gpu = self.equipo.borrow().gpu_windows.clone();
        self.trabajar("Preparando la descarga", true, move |av| (tarjeta::actualizar(&gpu, &d, av), d), |ui, (r, d)| match r {
            Ok(tarjeta::Puesta::Lista) => {
                ui.pintar_driver(Ok(Driver { puesto: d.nuevo.clone(), ..d.clone() }));
                ui.reiniciar(&format!("Ya tienes el driver {}.", d.nuevo));
            }
            Ok(tarjeta::Puesta::Detenida) => ui.decir("Se detuvo", "No se instaló nada. Tu driver sigue igual."),
            Ok(tarjeta::Puesta::SinCambio(exe)) => ui.preguntar(
                "El driver no cambió", "El instalador de NVIDIA terminó, pero Windows sigue con el de antes. Puedes abrirlo con su ventana para ver qué le falta.", "Abrir instalador", "Ahora no",
                move |ui, si| if si {
                    if let Err(e) = std::process::Command::new(exe).spawn() {
                        ui.decir("No se pudo abrir", &e.to_string());
                    }
                },
            ),
            Err(e) => ui.decir("No se pudo actualizar", &e),
        });
    }

    fn optimizar(self: &Rc<Self>, todo: bool) {
        let e = self.equipo.borrow().clone();
        self.trabajar("Optimizando", true, move |av| {
            let (mut notas, mut libre) = (vec![], 0);
            if todo {
                (av.dice)("Creando un punto de restauración", 0.02);
                if proceso::punto_de_restauracion().is_err() {
                    notas.push("Windows no pudo crear el punto de restauración, pero el respaldo propio de los ajustes sí quedó hecho.".to_string());
                }
                if !av.parado() {
                    libre = limpiar(&BASURA.iter().filter(|b| b.recomendada).collect::<Vec<_>>(), av);
                }
            }
            let v: Vec<_> = AJUSTES.iter().filter(|a| a.recomendado(&e) && motor::sirve(a) && !motor::puesto(a)).collect();
            let mut puestos = 0;
            for (i, a) in v.iter().enumerate() {
                if av.parado() {
                    notas.push("Lo detuviste antes de terminar.".into());
                    break;
                }
                (av.dice)(a.nombre, i as f32 / v.len() as f32);
                match motor::poner(a) {
                    Ok(()) => puestos += 1,
                    Err(e) => notas.push(format!("{}: {e}", a.nombre)),
                }
            }
            (libre, puestos, notas)
        }, move |ui, (libre, puestos, notas)| {
            ui.ver_ajustes();
            if todo {
                ui.medir();
            }
            let mut t = match (todo, puestos) {
                (true, 1) => format!("Se liberaron {} y se puso 1 ajuste.", tamano(libre)),
                (true, n) => format!("Se liberaron {} y se pusieron {n} ajustes.", tamano(libre)),
                (false, 1) => "Se puso 1 ajuste.".into(),
                (false, n) => format!("Se pusieron {n} ajustes."),
            };
            for n in notas {
                t += &format!("\n\n{n}");
            }
            if puestos > 0 { ui.reiniciar(&t) } else { ui.decir("Listo", &t) }
        });
    }

    // --- avisos y trabajos

    fn preguntar(&self, titulo: &str, texto: &str, si: &str, no: &str, f: impl FnOnce(&Rc<Ui>, bool) + 'static) {
        let w = &self.w;
        w.set_aviso_titulo(titulo.into());
        w.set_aviso_texto(texto.into());
        w.set_aviso_si(si.into());
        w.set_aviso_no(no.into());
        *self.responde.borrow_mut() = Some(Box::new(f));
        w.set_aviso(true);
    }

    fn decir(&self, titulo: &str, texto: &str) {
        self.preguntar(titulo, texto, "Entendido", "", |_, _| {});
    }

    fn reiniciar(&self, texto: &str) {
        self.preguntar("Listo. Reinicia para terminar", &format!("{texto}\n\nAlgunos cambios se notan al reiniciar. Guarda lo que tengas abierto antes."), "Reiniciar ahora", "Después", |ui, si| if si {
            if let Err(e) = proceso::correr("shutdown.exe", &["/r", "/t", "5"]) {
                ui.decir("No se pudo reiniciar", &e);
            }
        });
    }

    fn contestar(self: &Rc<Self>, si: bool) {
        self.w.set_aviso(false);
        let f = self.responde.borrow_mut().take();
        if let Some(f) = f {
            f(self, si);
        }
    }

    /// Un trabajo a la vez, con su barra abajo.
    fn trabajar<R: Send + 'static>(self: &Rc<Self>, que: &str, parable: bool, f: impl FnOnce(&Avance) -> R + Send + 'static, fin: impl FnOnce(&Rc<Ui>, R) + Send + 'static) {
        if self.w.get_ocupado() {
            return;
        }
        self.parar.store(false, Relaxed);
        self.w.set_haciendo(que.into());
        self.w.set_parte(-1.0);
        self.w.set_se_puede_parar(parable);
        self.w.set_ocupado(true);
        let parar = self.parar.clone();
        leer(
            move || {
                let dice = |t: &str, p: f32| {
                    let t = SharedString::from(t);
                    luego(move |ui| {
                        ui.w.set_haciendo(t);
                        ui.w.set_parte(p);
                        if p == crate::SIN_PARAR {
                            ui.w.set_se_puede_parar(false);
                        }
                    });
                };
                f(&Avance { parar: &parar, dice: &dice })
            },
            move |ui, r| {
                ui.w.set_ocupado(false);
                fin(ui, r);
            },
        );
    }
}

fn limpiar(v: &[&'static Basura], av: &Avance) -> u64 {
    let mut n = 0;
    for (i, b) in v.iter().enumerate() {
        if av.parado() {
            break;
        }
        (av.dice)(&format!("Limpiando: {}", b.nombre), i as f32 / v.len() as f32);
        n += limpieza::limpiar(b, av);
    }
    n
}
