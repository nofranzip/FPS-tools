//! Qué PC es: para mostrarlo y para decidir qué conviene.
use crate::registro::{self, Raiz};

#[derive(Clone, Default, Debug)]
pub struct Unidad {
    pub letra: String, // "C:"
    pub total: u64,
    pub libre: u64,
    pub mecanico: bool,
}

#[derive(Clone, Default, Debug)]
pub struct Equipo {
    pub windows: String,
    pub cpu: String,
    pub gpu: String,
    /// El nombre tal cual lo da Windows, para buscar su driver.
    pub gpu_windows: String,
    pub vram: u64,
    pub ram: u64,
    pub ram_libre: u64,
    pub portatil: bool,
    pub unidades: Vec<Unidad>,
}

impl Equipo {
    pub fn principal(&self) -> Unidad {
        let c = std::env::var("SystemDrive").unwrap_or("C:".into());
        self.unidades.iter().find(|u| u.letra.eq_ignore_ascii_case(&c)).or(self.unidades.first()).cloned().unwrap_or_default()
    }

    /// Qué texturas aguanta la memoria de la tarjeta de video.
    pub fn texturas(&self) -> (&'static str, String) {
        if self.vram < 500_000_000 {
            return ("Bajas", "Tu tarjeta de video usa la RAM del PC. Con texturas altas los juegos se traban.".into());
        }
        let gb = (self.vram as f64 / (1u64 << 30) as f64).round();
        let (n, t) = match gb as u32 {
            0..=2 => ("Bajas", "Más que eso no le cabe y el juego da tirones."),
            3..=4 => ("Medias", "En juegos livianos puedes subirlas a altas. Si el juego da tirones, bájalas: casi siempre es por falta de esta memoria."),
            5..=6 => ("Medias o altas", "Altas en la mayoría, medias en los juegos más nuevos."),
            7..=10 => ("Altas", "Solo los juegos más nuevos piden bajarlas."),
            _ => ("Ultra", "Te sobra memoria de video para las texturas más altas."),
        };
        (n, format!("Tu tarjeta tiene {gb:.0} GB de memoria de video. {t}"))
    }
}

fn limpio(t: String) -> String {
    t.replace("(R)", "").replace("(TM)", "").replace("(r)", "").replace("(tm)", "").split_whitespace().collect::<Vec<_>>().join(" ")
}

fn nombre_windows() -> String {
    let k = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
    let b: u32 = registro::texto(Raiz::Pc, k, "CurrentBuild").and_then(|t| t.parse().ok()).unwrap_or(0);
    let n = registro::texto(Raiz::Pc, k, "ProductName").unwrap_or("Windows".into());
    // Windows 11 sigue diciendo que es 10 en el registro
    let n = if b >= 22000 { n.replace("Windows 10", "Windows 11") } else { n };
    format!("{n} {}", registro::texto(Raiz::Pc, k, "DisplayVersion").unwrap_or_default()).trim().into()
}

fn video() -> (String, u64) {
    let k = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";
    registro::claves(Raiz::Pc, k)
        .iter()
        .filter(|n| n.len() == 4 && n.chars().all(|c| c.is_ascii_digit()))
        .filter_map(|n| {
            let k = format!(r"{k}\{n}");
            let mem = registro::numero(Raiz::Pc, &k, "HardwareInformation.qwMemorySize").or_else(|| registro::numero(Raiz::Pc, &k, "HardwareInformation.MemorySize"));
            Some((registro::texto(Raiz::Pc, &k, "DriverDesc")?, mem.unwrap_or(0)))
        })
        .max_by_key(|g| g.1)
        .unwrap_or(("Sin tarjeta de video reconocida".into(), 0))
}

