//! Juegos instalados y lo que dejan atrás. Nunca cambia un archivo de un juego.
use crate::limpieza::{carpetas, pasar};
use crate::proceso::herramienta;
use crate::registro::{self, Raiz};
use crate::{equipo, Avance};
use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct Juego {
    pub nombre: String,
    pub tienda: &'static str,
    pub ruta: PathBuf,
}

#[derive(Clone, Debug)]
pub struct Viejo {
    pub nombre: String,
    pub nota: String,
    pub ruta: PathBuf,
    pub bytes: u64,
}

pub fn steam() -> Option<PathBuf> {
    let p = registro::texto(Raiz::Usuario, r"Software\Valve\Steam", "SteamPath").or_else(|| registro::texto(Raiz::Pc, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"))?;
    Some(PathBuf::from(p.replace('/', "\\"))).filter(|p| p.is_dir())
}

/// Los valores de una clave en los archivos de Steam: `"clave"  "valor"`.
fn vdf(texto: &str, clave: &str) -> Vec<String> {
    texto
        .lines()
        .filter_map(|l| {
            let p: Vec<&str> = l.trim().split('"').collect();
            (p.len() >= 5 && p[1].eq_ignore_ascii_case(clave)).then(|| p[3].replace(r"\\", r"\"))
        })
        .collect()
}

fn bibliotecas() -> Vec<PathBuf> {
    let Some(s) = steam() else { return vec![] };
    let t = fs::read_to_string(s.join(r"steamapps\libraryfolders.vdf")).unwrap_or_default();
    let mut vistas = HashSet::new();
    std::iter::once(s).chain(vdf(&t, "path").into_iter().map(PathBuf::from)).map(|p| p.join("steamapps")).filter(|p| p.is_dir() && vistas.insert(p.to_string_lossy().to_lowercase())).collect()
}

/// (nombre, carpeta) de cada juego de una biblioteca de Steam.
fn manifiestos(b: &Path) -> Vec<(String, String)> {
    fs::read_dir(b)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with("appmanifest_"))
        .filter_map(|e| {
            let t = fs::read_to_string(e.path()).ok()?;
            Some((vdf(&t, "name").into_iter().next()?, vdf(&t, "installdir").into_iter().next()?))
        })
        .collect()
}

pub fn instalados() -> Vec<Juego> {
    if cfg!(not(windows)) {
        return [("Undertale", "Steam"), ("Counter-Strike 2", "Steam"), ("Terraria", "Steam"), ("Fortnite", "Xbox")].map(|(n, t)| Juego { nombre: n.into(), tienda: t, ruta: "/tmp".into() }).into();
    }
    let mut v = vec![];
    for b in bibliotecas() {
        for (nombre, dir) in manifiestos(&b) {
            if nombre != "Steamworks Common Redistributables" {
                v.push(Juego { nombre, tienda: "Steam", ruta: b.join("common").join(dir) });
            }
        }
    }
    if let Some(d) = std::env::var_os("ProgramData") {
        for e in fs::read_dir(PathBuf::from(d).join(r"Epic\EpicGamesLauncher\Data\Manifests")).into_iter().flatten().flatten() {
            let Some(j) = fs::read(e.path()).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()) else { continue };
            if let (Some(n), Some(r)) = (j["DisplayName"].as_str(), j["InstallLocation"].as_str()) {
                v.push(Juego { nombre: n.into(), tienda: "Epic", ruta: r.into() });
            }
        }
    }
    for u in equipo::leer().unidades {
        for c in carpetas(&PathBuf::from(format!(r"{}\XboxGames", u.letra))) {
            let nombre = c.file_name().unwrap_or_default().to_string_lossy().into_owned();
            if nombre != "GameSave" && c.join("Content").is_dir() {
                v.push(Juego { nombre, tienda: "Xbox", ruta: c.join("Content") });
            }
        }
    }
    v.retain(|j| j.ruta.is_dir());
    v.sort_by_key(|j| j.nombre.to_lowercase());
    v
}

fn json(p: &Path) -> Option<serde_json::Value> {
    serde_json::from_slice(&fs::read(p).ok()?).ok()
}

/// Versiones de Minecraft que ningún perfil del launcher oficial usa.
pub fn minecraft(mc: &Path) -> Vec<PathBuf> {
    let perfiles: Vec<_> = ["launcher_profiles.json", "launcher_profiles_microsoft_store.json"].iter().filter_map(|n| json(&mc.join(n))).collect();
    let mut usadas: Vec<String> = perfiles
        .iter()
        .filter_map(|p| p["profiles"].as_object())
        .flat_map(|p| p.values())
        .filter_map(|p| p["lastVersionId"].as_str().map(String::from))
        .collect();
    if usadas.is_empty() {
        return vec![]; // sin perfiles no hay cómo saber cuáles se usan
    }
    let v = mc.join("versions");
    // "la última" es la que diga la lista del launcher
    match json(&v.join("version_manifest_v2.json")) {
        Some(m) => usadas.extend(["release", "snapshot"].iter().filter_map(|t| m["latest"][t].as_str().map(String::from))),
        None if usadas.iter().any(|u| u.starts_with("latest-")) => return vec![],
        None => {}
    }
    // Forge y Fabric se apoyan en otra versión
    let mut i = 0;
    while i < usadas.len() {
        if let Some(b) = json(&v.join(&usadas[i]).join(format!("{}.json", usadas[i]))).and_then(|j| j["inheritsFrom"].as_str().map(String::from)) {
            if !usadas.contains(&b) {
                usadas.push(b);
            }
        }
        i += 1;
    }
    carpetas(&v).into_iter().filter(|p| !usadas.iter().any(|u| p.file_name().is_some_and(|n| n.to_string_lossy() == u.as_str()))).collect()
}

/// Versiones de Roblox que ya fueron reemplazadas.
fn roblox(dir: &Path) -> Vec<PathBuf> {
    let uso = ["roblox-player", "roblox", "roblox-studio"].map(|k| registro::texto(Raiz::Usuario, &format!(r"Software\Classes\{k}\shell\open\command"), "").unwrap_or_default().to_lowercase()).join(" ");
    let mut viejas = vec![];
    for exe in ["RobloxPlayerBeta.exe", "RobloxStudioBeta.exe"] {
        let mut v: Vec<_> = carpetas(dir).into_iter().filter_map(|p| Some((fs::metadata(p.join(exe)).ok()?.modified().ok()?, p))).collect();
        v.sort();
        v.pop(); // la más nueva se queda
        viejas.extend(v.into_iter().map(|x| x.1).filter(|p| !uso.contains(&p.file_name().unwrap_or_default().to_string_lossy().to_lowercase())));
    }
    viejas
}

pub fn viejos(av: &Avance) -> Vec<Viejo> {
    if cfg!(not(windows)) {
        let f = |n: &str, t: &str, b| Viejo { nombre: n.into(), nota: t.into(), ruta: n.into(), bytes: b };
        return vec![
            f("Minecraft 1.16.5", "Ningún perfil del launcher la usa", 412_000_000),
            f("Roblox, versión anterior", "Ya hay una más nueva instalada", 386_000_000),
            f("Team Fortress 2", "Steam ya no lo tiene instalado. Puede traer mods tuyos", 3_120_000_000),
        ];
    }
    let mut v = vec![];
    if let Some(a) = std::env::var_os("APPDATA") {
        v.extend(minecraft(&PathBuf::from(a).join(".minecraft")).into_iter().map(|p| (format!("Minecraft {}", nombre(&p)), "Ningún perfil del launcher la usa".to_string(), p)));
    }
    if let Some(l) = std::env::var_os("LOCALAPPDATA") {
        v.extend(roblox(&PathBuf::from(l).join(r"Roblox\Versions")).into_iter().map(|p| ("Roblox, versión anterior".into(), "Ya hay una más nueva instalada".into(), p)));
    }
    for b in bibliotecas() {
        let hay: HashSet<String> = manifiestos(&b).into_iter().map(|m| m.1.to_lowercase()).collect();
        for p in carpetas(&b.join("common")) {
            let n = nombre(&p);
            if !hay.contains(&n.to_lowercase()) && !n.starts_with("Steam") {
                v.push((n, "Steam ya no lo tiene instalado. Puede traer mods o partidas tuyas".into(), p));
            }
        }
    }
    let mut v: Vec<_> = v.into_iter().map(|(nombre, nota, ruta)| Viejo { nombre, nota, bytes: pasar(&ruta, 0, false, av), ruta }).filter(|v| v.bytes > 0).collect();
    v.sort_by_key(|v| std::cmp::Reverse(v.bytes));
    v
}

fn nombre(p: &Path) -> String {
    p.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// A la papelera, por si era importante.
pub fn botar(v: &Viejo) -> Result<(), String> {
    #[cfg(windows)]
    trash::delete(&v.ruta).map_err(|e| format!("No se pudo mover {}: {e}", v.nombre))?;
    let _ = v;
    Ok(())
}

fn archivos(dir: &Path, v: &mut Vec<(PathBuf, u64)>) {
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        if let Ok(m) = e.metadata() {
            if m.is_file() {
                v.push((e.path(), m.len()));
            }
        }
    }
    for c in carpetas(dir) {
        archivos(&c, v);
    }
}

/// Lee el juego para que Windows lo deje en la RAM libre y cargue más rápido. Devuelve (leído, total).
pub fn precargar(j: &Juego, av: &Avance) -> Result<(u64, u64), String> {
    let mut v = vec![];
    archivos(&j.ruta, &mut v);
    let total: u64 = v.iter().map(|a| a.1).sum();
    if total == 0 {
        return Err("Windows no deja leer los archivos de este juego.".into());
    }
    // primero los archivos chicos: saltar entre ellos es lo que más le cuesta a un disco mecánico
    v.sort_by_key(|a| a.1);
    let tope = total.min(equipo::ram().1 * 6 / 10);
    let (mut leido, mut buf) = (0, vec![0; 1 << 20]);
    'todo: for (p, _) in v {
        let Ok(mut f) = fs::File::open(p) else { continue };
        while let Ok(n @ 1..) = f.read(&mut buf) {
            leido += n as u64;
            if av.parado() || leido >= tope {
                break 'todo;
            }
            if leido % (32 << 20) < n as u64 {
                (av.dice)(&format!("Cargando {} en la memoria", j.nombre), leido as f32 / tope as f32);
            }
        }
    }
    Ok((leido, total))
}

/// El optimizador de Windows: desfragmenta un disco mecánico y repasa un SSD.
pub fn ordenar(letra: &str, av: &Avance) -> Result<bool, String> {
    if cfg!(not(windows)) {
        return Ok(true);
    }
    let mut h = herramienta("defrag.exe").args([letra, "/O"]).stdout(std::process::Stdio::null()).spawn().map_err(|e| e.to_string())?;
    (av.dice)(&format!("Ordenando el disco {letra} Puede tardar horas; lo puedes detener cuando quieras"), -1.0);
    loop {
        if let Some(s) = h.try_wait().map_err(|e| e.to_string())? {
            return if s.success() { Ok(true) } else { Err(format!("Windows no pudo ordenar el disco {letra}")) };
        }
        if av.parado() {
            let _ = h.kill();
            let _ = h.wait();
            return Ok(false);
        }
        std::thread::sleep(Duration::from_millis(300));
    }
}

#[test]
fn versiones_de_minecraft() {
    let d = std::env::temp_dir().join(format!("fpsopt-mc-{}", std::process::id()));
    let v = d.join("versions");
    for n in ["1.16.5", "1.20.1", "fabric-1.20.1", "1.21"] {
        fs::create_dir_all(v.join(n)).unwrap();
    }
    assert!(minecraft(&d).is_empty()); // sin perfiles no se sabe
    fs::write(v.join("fabric-1.20.1/fabric-1.20.1.json"), r#"{"inheritsFrom":"1.20.1"}"#).unwrap();
    fs::write(d.join("launcher_profiles.json"), r#"{"profiles":{"a":{"lastVersionId":"fabric-1.20.1"},"b":{"lastVersionId":"latest-release"}}}"#).unwrap();
    assert!(minecraft(&d).is_empty()); // "la última" sin la lista: tampoco
    fs::write(v.join("version_manifest_v2.json"), r#"{"latest":{"release":"1.21","snapshot":"x"}}"#).unwrap();
    assert_eq!(minecraft(&d), [v.join("1.16.5")]);
    fs::remove_dir_all(d).unwrap();
}

#[test]
fn lee_steam() {
    assert_eq!(vdf("\t\"path\"\t\t\"D:\\\\Juegos\"\n\"otra\" \"x\"", "path"), [r"D:\Juegos"]);
}
