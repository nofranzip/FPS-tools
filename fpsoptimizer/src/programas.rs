//! Apps que trae Windows y se pueden quitar, más Edge y OneDrive.
use crate::proceso::{powershell, windows};
use crate::registro::{self, Raiz};
use std::path::{Path, PathBuf};

pub struct App {
    pub id: &'static str,
    pub nombre: &'static str,
    pub nota: &'static str,
    /// Casi nadie la usa: viene marcada.
    pub sobra: bool,
}

const fn a(id: &'static str, nombre: &'static str, nota: &'static str, sobra: bool) -> App {
    App { id, nombre, nota, sobra }
}

// Las de Xbox no están a propósito: sin ellas fallan los juegos de Game Pass y la tienda.
pub static APPS: &[App] = &[
    a("Microsoft.Copilot", "Copilot", "El asistente de IA de Microsoft", true),
    a("Microsoft.549981C3F5F10", "Cortana", "La asistente de voz, ya abandonada", true),
    a("Clipchamp.Clipchamp", "Clipchamp", "Editor de video de Microsoft", true),
    a("Microsoft.BingNews", "Noticias", "", true),
    a("Microsoft.BingWeather", "El tiempo", "", true),
    a("Microsoft.BingSearch", "Búsqueda de Bing", "Resultados de internet en el menú Inicio", true),
    a("Microsoft.GetHelp", "Obtener ayuda", "", true),
    a("Microsoft.Getstarted", "Recomendaciones", "Consejos de Windows", true),
    a("Microsoft.MicrosoftOfficeHub", "Microsoft 365", "Solo es un acceso a la web. No borra Word ni Excel", true),
    a("Microsoft.MicrosoftSolitaireCollection", "Solitario", "Con anuncios", true),
    a("Microsoft.MixedReality.Portal", "Portal de realidad mixta", "Para visores de Windows", true),
    a("Microsoft.Microsoft3DViewer", "Visor 3D", "", true),
    a("Microsoft.MSPaint", "Paint 3D", "El Paint normal se queda", true),
    a("Microsoft.Print3D", "Print 3D", "", true),
    a("Microsoft.People", "Contactos", "", true),
    a("Microsoft.PowerAutomateDesktop", "Power Automate", "Automatización para oficinas", true),
    a("Microsoft.SkypeApp", "Skype", "Ya no funciona", true),
    a("Microsoft.Wallet", "Microsoft Pay", "", true),
    a("Microsoft.WindowsFeedbackHub", "Centro de opiniones", "", true),
    a("Microsoft.WindowsMaps", "Mapas", "", true),
    a("Microsoft.ZuneVideo", "Películas y TV", "", true),
    a("Microsoft.Windows.DevHome", "Dev Home", "Para programadores", true),
    a("MicrosoftCorporationII.MicrosoftFamily", "Family", "Control parental", false),
    a("MicrosoftCorporationII.QuickAssist", "Asistencia rápida", "Para que alguien te ayude a distancia", false),
    a("king.com.CandyCrushSaga", "Candy Crush", "", true),
    a("king.com.CandyCrushSodaSaga", "Candy Crush Soda", "", true),
    a("Facebook.Facebook", "Facebook", "", false),
    a("BytedancePte.Ltd.TikTok", "TikTok", "", false),
    a("SpotifyAB.SpotifyMusic", "Spotify", "", false),
    a("Microsoft.Office.OneNote", "OneNote para Windows 10", "Notas", false),
    a("Microsoft.Todos", "Microsoft To Do", "Listas de tareas", false),
    a("Microsoft.YourPhone", "Enlace móvil", "Conecta tu teléfono con el PC", false),
    a("Microsoft.ZuneMusic", "Reproductor multimedia", "Música y, en Windows 11, también video", false),
    a("Microsoft.windowscommunicationsapps", "Correo y Calendario", "", false),
    a("Microsoft.OutlookForWindows", "Outlook nuevo", "", false),
    a("MSTeams", "Teams", "", false),
    a("MicrosoftTeams", "Teams personal", "", false),
];

pub fn instalados() -> Result<Vec<&'static App>, String> {
    if cfg!(not(windows)) {
        return Ok(APPS.iter().take(16).collect());
    }
    let t = powershell("Get-AppxPackage -AllUsers | ForEach-Object { $_.Name } | Sort-Object -Unique")?;
    let hay: Vec<&str> = t.lines().map(str::trim).collect();
    Ok(APPS.iter().filter(|a| hay.iter().any(|h| h.eq_ignore_ascii_case(a.id))).collect())
}

