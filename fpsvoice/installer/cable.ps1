# Baja VB-CABLE (el micrófono virtual) desde la página de su autor y abre su instalador.
# Solo lo ejecuta si trae una firma válida de VB-Audio (Vincent Burel).
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$dir = Join-Path $env:TEMP 'FPSVoice-cable'
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }
    New-Item $dir -ItemType Directory | Out-Null
    Invoke-WebRequest -UseBasicParsing 'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip' -OutFile "$dir\cable.zip"
    Expand-Archive "$dir\cable.zip" "$dir\cable"
} catch { Write-Error $_ -ErrorAction Continue; exit 2 }
$exe = "$dir\cable\VBCABLE_Setup_x64.exe"
$firma = Get-AuthenticodeSignature $exe
if ($firma.Status -ne 'Valid' -or $firma.SignerCertificate.Subject -notmatch 'Burel|VB-Audio') { exit 3 }
if ($env:FPSVOICE_SOLO_BAJAR) { exit 0 }
try { Start-Process $exe -Verb RunAs -Wait } catch { exit 4 }
exit 0
