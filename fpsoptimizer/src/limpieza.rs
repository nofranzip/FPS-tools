//! Archivos basura: cuánto ocupan y cómo se borran. Nunca sigue enlaces ni toca documentos.
use crate::proceso::{correr, windows};
use crate::Avance;
use std::fs::{self, Metadata};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

pub struct Basura {
    pub id: &'static str,
    pub nombre: &'static str,
    pub nota: &'static str,
    pub recomendada: bool,
    pub juegos: bool,
    /// Solo se borra lo que lleva este tiempo sin cambiar.
    pub horas: u64,
}

const fn b(id: &'static str, nombre: &'static str, nota: &'static str, recomendada: bool, juegos: bool, horas: u64) -> Basura {
    Basura { id, nombre, nota, recomendada, juegos, horas }
}

pub static BASURA: &[Basura] = &[
    b("temporales", "Archivos temporales", "Restos que dejan los programas al instalarse o trabajar. Se deja lo de las últimas 24 horas.", true, false, 24),
    b("updates", "Instaladores viejos de Windows Update", "Actualizaciones que ya se descargaron. Si falta alguna, Windows la vuelve a bajar.", true, false, 0),
    b("errores", "Informes de errores", "Copias de memoria y reportes de programas que se cerraron mal.", true, false, 0),
    b("registros", "Registros de Windows", "Archivos de texto donde Windows anota lo que hace.", true, false, 72),
    b("navegadores", "Caché de navegadores y Discord", "Imágenes y páginas guardadas. No borra contraseñas, sesiones ni favoritos. Ciérralos antes.", false, false, 0),
    b("papelera", "Papelera de reciclaje", "Lo que ya botaste. Después de esto no se puede recuperar.", false, false, 0),
    b("juegos", "Registros y fallos de juegos", "Lo que anotan Minecraft, Fortnite, Roblox y los juegos de Unreal. No toca partidas ni configuración.", true, true, 24),
    b("tiendas", "Caché de Steam y Epic", "Páginas guardadas de las tiendas. Cierra Steam y Epic antes. No borra juegos ni descargas.", true, true, 0),
    b("instaladores", "Instaladores viejos de la tarjeta de video", "Cada driver de NVIDIA o AMD deja su instalador. Pueden ser varios GB.", true, true, 24),
    b("sombreadores", "Sombreadores viejos", "Efectos que la tarjeta ya preparó, sin cambios hace 60 días. Si vuelves a uno de esos juegos, los prepara otra vez.", false, true, 24 * 60),
];

fn var(n: &str) -> Option<PathBuf> {
    std::env::var_os(n).map(PathBuf::from).filter(|p| p.is_absolute())
}

pub fn carpetas(d: &Path) -> Vec<PathBuf> {
    fs::read_dir(d).into_iter().flatten().flatten().filter(|e| e.metadata().is_ok_and(|m| m.is_dir() && !enlace(&m))).map(|e| e.path()).collect()
}

/// Las carpetas de cada tipo que existen en este PC.
pub fn rutas(id: &str) -> Vec<PathBuf> {
    let (local, roaming, datos, win) = (var("LOCALAPPDATA"), var("APPDATA"), var("ProgramData"), windows());
    let l = |s: &str| local.iter().map(|p| p.join(s)).collect::<Vec<_>>();
    let r = |s: &str| roaming.iter().map(|p| p.join(s)).collect::<Vec<_>>();
    let d = |s: &str| datos.iter().map(|p| p.join(s)).collect::<Vec<_>>();
    let mut v: Vec<PathBuf> = match id {
        "temporales" => [l("Temp"), vec![win.join("Temp")]].concat(),
        "updates" => vec![win.join(r"SoftwareDistribution\Download"), win.join(r"ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache")],
        "errores" => [
            l("CrashDumps"), l(r"Microsoft\Windows\WER\ReportArchive"), l(r"Microsoft\Windows\WER\ReportQueue"),
            d(r"Microsoft\Windows\WER\ReportArchive"), d(r"Microsoft\Windows\WER\ReportQueue"), d(r"Microsoft\Windows\WER\Temp"),
            vec![win.join("Minidump"), win.join("LiveKernelReports")],
        ]
        .concat(),
        "registros" => vec![win.join(r"Logs\CBS"), win.join(r"Logs\DISM"), win.join(r"Logs\MoSetup")],
        "navegadores" => {
            let mut v = vec![];
            for n in [r"BraveSoftware\Brave-Browser", r"Google\Chrome", r"Microsoft\Edge", "Vivaldi"] {
                for p in l(&format!(r"{n}\User Data")).iter().flat_map(|u| carpetas(u)) {
                    v.extend(["Cache", "Code Cache", "GPUCache"].map(|c| p.join(c)));
                }
            }
            for o in [l(r"Opera Software\Opera GX Stable"), l(r"Opera Software\Opera Stable"), r("discord")].concat() {
                v.extend(["Cache", "Code Cache", "GPUCache"].map(|c| o.join(c)));
            }
            v.extend(l(r"Mozilla\Firefox\Profiles").iter().flat_map(|p| carpetas(p)).map(|p| p.join("cache2")));
            v
        }
        "juegos" => {
            let mut v = [r(r".minecraft\logs"), r(r".minecraft\crash-reports"), l(r"Roblox\logs")].concat();
            // instancias de Prism Launcher y de los que se basan en él
            for i in [r(r"PrismLauncher\instances"), r(r"4fps\instances"), r(r"PolyMC\instances")].concat().iter().flat_map(|p| carpetas(p)) {
                for m in [".minecraft", "minecraft"] {
                    v.extend(["logs", "crash-reports"].map(|c| i.join(m).join(c)));
                }
            }
            // los juegos de Unreal guardan todo en Saved: solo registros y fallos, nunca SaveGames ni Config
            for s in local.iter().flat_map(|p| carpetas(p)).map(|p| p.join("Saved")) {
                v.extend(["Logs", "Crashes"].map(|c| s.join(c)));
            }
            v
        }
        "tiendas" => {
            let mut v = l(r"Steam\htmlcache");
            if let Some(s) = crate::juegos::steam() {
                v.extend([r"appcache\httpcache", "logs", "dumps"].map(|c| s.join(c)));
            }
            for s in l(r"EpicGamesLauncher\Saved") {
                v.extend(carpetas(&s).into_iter().filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("webcache"))));
            }
            v
        }
        "instaladores" => {
            let c = PathBuf::from(std::env::var("SystemDrive").unwrap_or("C:".into()) + "\\");
            [vec![c.join(r"NVIDIA\DisplayDriver"), c.join(r"AMD\AMD-Software-Installer")], d(r"NVIDIA Corporation\Downloader"), d(r"NVIDIA Corporation\NVIDIA App\UpdateFramework\ota-artifacts\grd")].concat()
        }
        "sombreadores" => [l(r"NVIDIA\DXCache"), l(r"NVIDIA\GLCache"), l("D3DSCache"), l(r"AMD\DxCache"), l(r"AMD\DxcCache"), l(r"AMD\VkCache")].concat(),
        _ => vec![],
    };
    v.retain(|p| p.is_dir());
    v
}

