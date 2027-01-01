//! Ejecuta las herramientas de Windows escondidas y con su ruta completa.
use std::path::PathBuf;
use std::process::{Command, Stdio};

pub fn windows() -> PathBuf {
    std::env::var_os("SystemRoot").map_or_else(|| PathBuf::from(r"C:\Windows"), PathBuf::from)
}

/// Una herramienta de System32, sin ventana negra.
pub fn herramienta(exe: &str) -> Command {
    let mut c = Command::new(windows().join("System32").join(exe));
    c.stdin(Stdio::null());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000); // CREATE_NO_WINDOW
    c
}

/// Ejecuta y devuelve lo que escribió; si falla, el error.
pub fn correr(exe: &str, args: &[&str]) -> Result<String, String> {
    if cfg!(not(windows)) {
        return Ok(String::new());
    }
    // abierto desde PowerShell 7, heredar sus módulos deja a Windows PowerShell sin los suyos
    let s = herramienta(exe).args(args).env_remove("PSModulePath").output().map_err(|e| format!("No se pudo abrir {exe}: {e}"))?;
    let texto = String::from_utf8_lossy(&s.stdout).trim().to_string();
    if s.status.success() {
        return Ok(texto);
    }
    let e = String::from_utf8_lossy(&s.stderr).trim().to_string();
    Err(if !e.is_empty() { e } else if !texto.is_empty() { texto } else { format!("{exe} terminó con error {:?}", s.status.code()) })
}

/// Un script propio de PowerShell. Los scripts son fijos: nunca llevan texto de fuera.
#[cfg(windows)]
pub fn powershell(script: &str) -> Result<String, String> {
    use base64::Engine;
    let todo = format!("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;try{{{script}\n}}catch{{[Console]::Error.WriteLine($_.Exception.Message);exit 1}}");
    let b: Vec<u8> = todo.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let b = base64::engine::general_purpose::STANDARD.encode(b);
    correr(r"WindowsPowerShell\v1.0\powershell.exe", &["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-OutputFormat", "Text", "-EncodedCommand", &b])
}
#[cfg(not(windows))]
pub fn powershell(_: &str) -> Result<String, String> {
    Ok(String::new())
}

/// Abre una página o una parte de Windows con el Explorador.
pub fn abrir(que: &str) {
    if cfg!(windows) {
        let _ = Command::new(windows().join("explorer.exe")).arg(que).spawn();
    }
}

pub fn punto_de_restauracion() -> Result<(), String> {
    // Windows solo deja uno al día: se levanta ese límite para este y se deja como estaba.
    powershell(
        r"$k='HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore';$n='SystemRestorePointCreationFrequency'
$v=(Get-ItemProperty $k -Name $n -ErrorAction SilentlyContinue).$n
New-ItemProperty $k -Name $n -Value 0 -PropertyType DWord -Force | Out-Null
try { Checkpoint-Computer -Description 'FPS Optimizer' -RestorePointType MODIFY_SETTINGS }
finally { if ($null -eq $v) { Remove-ItemProperty $k -Name $n } else { Set-ItemProperty $k -Name $n -Value $v } }",
    )
    .map(drop)
}
