//! Tarjeta de video. Estado, energía, ventilador y velocidad con NVML; ajustes del Panel de control con NVAPI.
//! Las dos son bibliotecas públicas de NVIDIA que vienen con su driver. Nada queda guardado en la tarjeta:
//! la energía, el ventilador y la velocidad vuelven solos a lo normal al reiniciar.
use crate::registro::{self, Raiz};

/// Topes propios, más prudentes que los que acepta el driver.
pub const TOPE_NUCLEO: i32 = 150;
pub const TOPE_MEMORIA: i32 = 500;
pub const VENTILADOR_MINIMO: u32 = 50;

#[derive(Clone, Default, Debug)]
pub struct Estado {
    pub temperatura: u32,
    pub uso: u32,
    pub nucleo: u32,  // MHz
    pub memoria: u32, // MHz
    pub vram_usada: u64,
    pub vram: u64,
    pub energia: u32, // mW
    pub ventilador: Option<u32>,
}

/// Lo que esta tarjeta deja cambiar. Lo que no se puede queda en None.
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Permite {
    pub energia: Option<(u32, u32, u32)>, // mínimo, de fábrica, máximo (mW)
    pub nucleo: Option<(i32, i32)>,
    pub memoria: Option<(i32, i32)>,
    pub ventilador: bool,
}

/// Lo que se le pide a la tarjeta.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Mando {
    pub energia: u32, // mW, 0 = no tocar
    pub nucleo: i32,
    pub memoria: i32,
    pub ventilador: u32, // 0 = automático
}

impl Mando {
    /// Dentro de lo que permite la tarjeta y de los topes propios.
    pub fn seguro(self, p: &Permite) -> Self {
        let en = |v: i32, r: Option<(i32, i32)>, tope: i32| r.map_or(0, |(a, b)| v.clamp(a.max(-tope).min(0), b.min(tope).max(0)));
        Self {
            energia: p.energia.map_or(0, |(a, f, b)| if self.energia == 0 { f } else { self.energia.clamp(a, b) }),
            nucleo: en(self.nucleo, p.nucleo, TOPE_NUCLEO),
            memoria: en(self.memoria, p.memoria, TOPE_MEMORIA),
            ventilador: if !p.ventilador || self.ventilador == 0 { 0 } else { self.ventilador.clamp(VENTILADOR_MINIMO, 100) },
        }
    }
}

#[derive(Clone, Default, Debug, PartialEq)]
pub struct Driver {
    pub puesto: String,
    pub nuevo: String,
    pub pagina: String,
    /// El instalador oficial y cuánto pesa.
    pub archivo: String,
    pub peso: u64,
    pub solo_seguridad: bool,
}

impl Driver {
    pub fn falta(&self) -> bool {
        let n = |t: &str| t.split_once('.').and_then(|(a, b)| Some((a.parse::<u32>().ok()?, b.parse::<u32>().ok()?)));
        matches!((n(&self.nuevo), n(&self.puesto)), (Some(a), Some(b)) if a > b)
    }
}

/// "32.0.15.8097" es como Windows escribe el driver 580.97.
fn version_nvidia(w: &str) -> Option<String> {
    let d: String = w.chars().filter(char::is_ascii_digit).collect();
    let d = d.get(d.len().checked_sub(5)?..)?;
    Some(format!("{}.{}", &d[..3], &d[3..]))
}

pub fn es_nvidia(gpu: &str) -> bool {
    gpu.to_uppercase().contains("NVIDIA")
}

/// (versión de Windows, fecha) del driver de la tarjeta con ese nombre.
fn driver_de(gpu: &str) -> Option<(String, String)> {
    let k = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";
    registro::claves(Raiz::Pc, k).iter().map(|n| format!(r"{k}\{n}")).find(|k| registro::texto(Raiz::Pc, k, "DriverDesc").is_some_and(|d| d == gpu)).and_then(|k| {
        Some((registro::texto(Raiz::Pc, &k, "DriverVersion")?, registro::texto(Raiz::Pc, &k, "DriverDate").unwrap_or_default()))
    })
}