fn enlace(m: &Metadata) -> bool {
    #[cfg(windows)]
    return std::os::windows::fs::MetadataExt::file_attributes(m) & 0x400 != 0; // punto de reanálisis
    #[cfg(not(windows))]
    m.is_symlink()
}

/// Recorre la carpeta y suma (o borra) lo que lleva `horas` sin cambiar. La carpeta misma se queda.
pub fn pasar(dir: &Path, horas: u64, borrar: bool, av: &Avance) -> u64 {
    // por si alguna variable del sistema viniera mal: nunca algo cerca de la raíz del disco
    let hondo = dir.components().filter(|c| matches!(c, std::path::Component::Normal(_))).count();
    if !dir.is_absolute() || hondo < 2 || !fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && !enlace(&m)) {
        return 0;
    }
    recorrer(dir, SystemTime::now() - Duration::from_secs(horas * 3600), borrar, av)
}

fn recorrer(dir: &Path, limite: SystemTime, borrar: bool, av: &Avance) -> u64 {
    let mut total = 0;
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        if av.parado() {
            break;
        }
        let Ok(m) = e.metadata() else { continue };
        let viejo = m.modified().is_ok_and(|t| t <= limite);
        if enlace(&m) {
            // el enlace se quita, lo que apunta no
            if borrar && viejo {
                let _ = fs::remove_dir(e.path()).or_else(|_| fs::remove_file(e.path()));
            }
        } else if m.is_dir() {
            total += recorrer(&e.path(), limite, borrar, av);
            if borrar && viejo {
                let _ = fs::remove_dir(e.path()); // solo si quedó vacía
            }
        } else if viejo && (!borrar || fs::remove_file(e.path()).is_ok()) {
            total += m.len(); // lo que está en uso no se deja borrar y no se cuenta
        }
    }
    total
}

pub fn medir(b: &Basura, av: &Avance) -> u64 {
    if b.id == "papelera" {
        return papelera(false);
    }
    rutas(b.id).iter().map(|r| pasar(r, b.horas, false, av)).sum()
}

/// Borra y devuelve cuánto se liberó.
pub fn limpiar(b: &Basura, av: &Avance) -> u64 {
    if b.id == "papelera" {
        return papelera(true);
    }
    let parar = b.id == "updates" && !rutas(b.id).is_empty();
    if parar {
        for s in ["wuauserv", "bits", "dosvc"] {
            let _ = correr("net.exe", &["stop", s, "/y"]);
        }
    }
    let n = rutas(b.id).iter().map(|r| pasar(r, b.horas, true, av)).sum();
    if parar {
        for s in ["bits", "wuauserv", "dosvc"] {
            let _ = correr("sc.exe", &["start", s]);
        }
    }
    n
}

#[cfg(windows)]
fn papelera(vaciar: bool) -> u64 {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::*;
    let mut i = SHQUERYRBINFO { cbSize: size_of::<SHQUERYRBINFO>() as u32, ..Default::default() };
    unsafe {
        if SHQueryRecycleBinW(PCWSTR::null(), &mut i).is_err() || (vaciar && i.i64NumItems > 0 && SHEmptyRecycleBinW(None, PCWSTR::null(), SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND).is_err()) {
            return 0;
        }
    }
    i.i64Size as u64
}
#[cfg(not(windows))]
fn papelera(_: bool) -> u64 {
    0
}

/// Quita versiones viejas de componentes de Windows. Demora, sobre todo en discos mecánicos.
pub fn profunda() -> Result<(), String> {
    correr("Dism.exe", &["/Online", "/Cleanup-Image", "/StartComponentCleanup", "/NoRestart"]).map(drop)
}
