//! Pone y quita ajustes. Antes de tocar algo guarda cómo estaba, y al deshacer lo devuelve igual.
use crate::catalogo::{Ajuste, Extra, Reg, AJUSTES};
use crate::proceso::correr;
use crate::registro::{self, Dato, Raiz};
use crate::tarjeta;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;

const SERVICIOS: &str = r"SYSTEM\CurrentControlSet\Services";
const EQUILIBRADO: &str = "381b4222-f694-41f0-9685-ff5bb260df2e";
const ALTO: &str = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";
const MAXIMO: &str = "e9a42b02-d5df-448d-aa00-03f14749eb61";
const PROPIO: &str = "f95f0b71-3a2c-4c58-9d0e-6b1f0c7a5e21"; // copia nuestra, si el PC no trae el de alto rendimiento

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
struct Servicio {
    inicio: u32,
    retraso: bool,
    andando: bool,
}

/// Cómo estaba todo antes de un ajuste.
#[derive(Serialize, Deserialize, Default)]
struct Copia {
    valores: BTreeMap<String, Option<Dato>>,
    servicios: BTreeMap<String, Servicio>,
    extra: String,
}
type Copias = BTreeMap<String, Copia>;

fn archivo() -> PathBuf {
    std::env::var_os("FPSOPT_DATOS")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("ProgramData").map(|p| PathBuf::from(p).join("FPSOptimizer")))
        .unwrap_or_else(|| std::env::temp_dir().join("fpsoptimizer"))
        .join("respaldo.json")
}