fn bajar(url: &str) -> Result<String, String> {
    crate::proceso::correr("curl.exe", &["-sSfL", "--proto", "=https", "--max-time", "20", "--max-filesize", "5000000", url])
}

/// (serie, producto) con que NVIDIA conoce la tarjeta.
fn producto(lista: &str, gpu: &str) -> Option<(u32, u32)> {
    let limpio = |t: &str| t.to_lowercase().replace("nvidia ", "").split_whitespace().collect::<Vec<_>>().join(" ");
    let busca = limpio(gpu);
    lista.split("<LookupValue ").find_map(|p| {
        let entre = |a: &str, b: &str| p.split_once(a)?.1.split_once(b).map(|x| x.0);
        (limpio(entre("<Name>", "</Name>")?) == busca).then_some(())?;
        Some((entre("ParentID=\"", "\"")?.parse().ok()?, entre("<Value>", "</Value>")?.parse().ok()?))
    })
}

/// El último driver que NVIDIA ofrece para una tarjeta.
pub fn ultimo(gpu: &str, windows11: bool) -> Result<Driver, String> {
    let lista = bajar("https://www.nvidia.com/Download/API/lookupValueSearch.aspx?TypeID=3")?;
    let (serie, prod) = producto(&lista, gpu).ok_or("NVIDIA no tiene esta tarjeta en su lista")?;
    let t = bajar(&format!(
        "https://gfwsl.geforce.com/services_toolkit/services/com/nvidia/services/AjaxDriverService.php?func=DriverManualLookup&psfid={serie}&pfid={prod}&osID={}&languageCode=1033&isWHQL=1&dch=1&sort1=0&numberOfResults=1",
        if windows11 { 135 } else { 57 }
    ))?;
    let j: serde_json::Value = serde_json::from_str(&t).map_err(|_| "NVIDIA respondió algo que no se entiende")?;
    let i = &j["IDS"][0]["downloadInfo"];
    let pagina = i["DetailsURL"].as_str().unwrap_or_default();
    Ok(Driver {
        nuevo: i["Version"].as_str().ok_or("NVIDIA no tiene driver para esta tarjeta en este Windows")?.into(),
        pagina: if pagina.starts_with("https://www.nvidia.com/") { pagina.into() } else { "https://www.nvidia.com/es-la/drivers/".into() },
        archivo: i["DownloadURL"].as_str().filter(|u| oficial(u)).unwrap_or_default().into(),
        peso: peso(i["DownloadURLFileSize"].as_str().unwrap_or_default()),
        solo_seguridad: i["Name"].as_str().unwrap_or_default().contains("Security"),
        puesto: String::new(),
    })
}

pub fn driver(gpu: &str, windows11: bool) -> Result<Driver, String> {
    if cfg!(not(windows)) {
        return Ok(Driver { puesto: "566.36".into(), nuevo: "582.78".into(), pagina: "https://www.nvidia.com/".into(), archivo: "demo".into(), peso: 850 << 20, solo_seguridad: true });
    }
    let (v, fecha) = driver_de(gpu).ok_or("Windows no dice qué driver tienes")?;
    if !es_nvidia(gpu) {
        return Ok(Driver { puesto: format!("{v} ({fecha})"), ..Default::default() });
    }
    let puesto = version_nvidia(&v).unwrap_or(v);
    Ok(Driver { puesto, ..ultimo(gpu, windows11)? })
}

/// Solo los servidores de descarga de NVIDIA.
fn oficial(u: &str) -> bool {
    u.strip_prefix("https://").and_then(|r| r.split_once('/')).is_some_and(|(h, _)| h.ends_with(".download.nvidia.com") && h.chars().all(|c| c.is_ascii_alphanumeric() || ".-".contains(c)))
}