pub fn quitar(a: &App) -> Result<(), String> {
    powershell(&format!(
        "$n='{}'
Get-AppxProvisionedPackage -Online | Where-Object DisplayName -eq $n | ForEach-Object {{ Remove-AppxProvisionedPackage -Online -PackageName $_.PackageName | Out-Null }}
Get-AppxPackage -AllUsers -Name $n | Sort-Object PackageFullName -Unique | ForEach-Object {{ Remove-AppxPackage -Package $_.PackageFullName -AllUsers }}",
        a.id
    ))
    .map(drop)
    .map_err(|e| format!("{}: {e}", a.nombre))
}

// --- Edge

fn edge() -> Option<PathBuf> {
    let d = PathBuf::from(std::env::var_os("ProgramFiles(x86)")?).join(r"Microsoft\Edge\Application");
    d.join("msedge.exe").is_file().then_some(d)
}

pub fn hay_edge() -> bool {
    cfg!(not(windows)) || edge().is_some()
}

/// Otro navegador instalado, para no dejar el PC sin internet.
pub fn otro_navegador() -> Option<String> {
    if cfg!(not(windows)) {
        return Some("Brave".into());
    }
    let k = r"SOFTWARE\Clients\StartMenuInternet";
    [Raiz::Pc, Raiz::Usuario].iter().find_map(|r| {
        registro::claves(*r, k).into_iter().filter(|n| !n.starts_with("Microsoft Edge") && !n.starts_with("IEXPLORE")).find_map(|n| {
            let orden = registro::texto(*r, &format!(r"{k}\{n}\shell\open\command"), "")?;
            Path::new(orden.trim().trim_matches('"')).is_file().then(|| registro::texto(*r, &format!(r"{k}\{n}"), "").unwrap_or(n))
        })
    })
}

/// Usa el desinstalador del propio Edge (método de WinUtil). Conserva tus datos de Edge y WebView2, que otras apps necesitan.
pub fn quitar_edge() -> Result<(), String> {
    let Some(d) = edge() else { return Ok(()) };
    let setup = crate::limpieza::carpetas(&d).into_iter().map(|p| p.join(r"Installer\setup.exe")).filter(|p| p.is_file()).max().ok_or("No se encontró el desinstalador de Edge")?;
    // Windows solo deja usar el desinstalador si cree que todavía está el Edge antiguo
    let falso = windows().join(r"SystemApps\Microsoft.MicrosoftEdge_8wekyb3d8bbwe");
    let nueva = !falso.exists();
    let _ = std::fs::create_dir_all(&falso);
    if !falso.join("MicrosoftEdge.exe").exists() {
        std::fs::write(falso.join("MicrosoftEdge.exe"), b"").map_err(|e| format!("Windows no dejó preparar el desinstalador: {e}"))?;
    }
    let r = std::process::Command::new(setup).args(["--uninstall", "--system-level", "--force-uninstall"]).status();
    if nueva {
        let _ = std::fs::remove_dir_all(&falso);
    }
    r.map_err(|e| e.to_string())?;
    // el desinstalador a veces sigue trabajando un momento
    for _ in 0..40 {
        if edge().is_none() {
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(500));
    }
    Err("Windows no dejó quitar Edge en este PC.".into())
}

// --- OneDrive

fn onedrive() -> Option<PathBuf> {
    let instalado = registro::texto(Raiz::Usuario, r"Software\Microsoft\OneDrive", "OneDriveTrigger").is_some_and(|p| Path::new(&p).is_file())
        || std::env::var_os("LOCALAPPDATA").is_some_and(|l| PathBuf::from(l).join(r"Microsoft\OneDrive\OneDrive.exe").is_file());
    if !instalado {
        return None;
    }
    ["System32", "SysWOW64"].iter().map(|d| windows().join(d).join("OneDriveSetup.exe")).find(|p| p.is_file())
}

pub fn hay_onedrive() -> bool {
    cfg!(not(windows)) || onedrive().is_some()
}

/// Si el Escritorio o Documentos viven dentro de OneDrive, quitarlo los dejaría a medias.
pub fn carpetas_en_onedrive() -> bool {
    let k = r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders";
    ["Desktop", "Personal", "My Pictures"].iter().any(|n| registro::texto(Raiz::Usuario, k, n).is_some_and(|p| p.to_lowercase().contains("onedrive")))
}

pub fn quitar_onedrive() -> Result<(), String> {
    let Some(s) = onedrive() else { return Ok(()) };
    let _ = crate::proceso::correr("taskkill.exe", &["/F", "/IM", "OneDrive.exe"]);
    let r = std::process::Command::new(s).arg("/uninstall").status().map_err(|e| e.to_string())?;
    if r.success() || onedrive().is_none() { Ok(()) } else { Err("OneDrive no se dejó desinstalar".into()) }
}