#[cfg(windows)]
pub fn ram() -> (u64, u64) {
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut m = MEMORYSTATUSEX { dwLength: size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    let _ = unsafe { GlobalMemoryStatusEx(&mut m) };
    (m.ullTotalPhys, m.ullAvailPhys)
}

#[cfg(windows)]
pub fn leer() -> Equipo {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives};
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let (ram, ram_libre) = ram();
    let (gpu, vram) = video();
    let mut p = SYSTEM_POWER_STATUS::default();
    let portatil = unsafe { GetSystemPowerStatus(&mut p) }.is_ok() && p.BatteryFlag & 128 == 0 && p.BatteryFlag != 255;
    let hay = unsafe { GetLogicalDrives() };
    let unidades = (0..26)
        .filter(|i| hay >> i & 1 == 1)
        .filter_map(|i| {
            let letra = format!("{}:", (b'A' + i as u8) as char);
            let r = HSTRING::from(format!("{letra}\\"));
            let (mut libre, mut total) = (0, 0);
            unsafe {
                if GetDriveTypeW(&r) != 3 {
                    return None; // solo discos fijos
                }
                GetDiskFreeSpaceExW(&r, None, Some(&mut total), Some(&mut libre)).ok()?;
            }
            Some(Unidad { mecanico: mecanico(&letra), letra, total, libre })
        })
        .collect();
    let cpu = registro::texto(Raiz::Pc, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0", "ProcessorNameString").unwrap_or("Procesador".into());
    let cpu = limpio(cpu).split(" @").next().unwrap().replace(" CPU", "");
    Equipo { windows: nombre_windows(), cpu, gpu: limpio(gpu.clone()), gpu_windows: gpu, vram, ram, ram_libre, portatil, unidades }
}

/// Si buscar un dato le cuesta tiempo, el disco gira.
#[cfg(windows)]
fn mecanico(letra: &str) -> bool {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Storage::FileSystem::{CreateFileW, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
    use windows::Win32::System::Ioctl::{PropertyStandardQuery, StorageDeviceSeekPenaltyProperty, DEVICE_SEEK_PENALTY_DESCRIPTOR, IOCTL_STORAGE_QUERY_PROPERTY, STORAGE_PROPERTY_QUERY};
    use windows::Win32::System::IO::DeviceIoControl;
    unsafe {
        let Ok(h) = CreateFileW(&HSTRING::from(format!(r"\\.\{letra}")), 0, FILE_SHARE_READ | FILE_SHARE_WRITE, None, OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None) else { return false };
        let q = STORAGE_PROPERTY_QUERY { PropertyId: StorageDeviceSeekPenaltyProperty, QueryType: PropertyStandardQuery, ..Default::default() };
        let mut d = DEVICE_SEEK_PENALTY_DESCRIPTOR::default();
        let mut n = 0;
        let r = DeviceIoControl(
            h, IOCTL_STORAGE_QUERY_PROPERTY, Some(&q as *const _ as _), size_of_val(&q) as u32, Some(&mut d as *mut _ as _), size_of_val(&d) as u32, Some(&mut n), None,
        );
        let _ = CloseHandle(h);
        r.is_ok() && d.IncursSeekPenalty
    }
}

#[cfg(not(windows))]
pub fn ram() -> (u64, u64) {
    (16 << 30, 9 << 30)
}
#[cfg(not(windows))]
pub fn leer() -> Equipo {
    let _ = (nombre_windows(), video(), limpio(String::new()));
    Equipo {
        windows: "Windows 10 Pro 22H2".into(), cpu: "Intel Core i7-6700".into(), gpu: "NVIDIA GeForce GTX 1050 Ti".into(), gpu_windows: "NVIDIA GeForce GTX 1050 Ti".into(), vram: 4 << 30,
        ram: 16 << 30, ram_libre: 9 << 30, portatil: false,
        unidades: vec![
            Unidad { letra: "C:".into(), total: 1_000_000_000_000, libre: 212_000_000_000, mecanico: true },
            Unidad { letra: "D:".into(), total: 500_000_000_000, libre: 340_000_000_000, mecanico: true },
        ],
    }
}