/// "912.34 MB" en bytes.
fn peso(t: &str) -> u64 {
    let (n, u) = t.trim().split_once(' ').unwrap_or((t, ""));
    let por = if u.eq_ignore_ascii_case("GB") { 1_000_000_000u64 } else { 1_000_000 };
    (n.replace(',', "").parse::<f64>().unwrap_or(0.0) * por as f64) as u64
}

#[derive(Debug, PartialEq)]
pub enum Puesta {
    Lista,
    Detenida,
    /// Terminó, pero Windows sigue con el driver de antes. Queda el instalador para abrirlo con ventana.
    SinCambio(std::path::PathBuf),
}

/// Dentro de Archivos de programa: ahí solo un administrador puede poner o cambiar archivos.
fn descargas() -> Result<std::path::PathBuf, String> {
    Ok(std::path::PathBuf::from(std::env::var_os("ProgramFiles").ok_or("Windows no dice dónde están los programas")?).join(r"FPS Optimizer\descargas"))
}

/// Falla si el archivo no viene firmado por NVIDIA.
pub fn firmado(p: &std::path::Path) -> Result<(), String> {
    let p = p.to_string_lossy().replace('\'', "''");
    crate::proceso::powershell(&format!(
        "$f=Get-AuthenticodeSignature -LiteralPath '{p}'
if ($f.Status -ne 'Valid' -or $f.SignerCertificate.Subject -notmatch '(^|, )O=\"?NVIDIA Corporation') {{ throw \"sin firma: $($f.Status) $($f.SignerCertificate.Subject)\" }}"
    ))
    .map(drop)
    .map_err(|e| match e.starts_with("sin firma") {
        true => format!("El archivo que llegó no está firmado por NVIDIA, así que no se instaló ({e})."),
        false => format!("Windows no pudo comprobar la firma del archivo, así que no se instaló. {e}"),
    })
}

/// Baja el instalador oficial. None si se detuvo.
pub fn descargar(d: &Driver, av: &crate::Avance) -> Result<Option<std::path::PathBuf>, String> {
    if !oficial(&d.archivo) {
        return Err("NVIDIA no dio la descarga directa. Usa el botón para ir a su página.".into());
    }
    let dir = descargas()?;
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta de descarga: {e}"))?;
    let exe = dir.join(format!("driver-{}.exe", d.nuevo.replace(|c: char| !c.is_ascii_digit() && c != '.', "")));
    let mut c = crate::proceso::herramienta("curl.exe")
        .args(["-sSfL", "--proto", "=https", "--proto-redir", "=https", "--retry", "3", "--connect-timeout", "20", "--speed-limit", "1000", "--speed-time", "60", "-o"])
        .arg(&exe)
        .arg(&d.archivo)
        .spawn()
        .map_err(|e| e.to_string())?;
    loop {
        if let Some(s) = c.try_wait().map_err(|e| e.to_string())? {
            if s.success() {
                return Ok(Some(exe));
            }
            let _ = std::fs::remove_dir_all(&dir);
            return Err("Se cortó la descarga. Revisa tu internet y que te queden unos 5 GB libres en el disco principal.".into());
        }
        if av.parado() {
            let _ = c.kill();
            let _ = c.wait();
            let _ = std::fs::remove_dir_all(&dir);
            return Ok(None);
        }
        let n = std::fs::metadata(&exe).map_or(0, |m| m.len());
        (av.dice)(&format!("Bajando el driver {} de NVIDIA: {} de {}", d.nuevo, crate::tamano(n), crate::tamano(d.peso)), n as f32 / d.peso.max(1) as f32);
        std::thread::sleep(std::time::Duration::from_millis(500));
    }
}

/// Corre el instalador de NVIDIA sin ventanas y sin reiniciar. Devuelve su código de salida.
pub fn instalar(exe: &std::path::Path) -> Result<i32, String> {
    let s = std::process::Command::new(exe).args(["-s", "-noreboot"]).status().map_err(|e| format!("No se pudo abrir el instalador: {e}"))?;
    Ok(s.code().unwrap_or(-1))
}

pub fn actualizar(gpu: &str, d: &Driver, av: &crate::Avance) -> Result<Puesta, String> {
    if cfg!(not(windows)) {
        return Ok(Puesta::Lista);
    }
    let Some(exe) = descargar(d, av)? else { return Ok(Puesta::Detenida) };
    (av.dice)("Comprobando que el archivo sea de NVIDIA", crate::SIN_PARAR);
    if let Err(e) = firmado(&exe) {
        let _ = std::fs::remove_dir_all(descargas()?);
        return Err(e);
    }
    (av.dice)("Instalando el driver. La pantalla puede parpadear: no apagues el PC", crate::SIN_PARAR);
    let r = instalar(&exe);
    // lo que vale es qué driver quedó, no lo que diga el instalador
    if driver_de(gpu).and_then(|v| version_nvidia(&v.0)).is_some_and(|v| v == d.nuevo) {
        let _ = std::fs::remove_dir_all(descargas()?);
        return Ok(Puesta::Lista);
    }
    r.map(|_| Puesta::SinCambio(exe))
}

/// La app o el panel de NVIDIA, lo que esté instalado.
pub fn abrir_panel() -> bool {
    let Some(p) = std::env::var_os("ProgramFiles").map(std::path::PathBuf::from) else { return false };
    for e in [r"NVIDIA Corporation\NVIDIA App\CEF\NVIDIA App.exe", r"NVIDIA Corporation\Control Panel Client\nvcplui.exe"] {
        if p.join(e).is_file() {
            crate::proceso::abrir(&p.join(e).to_string_lossy());
            return true;
        }
    }
    let tienda = registro::claves(Raiz::Usuario, r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages");
    if tienda.iter().any(|n| n.starts_with("NVIDIACorp.NVIDIAControlPanel_")) {
        crate::proceso::abrir(r"shell:AppsFolder\NVIDIACorp.NVIDIAControlPanel_56jybvy8sckqj!NVIDIACorp.NVIDIAControlPanel");
        return true;
    }
    false
}

pub use imp::*;

#[cfg(windows)]
mod imp {
    use super::*;
    use libloading::Library;
    use std::ffi::c_void;
    use std::sync::{Mutex, OnceLock};

    type Dev = *mut c_void;

    fn biblioteca(n: &str) -> Option<Library> {
        // ruta completa: solo la que instaló el driver en System32
        unsafe { Library::new(crate::proceso::windows().join("System32").join(n)) }.ok()
    }

    struct Nvml {
        lib: Library,
        dev: usize,
    }

    fn nvml() -> Option<&'static Nvml> {
        static N: OnceLock<Option<Nvml>> = OnceLock::new();
        N.get_or_init(|| unsafe {
            let lib = biblioteca("nvml.dll")?;
            let mut dev: Dev = std::ptr::null_mut();
            {
                let ini = lib.get::<unsafe extern "C" fn() -> i32>(b"nvmlInit_v2\0").ok()?;
                let dame = lib.get::<unsafe extern "C" fn(u32, *mut Dev) -> i32>(b"nvmlDeviceGetHandleByIndex_v2\0").ok()?;
                if ini() != 0 || dame(0, &mut dev) != 0 {
                    return None;
                }
            }
            Some(Nvml { lib, dev: dev as usize })
        })
        .as_ref()
    }

    /// Llama a una función de NVML y dice si salió bien.
    macro_rules! llama {
        ($n:expr, $f:literal, ($($t:ty),*), $($a:expr),*) => {
            unsafe {
                match $n.lib.get::<unsafe extern "C" fn(Dev $(, $t)*) -> i32>(concat!($f, "\0").as_bytes()) {
                    Ok(f) => f($n.dev as Dev $(, $a)*),
                    Err(_) => -1,
                }
            }
        };
    }

    fn uno(n: &Nvml, cual: u8) -> Option<u32> {
        let mut v = 0u32;
        let r = match cual {
            0 => llama!(n, "nvmlDeviceGetPowerUsage", (*mut u32), &mut v),
            1 => llama!(n, "nvmlDeviceGetFanSpeed", (*mut u32), &mut v),
            2 => llama!(n, "nvmlDeviceGetPowerManagementLimit", (*mut u32), &mut v),
            3 => llama!(n, "nvmlDeviceGetPowerManagementDefaultLimit", (*mut u32), &mut v),
            _ => llama!(n, "nvmlDeviceGetNumFans", (*mut u32), &mut v),
        };
        (r == 0).then_some(v)
    }

    pub fn estado() -> Option<Estado> {
        let n = nvml()?;
        let mut e = Estado { energia: uno(n, 0).unwrap_or(0), ventilador: uno(n, 1), ..Default::default() };
        if llama!(n, "nvmlDeviceGetTemperature", (u32, *mut u32), 0, &mut e.temperatura) != 0 {
            return None;
        }
        let mut uso = [0u32; 2];
        llama!(n, "nvmlDeviceGetUtilizationRates", (*mut [u32; 2]), &mut uso);
        e.uso = uso[0];
        llama!(n, "nvmlDeviceGetClockInfo", (u32, *mut u32), 0, &mut e.nucleo);
        llama!(n, "nvmlDeviceGetClockInfo", (u32, *mut u32), 2, &mut e.memoria);
        let mut m = [0u64; 3]; // total, libre, usada
        llama!(n, "nvmlDeviceGetMemoryInfo", (*mut [u64; 3]), &mut m);
        (e.vram, e.vram_usada) = (m[0], m[2]);
        Some(e)
    }

    pub fn permite() -> Permite {
        let Some(n) = nvml() else { return Permite::default() };
        let (mut a, mut b) = (0u32, 0u32);
        let energia = (llama!(n, "nvmlDeviceGetPowerManagementLimitConstraints", (*mut u32, *mut u32), &mut a, &mut b) == 0 && a < b).then(|| uno(n, 3).map(|f| (a, f, b))).flatten();
        let (mut a, mut b) = (0i32, 0i32);
        let nucleo = (llama!(n, "nvmlDeviceGetGpcClkMinMaxVfOffset", (*mut i32, *mut i32), &mut a, &mut b) == 0 && b > 0).then_some((a, b));
        let memoria = (llama!(n, "nvmlDeviceGetMemClkMinMaxVfOffset", (*mut i32, *mut i32), &mut a, &mut b) == 0 && b > 0).then_some((a, b));
        Permite { energia, nucleo, memoria, ventilador: uno(n, 1).is_some() && uno(n, 4).is_some_and(|f| f > 0) }
    }

    /// Cómo está puesta ahora.
    pub fn mando() -> Mando {
        let Some(n) = nvml() else { return Mando { energia: 0, nucleo: 0, memoria: 0, ventilador: 0 } };
        let (mut g, mut m) = (0i32, 0i32);
        llama!(n, "nvmlDeviceGetGpcClkVfOffset", (*mut i32), &mut g);
        llama!(n, "nvmlDeviceGetMemClkVfOffset", (*mut i32), &mut m);
        let mut pol = 0u32;
        let manual = llama!(n, "nvmlDeviceGetFanControlPolicy_v2", (u32, *mut u32), 0, &mut pol) == 0 && pol == 1;
        Mando { energia: uno(n, 2).unwrap_or(0), nucleo: g, memoria: m, ventilador: if manual { uno(n, 1).unwrap_or(0) } else { 0 } }
    }

    fn dice(r: i32, que: &str) -> Result<(), String> {
        match r {
            0 => Ok(()),
            3 => Err(format!("Esta tarjeta no deja cambiar {que}.")),
            4 => Err(format!("El driver no dio permiso para cambiar {que}.")),
            r => Err(format!("El driver no quiso cambiar {que} (código {r}).")),
        }
    }

    /// Solo toca lo que cambia entre `antes` y `m`.
    pub fn aplicar(antes: Mando, m: Mando) -> Result<(), String> {
        let n = nvml().ok_or("No se encontró una tarjeta NVIDIA")?;
        let m = m.seguro(&permite());
        if m.energia != antes.energia && m.energia > 0 {
            dice(llama!(n, "nvmlDeviceSetPowerManagementLimit", (u32), m.energia), "la energía")?;
        }
        if m.ventilador != antes.ventilador {
            for f in 0..uno(n, 4).unwrap_or(0) {
                let r = if m.ventilador == 0 { llama!(n, "nvmlDeviceSetDefaultFanSpeed_v2", (u32), f) } else { llama!(n, "nvmlDeviceSetFanSpeed_v2", (u32, u32), f, m.ventilador) };
                dice(r, "el ventilador")?;
            }
        }
        if m.nucleo != antes.nucleo {
            dice(llama!(n, "nvmlDeviceSetGpcClkVfOffset", (i32), m.nucleo), "la velocidad del núcleo")?;
        }
        if m.memoria != antes.memoria {
            dice(llama!(n, "nvmlDeviceSetMemClkVfOffset", (i32), m.memoria), "la velocidad de la memoria")?;
        }
        Ok(())
    }

    // --- NVAPI: los mismos ajustes del Panel de control de NVIDIA (perfil global)

    #[repr(C, packed(8))]
    struct Ajuste {
        version: u32,
        nombre: [u16; 2048],
        id: u32,
        tipo: u32,
        lugar: u32,
        es_fabrica: u32,
        fabrica_vale: u32,
        fabrica: [u32; 1025],
        actual: [u32; 1025],
    }
    const _: () = assert!(size_of::<Ajuste>() == 0x3020);

    static UNA: Mutex<()> = Mutex::new(());

    struct Nvapi {
        _lib: Library,
        dame: unsafe extern "C" fn(u32) -> *const c_void,
    }

    fn nvapi() -> Option<&'static Nvapi> {
        static N: OnceLock<Option<Nvapi>> = OnceLock::new();
        N.get_or_init(|| unsafe {
            let lib = biblioteca("nvapi64.dll")?;
            let dame = *lib.get::<unsafe extern "C" fn(u32) -> *const c_void>(b"nvapi_QueryInterface\0").ok()?;
            let n = Nvapi { _lib: lib, dame };
            (n.f::<unsafe extern "C" fn() -> i32>(0x0150e828)?() == 0).then_some(n)
        })
        .as_ref()
    }

    impl Nvapi {
        unsafe fn f<T: Copy>(&self, id: u32) -> Option<T> {
            let p = (self.dame)(id);
            (!p.is_null()).then(|| std::mem::transmute_copy::<*const c_void, T>(&p))
        }

        /// Abre los ajustes del driver, hace lo pedido con el perfil global y guarda si hace falta.
        unsafe fn sesion<R>(&self, guardar: bool, hace: impl FnOnce(Dev, Dev) -> Result<R, i32>) -> Result<R, i32> {
            let _una = UNA.lock().unwrap();
            type Uno = unsafe extern "C" fn(Dev) -> i32;
            type Dos = unsafe extern "C" fn(Dev, *mut Dev) -> i32;
            let crear: unsafe extern "C" fn(*mut Dev) -> i32 = self.f(0x0694d52e).ok_or(-3)?;
            let (cerrar, cargar, grabar): (Uno, Uno, Uno) = (self.f(0xdad9cff8).ok_or(-3)?, self.f(0x375dbd6b).ok_or(-3)?, self.f(0xfcbc7e14).ok_or(-3)?);
            let base: Dos = self.f(0xda8466a0).ok_or(-3)?;
            let mut s: Dev = std::ptr::null_mut();
            let bien = |r: i32| if r == 0 { Ok(()) } else { Err(r) };
            bien(crear(&mut s))?;
            let r = (|| {
                let mut p: Dev = std::ptr::null_mut();
                bien(cargar(s))?;
                bien(base(s, &mut p))?;
                let r = hace(s, p)?;
                if guardar {
                    bien(grabar(s))?;
                }
                Ok(r)
            })();
            cerrar(s);
            r
        }
    }

    pub fn hay_ajustes() -> bool {
        nvapi().is_some()
    }

    /// El valor global de ahora. Con `propio`, solo si lo puso el usuario: None es como viene de fábrica.
    pub fn leer_ajuste(id: u32, propio: bool) -> Option<u32> {
        let n = nvapi()?;
        unsafe {
            n.sesion(false, |s, p| {
                let f: unsafe extern "C" fn(Dev, Dev, u32, *mut Ajuste) -> i32 = n.f(0x73bf8338).ok_or(-3)?;
                let mut a: Box<Ajuste> = Box::new(std::mem::zeroed());
                a.version = size_of::<Ajuste>() as u32 | 1 << 16;
                match f(s, p, id, &mut *a) {
                    // lugar 0: puesto en este mismo perfil
                    0 if a.tipo == 0 && (!propio || (a.es_fabrica == 0 && a.lugar == 0)) => Ok(Some({ a.actual }[0])),
                    _ => Ok(None),
                }
            })
            .ok()
            .flatten()
        }
    }

    pub fn poner_ajuste(id: u32, valor: Option<u32>) -> Result<(), String> {
        let n = nvapi().ok_or("No se encontró el driver de NVIDIA")?;
        unsafe {
            n.sesion(true, |s, p| {
                let r = match valor {
                    Some(v) => {
                        let f: unsafe extern "C" fn(Dev, Dev, *mut Ajuste) -> i32 = n.f(0x577dd202).ok_or(-3)?;
                        let mut a: Box<Ajuste> = Box::new(std::mem::zeroed());
                        a.version = size_of::<Ajuste>() as u32 | 1 << 16;
                        a.id = id;
                        let mut actual = [0; 1025];
                        actual[0] = v;
                        a.actual = actual;
                        f(s, p, &mut *a)
                    }
                    None => {
                        let f: unsafe extern "C" fn(Dev, Dev, u32) -> i32 = n.f(0x53f0381e).ok_or(-3)?;
                        match f(s, p, id) {
                            -160 => 0, // ya no estaba
                            r => r,
                        }
                    }
                };
                if r == 0 { Ok(()) } else { Err(r) }
            })
        }
        .map_err(|r| format!("El driver de NVIDIA no aceptó el cambio (código {r})."))
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    use crate::registro::Dato;
    use std::sync::Mutex;
    static M: Mutex<Mando> = Mutex::new(Mando { energia: 75_000, nucleo: 0, memoria: 0, ventilador: 0 });
    pub fn estado() -> Option<Estado> {
        Some(Estado { temperatura: 58, uso: 34, nucleo: 1392, memoria: 3504, vram_usada: 1_700_000_000, vram: 4 << 30, energia: 41_000, ventilador: Some(37) })
    }
    pub fn permite() -> Permite {
        Permite { energia: Some((52_500, 75_000, 75_000)), nucleo: Some((-200, 1000)), memoria: Some((-1000, 2000)), ventilador: true }
    }
    pub fn mando() -> Mando {
        *M.lock().unwrap()
    }
    pub fn aplicar(_: Mando, m: Mando) -> Result<(), String> {
        *M.lock().unwrap() = m.seguro(&permite());
        Ok(())
    }
    pub fn hay_ajustes() -> bool {
        true
    }
    pub fn leer_ajuste(id: u32, _: bool) -> Option<u32> {
        registro::numero(Raiz::Pc, "demo-nvidia", &id.to_string()).map(|n| n as u32)
    }
    pub fn poner_ajuste(id: u32, v: Option<u32>) -> Result<(), String> {
        let n = id.to_string();
        match v {
            Some(v) => registro::escribir(Raiz::Pc, "demo-nvidia", &n, &Dato::numero(v)),
            None => registro::borrar(Raiz::Pc, "demo-nvidia", &n),
        }
        .map_err(|e| e.to_string())
    }
}

#[test]
fn versiones_y_topes() {
    assert_eq!(version_nvidia("32.0.15.8097").unwrap(), "580.97");
    assert!(Driver { puesto: "580.97".into(), nuevo: "582.78".into(), ..Default::default() }.falta());
    assert!(!Driver { puesto: "582.78".into(), nuevo: "582.78".into(), ..Default::default() }.falta());
    assert!(!Driver { puesto: "610.10".into(), nuevo: "582.78".into(), ..Default::default() }.falta());
    let l = r#"<LookupValue ParentID="101"><Name>GeForce GTX 1050</Name><Value>826</Value></LookupValue><LookupValue ParentID="101"><Name>GeForce GTX 1050 Ti</Name><Value>825</Value></LookupValue>"#;
    assert_eq!(producto(l, "NVIDIA GeForce GTX 1050 Ti"), Some((101, 825)));
    assert!(oficial("https://us.download.nvidia.com/Windows/582.78/a.exe"));
    for u in ["http://us.download.nvidia.com/a", "https://download.nvidia.com.malo.com/a", "https://x@malo.com/.download.nvidia.com/a", "https://malo.com#.download.nvidia.com/a", ""] {
        assert!(!oficial(u), "{u}");
    }
    assert_eq!(peso("912.50 MB"), 912_500_000);
    let p = Permite { energia: Some((50, 75, 80)), nucleo: Some((-200, 1000)), memoria: None, ventilador: true };
    let m = Mando { energia: 999, nucleo: 900, memoria: 900, ventilador: 10 }.seguro(&p);
    assert_eq!(m, Mando { energia: 80, nucleo: 150, memoria: 0, ventilador: 50 });
}

/// Pregunta de verdad a NVIDIA. Necesita internet: corre en el runner.
#[test]
#[ignore]
fn pregunta_a_nvidia() {
    for g in ["NVIDIA GeForce GTX 1050 Ti", "NVIDIA GeForce RTX 4060", "NVIDIA GeForce RTX 3060 Laptop GPU"] {
        for w11 in [false, true] {
            let d = ultimo(g, w11);
            println!("{g} w11={w11}: {d:?}");
            let d = d.unwrap();
            assert!(d.nuevo.contains('.') && !d.archivo.is_empty() && d.peso > 100 << 20);
        }
    }
}

/// Baja el driver de verdad, comprueba la firma y corre el instalador. El runner no tiene tarjeta NVIDIA,
/// así que aquí solo se ve que el instalador acepte las opciones y termine solo.
#[cfg(windows)]
#[test]
#[ignore]
fn baja_y_abre_el_instalador() {
    if std::env::var("FPSOPT_REAL").is_err() {
        return;
    }
    let no = std::sync::atomic::AtomicBool::new(false);
    let av = crate::Avance { parar: &no, dice: &|_, _| {} };
    let d = ultimo("NVIDIA GeForce GTX 1050 Ti", false).unwrap();
    let exe = descargar(&d, &av).unwrap().unwrap();
    println!("bajado {} de {}", std::fs::metadata(&exe).unwrap().len(), d.peso);
    firmado(&exe).unwrap();
    let falso = exe.with_file_name("falso.exe");
    std::fs::write(&falso, b"MZ").unwrap();
    assert!(firmado(&falso).unwrap_err().contains("sin firma"));
    assert!(firmado(&crate::proceso::windows().join(r"System32\curl.exe")).unwrap_err().contains("sin firma: Valid")); // de Microsoft
    let t = std::time::Instant::now();
    println!("instalador: codigo {:?} en {} s", instalar(&exe), t.elapsed().as_secs());
}
