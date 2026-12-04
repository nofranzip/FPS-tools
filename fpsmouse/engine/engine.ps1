# Motor de entrada de CHEATS (Windows).
# Recibe comandos JSON por stdin (una línea por comando) y emite eventos por stdout.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$src = Get-Content -Raw -Encoding UTF8 -Path (Join-Path $PSScriptRoot 'FpsEngine.cs')
try {
  Add-Type -TypeDefinition $src -Language CSharp
} catch {
  [Console]::Out.WriteLine('err compile ' + ($_.Exception.Message -replace "`r?`n", ' '))
  [Console]::Out.Flush()
  exit 2
}

$id = [Security.Principal.WindowsIdentity]::GetCurrent()
$admin = (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
[FpsEngine]::Start($admin)

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim().Length -eq 0) { continue }
  try {
    $c = $line | ConvertFrom-Json
    switch ([string]$c.cmd) {
      'bind'     { [FpsEngine]::Bind([string]$c.id, [int]$c.btn, [string]$c.kind, [bool]$c.block, [int]$c.out, [double]$c.cps, [string]$c.steps, [string]$c.mode, [int]$c.speed) }
      'clear'    { [FpsEngine]::ClearBindings() }
      'auto'     { [FpsEngine]::Auto([bool]$c.on, [int]$c.btn, [double]$c.cps, [int]$c.limit, [int]$c.hold) }
      'run'      { [FpsEngine]::Run([string]$c.id, [string]$c.steps, [int]$c.repeat) }
      'stoprun'  { [FpsEngine]::StopRun([string]$c.id) }
      'type'     { [FpsEngine]::TypeText([string]$c.text) }
      'sens'     { [FpsEngine]::SetSensitivity([int]$c.speed, [bool]$c.precision, [int]$c.scroll, [int]$c.dbl, [bool]$c.persist) }
      'getsens'  { [FpsEngine]::GetSensitivity() }
      'debounce' { [FpsEngine]::SetDebounce([int]$c.l, [int]$c.r, [int]$c.m) }
      'dpistages' { [FpsEngine]::SetDpiStages([string]$c.speeds, [int]$c.active) }
      'record'   { [FpsEngine]::Record([bool]$c.on) }
      'cursor'   { [FpsEngine]::ReportCursor() }
      'stopall'  { [FpsEngine]::StopAll() }
      'ping'     { [FpsEngine]::Emit('pong') }
      'quit'     { $script:quit = $true }
      default    { [FpsEngine]::Emit('err comando desconocido ' + [string]$c.cmd) }
    }
  } catch {
    [FpsEngine]::Emit('err ' + ($_.Exception.Message -replace "`r?`n", ' '))
  }
  if ($script:quit) { break }
}
[FpsEngine]::Shutdown()
