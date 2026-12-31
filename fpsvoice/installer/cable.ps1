# Baja VB-CABLE (el micrófono virtual) desde la página de su autor y abre su instalador.
# Solo lo ejecuta si trae una firma válida de VB-Audio (Vincent Burel).
# Sin comillas dobles: el script viaja como argumento y Windows se las come.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$dir = Join-Path $env:TEMP 'FPSVoice-cable'
$zip = Join-Path $dir 'cable.zip'
$exe = Join-Path $dir 'cable\VBCABLE_Setup_x64.exe'
$base = 'https://download.vb-audio.com/Download_CABLE/'
$paquete = 'VBCABLE_Driver_Pack46.zip'
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }
    New-Item $dir -ItemType Directory | Out-Null
    # el paquete cambia de número con cada versión: se toma el mayor que ofrezca la página
    try {
        $pagina = (Invoke-WebRequest -UseBasicParsing 'https://vb-audio.com/Cable/').Content
        $n = [regex]::Matches($pagina, 'VBCABLE_Driver_Pack(\d+)\.zip') | ForEach-Object { [int]$_.Groups[1].Value } | Sort-Object | Select-Object -Last 1
        if ($n -gt 46) { $paquete = 'VBCABLE_Driver_Pack' + $n + '.zip' }
    } catch { }
    Invoke-WebRequest -UseBasicParsing ($base + $paquete) -OutFile $zip
    Expand-Archive $zip (Join-Path $dir 'cable')
} catch { Write-Output $_; exit 2 }
$firma = Get-AuthenticodeSignature $exe
if ($firma.Status -ne 'Valid' -or $firma.SignerCertificate.Subject -notmatch 'Burel|VB-Audio') { exit 3 }
if ($env:FPSVOICE_SOLO_BAJAR) { exit 0 }
try { Start-Process $exe -Verb RunAs -Wait } catch { exit 4 }
exit 0
