# Descarga e instala lo que FPSgames necesita. Lo ejecuta el instalador (como administrador).
#   -AppDir          carpeta donde se instalo FPSgames
#   -SkipPermission  no tocar los grupos de Windows (para pruebas)
#   -SkipWebView     no revisar WebView2 (para pruebas)
param(
  [Parameter(Mandatory = $true)][string]$AppDir,
  [string]$Only = "all",
  [switch]$SkipPermission,
  [switch]$SkipWebView
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$UA = @{ "User-Agent" = "FPSgames-Setup" }
$log = Join-Path $AppDir "instalacion.log"
function Log($m) { "$(Get-Date -Format s)  $m" | Out-File -FilePath $log -Append -Encoding utf8; Write-Host $m }
$tmp = Join-Path $env:TEMP ("fpsgames-setup-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

# ---------------------------------------------------------------- WebView2
if (($Only -in "all", "webview") -and -not $SkipWebView) {
  try {
    $key = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    $paths = "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$key",
             "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$key",
             "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$key"
    $have = $paths | Where-Object { (Get-ItemProperty -Path $_ -Name pv -ErrorAction SilentlyContinue).pv -and
                                    (Get-ItemProperty -Path $_ -Name pv).pv -ne "0.0.0.0" }
    if ($have) { Log "WebView2 ya estaba instalado" }
    else {
      Log "Instalando WebView2..."
      $wv = Join-Path $tmp "webview2.exe"
      Invoke-WebRequest -Uri "https://go.microsoft.com/fwlink/p/?LinkId=2124703" -OutFile $wv -UseBasicParsing -Headers $UA
      Start-Process -FilePath $wv -ArgumentList "/silent", "/install" -Wait
      Log "WebView2 instalado"
    }
  } catch { Log "No se pudo instalar WebView2: $_" }
}

# ---------------------------------------------------------------- FFmpeg
if ($Only -in "all", "ffmpeg") {
  try {
    $dest = Join-Path $AppDir "ffmpeg\bin"
    if (Test-Path (Join-Path $dest "ffmpeg.exe")) { Log "FFmpeg ya estaba" }
    else {
      Log "Descargando FFmpeg..."
      $zip = Join-Path $tmp "ffmpeg.zip"
      Invoke-WebRequest -Uri "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl.zip" `
        -OutFile $zip -UseBasicParsing -Headers $UA
      $ex = Join-Path $tmp "ffmpeg"
      Expand-Archive -Path $zip -DestinationPath $ex -Force
      $bin = Get-ChildItem -Path $ex -Recurse -Filter ffmpeg.exe | Select-Object -First 1
      if (-not $bin) { throw "el zip no trae ffmpeg.exe" }
      New-Item -ItemType Directory -Force -Path $dest | Out-Null
      Copy-Item -Path (Join-Path $bin.DirectoryName "*") -Destination $dest -Recurse -Force
      $lic = Get-ChildItem -Path $ex -Recurse -Filter LICENSE* | Select-Object -First 1
      if ($lic) { Copy-Item $lic.FullName (Join-Path $AppDir "ffmpeg\LICENSE.txt") -Force }
      Log "FFmpeg instalado en $dest"
    }
  } catch { Log "No se pudo instalar FFmpeg: $_  (se puede instalar despues desde Ajustes)" }
}

# ---------------------------------------------------------------- PresentMon
if ($Only -in "all", "presentmon") {
  try {
    $pm = Join-Path $AppDir "tools\PresentMon.exe"
    if (Test-Path $pm) { Log "PresentMon ya estaba" }
    else {
      Log "Descargando PresentMon..."
      New-Item -ItemType Directory -Force -Path (Split-Path $pm) | Out-Null
      $url = $null; $tag = $null
      try {
        $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/GameTechDev/PresentMon/releases/latest" -Headers $UA
        $asset = $rel.assets | Where-Object { $_.name -match '^PresentMon-[\d.]+-x64\.exe$' } | Select-Object -First 1
        if ($asset) { $url = $asset.browser_download_url; $tag = $rel.tag_name }
      } catch { Log "La API de GitHub no respondio ($_); se usa la pagina de la ultima version" }
      if (-not $url) {
        # respaldo sin API: la pagina "latest" redirige a la etiqueta de la ultima version (v2.3.0 -> PresentMon-2.3.0-x64.exe)
        $r = Invoke-WebRequest -Uri "https://github.com/GameTechDev/PresentMon/releases/latest" -UseBasicParsing -Headers $UA
        $final = if ($r.BaseResponse.ResponseUri) { $r.BaseResponse.ResponseUri.AbsoluteUri } else { $r.BaseResponse.RequestMessage.RequestUri.AbsoluteUri }
        $tag = ($final -split "/")[-1]
        $ver = $tag.TrimStart("v")
        $url = "https://github.com/GameTechDev/PresentMon/releases/download/$tag/PresentMon-$ver-x64.exe"
      }
      Invoke-WebRequest -Uri $url -OutFile $pm -UseBasicParsing -Headers $UA
      Log "PresentMon $tag instalado"
    }
  } catch { Log "No se pudo descargar PresentMon: $_  (FPSgames lo intenta de nuevo al abrir un juego)" }
}

# ---------------------------------------------------------------- permiso para leer FPS
if (($Only -in "all", "permiso") -and -not $SkipPermission) {
  try {
    # Grupo "Usuarios del registro de rendimiento" (mismo SID en cualquier idioma de Windows)
    $user = "$env:USERDOMAIN\$env:USERNAME"
    $grp = Get-LocalGroup -SID "S-1-5-32-559"
    $already = Get-LocalGroupMember -Group $grp -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $user }
    if ($already) { Log "Permiso de FPS ya estaba" }
    else { Add-LocalGroupMember -Group $grp -Member $user; Log "Permiso de FPS activado para $user" }
  } catch { Log "No se pudo activar el permiso de FPS: $_" }
}

Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
exit 0