fn copias() -> Result<Copias, String> {
    match std::fs::read(archivo()) {
        Ok(b) => serde_json::from_slice(&b).map_err(|e| format!("El respaldo está dañado ({}): {e}", archivo().display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Copias::new()),
        Err(e) => Err(format!("No se pudo leer el respaldo: {e}")),
    }
}

fn guardar(c: &Copias) -> Result<(), String> {
    let (a, tmp) = (archivo(), archivo().with_extension("tmp"));
    std::fs::create_dir_all(a.parent().unwrap())
        .and_then(|_| std::fs::write(&tmp, serde_json::to_vec_pretty(c).unwrap()))
        .and_then(|_| std::fs::rename(&tmp, &a))
        .map_err(|e| format!("No se pudo guardar el respaldo, así que no se cambió nada: {e}"))
}

fn clave(g: &Reg) -> String {
    format!("{:?}\\{}|{}", g.raiz, g.ruta, g.nombre)
}

// --- servicios

fn servicio(n: &str) -> Option<Servicio> {
    let k = format!(r"{SERVICIOS}\{n}");
    Some(Servicio {
        inicio: registro::numero(Raiz::Pc, &k, "Start")? as u32,
        retraso: registro::numero(Raiz::Pc, &k, "DelayedAutostart") == Some(1),
        andando: correr("sc.exe", &["query", n]).is_ok_and(|t| t.contains("RUNNING")),
    })
}

fn poner_servicio(n: &str, s: Servicio) -> Result<(), String> {
    let modo = match (s.inicio, s.retraso) {
        (2, true) => "delayed-auto",
        (2, false) => "auto",
        (3, _) => "demand",
        (4, _) => "disabled",
        _ => return Err(format!("El servicio {n} tiene un modo que no se toca")),
    };
    if cfg!(not(windows)) {
        let k = format!(r"{SERVICIOS}\{n}");
        return registro::escribir(Raiz::Pc, &k, "Start", &Dato::numero(s.inicio)).map_err(|e| e.to_string());
    }
    correr("sc.exe", &["config", n, "start=", modo]).map_err(|e| format!("Servicio {n}: {e}"))?;
    // que no quiera parar o partir ahora no es un fallo: el cambio vale al reiniciar
    let _ = correr("sc.exe", &[if s.andando { "start" } else { "stop" }, n]);
    Ok(())
}

// --- lo que no es un valor ni un servicio

fn plan() -> String {
    if cfg!(not(windows)) {
        return registro::texto(Raiz::Pc, "demo", "plan").unwrap_or(EQUILIBRADO.into());
    }
    let t = correr("powercfg.exe", &["/getactivescheme"]).unwrap_or_default();
    t.split_whitespace().find(|p| p.len() == 36 && p.matches('-').count() == 4).unwrap_or("").to_lowercase()
}

fn poner_plan(p: &str) -> Result<(), String> {
    if cfg!(not(windows)) {
        return registro::escribir(Raiz::Pc, "demo", "plan", &Dato::texto(p)).map_err(|e| e.to_string());
    }
    correr("powercfg.exe", &["/setactive", p]).map(drop)
}

fn hiberna() -> bool {
    registro::numero(Raiz::Pc, r"SYSTEM\CurrentControlSet\Control\Power", "HibernateEnabled").unwrap_or(0) != 0
}

fn hibernar(si: bool) -> Result<(), String> {
    if cfg!(not(windows)) {
        return registro::escribir(Raiz::Pc, r"SYSTEM\CurrentControlSet\Control\Power", "HibernateEnabled", &Dato::numero(si as u32)).map_err(|e| e.to_string());
    }
    correr("powercfg.exe", &["/hibernate", if si { "on" } else { "off" }]).map(drop)
}

// --- ajustes

/// Falso si en este PC no hay nada que cambiar (por ejemplo, no existe ninguno de sus servicios).
pub fn sirve(a: &Ajuste) -> bool {
    if let Extra::Nvidia(..) = a.extra {
        return tarjeta::hay_ajustes();
    }
    a.extra != Extra::No || !a.regs.is_empty() || a.servicios.iter().any(|s| servicio(s.0).is_some())
}

pub fn puesto(a: &Ajuste) -> bool {
    let regs = a.regs.iter().all(|g| match (registro::leer(g.raiz, g.ruta, g.nombre), g.pone.dato()) {
        (Ok(Some(hay)), Some(va)) => hay.igual(&va),
        (Ok(None), None) => true,
        _ => false,
    });
    let extra = || match a.extra {
        Extra::No => true,
        Extra::Energia => [ALTO, MAXIMO, PROPIO].contains(&plan().as_str()),
        Extra::Hibernar => !hiberna(),
        Extra::Nvidia(id, v) => tarjeta::leer_ajuste(id, false) == Some(v),
    };
    regs && a.servicios.iter().all(|s| registro::numero(Raiz::Pc, &format!(r"{SERVICIOS}\{}", s.0), "Start").is_none_or(|n| n == 4)) && extra()
}

pub fn poner(a: &Ajuste) -> Result<(), String> {
    if puesto(a) {
        return Ok(());
    }
    let mut todas = copias()?;
    // si ya hay copia es la original: no se pisa
    if !todas.contains_key(a.id) {
        let mut c = Copia::default();
        for g in a.regs {
            let hay = registro::leer(g.raiz, g.ruta, g.nombre).map_err(|e| format!("No se pudo leer {}: {e}", g.nombre))?;
            c.valores.insert(clave(g), hay);
        }
        for s in a.servicios {
            if let Some(v) = servicio(s.0) {
                c.servicios.insert(s.0.into(), v);
            }
        }
        c.extra = match a.extra {
            Extra::No => String::new(),
            Extra::Energia => plan(),
            Extra::Hibernar => hiberna().to_string(),
            Extra::Nvidia(id, _) => tarjeta::leer_ajuste(id, true).map(|v| v.to_string()).unwrap_or_default(),
        };
        todas.insert(a.id.into(), c);
        guardar(&todas)?;
    }
    let r = (|| {
        for g in a.regs {
            escribir(g, g.pone.dato())?;
        }
        for s in a.servicios {
            if let Some(v) = servicio(s.0).filter(|v| v.inicio != 4) {
                poner_servicio(s.0, Servicio { inicio: 4, andando: false, ..v })?;
            }
        }
        match a.extra {
            Extra::No => Ok(()),
            Extra::Energia => poner_plan(ALTO).or_else(|_| {
                let _ = correr("powercfg.exe", &["/duplicatescheme", ALTO, PROPIO]);
                poner_plan(PROPIO)
            }),
            Extra::Hibernar => hibernar(false),
            Extra::Nvidia(id, v) => tarjeta::poner_ajuste(id, Some(v)),
        }
    })();
    // a medias no se deja nada
    r.inspect_err(|_| drop(quitar(a)))
}

fn escribir(g: &Reg, d: Option<Dato>) -> Result<(), String> {
    match d {
        Some(d) => registro::escribir(g.raiz, g.ruta, g.nombre, &d),
        None => registro::borrar(g.raiz, g.ruta, g.nombre),
    }
    .map_err(|e| format!("Windows no dejó cambiar {}: {e}", g.nombre))
}

/// Deja todo como estaba antes del ajuste; si no lo puso este programa, como viene de fábrica.
pub fn quitar(a: &Ajuste) -> Result<(), String> {
    let mut todas = copias()?;
    let c = todas.get(a.id);
    let mut fallas = vec![];
    for g in a.regs {
        let antes = c.and_then(|c| c.valores.get(&clave(g)).cloned()).unwrap_or_else(|| g.fabrica.dato());
        fallas.extend(escribir(g, antes).err());
    }
    for (n, fabrica) in a.servicios {
        let Some(hoy) = servicio(n) else { continue };
        let antes = c.and_then(|c| c.servicios.get(*n).copied()).unwrap_or(Servicio { inicio: *fabrica, retraso: false, andando: *fabrica == 2 });
        if antes.inicio != hoy.inicio || antes.andando != hoy.andando {
            fallas.extend(poner_servicio(n, antes).err());
        }
    }
    fallas.extend(
        match a.extra {
            Extra::No => Ok(()),
            Extra::Energia => {
                let p = c.map(|c| c.extra.clone()).filter(|p| !p.is_empty()).unwrap_or(EQUILIBRADO.into());
                poner_plan(&p).or_else(|_| poner_plan(EQUILIBRADO)).inspect(|_| drop(correr("powercfg.exe", &["/delete", PROPIO])))
            }
            Extra::Hibernar => hibernar(c.is_none_or(|c| c.extra == "true")),
            Extra::Nvidia(id, _) => tarjeta::poner_ajuste(id, c.and_then(|c| c.extra.parse().ok())),
        }
        .err(),
    );
    if !fallas.is_empty() {
        return Err(fallas.join("\n"));
    }
    if todas.remove(a.id).is_some() {
        guardar(&todas)?;
    }
    Ok(())
}

/// Ajustes que puso este programa y se pueden devolver.
pub fn mios() -> Vec<&'static Ajuste> {
    let c = copias().unwrap_or_default();
    AJUSTES.iter().filter(|a| c.contains_key(a.id)).collect()
}

/// Lo que hay hoy en todo lo que tocan los ajustes, para comprobar que deshacer deja todo igual.
pub fn foto() -> String {
    let mut t = String::new();
    for a in AJUSTES {
        for g in a.regs {
            t += &format!("{} = {:?}\n", clave(g), registro::leer(g.raiz, g.ruta, g.nombre).ok().flatten());
        }
        for s in a.servicios {
            t += &format!("{} = {:?}\n", s.0, servicio(s.0).map(|s| (s.inicio, s.retraso)));
        }
    }
    t + &format!("plan {}\nhibernar {}\n", plan(), hiberna())
}
