// Ajustes de mouse de Windows (funcionan con cualquier mouse) vía SystemParametersInfo.
const { execFile } = require('child_process');

const PS_HEADER = `
$sig = @'
[DllImport("user32.dll", SetLastError=true)] public static extern bool SystemParametersInfo(uint a, uint b, int[] c, uint d);
[DllImport("user32.dll", SetLastError=true)] public static extern bool SystemParametersInfo(uint a, uint b, ref int c, uint d);
[DllImport("user32.dll", SetLastError=true)] public static extern bool SystemParametersInfo(uint a, uint b, IntPtr c, uint d);
[DllImport("user32.dll")] public static extern bool SetDoubleClickTime(uint t);
[DllImport("user32.dll")] public static extern uint GetDoubleClickTime();
[DllImport("user32.dll")] public static extern bool SwapMouseButton(bool s);
[DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
'@
$u = Add-Type -MemberDefinition $sig -Name U -Namespace W -PassThru
`;

function runPS(body) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new Error('Solo disponible en Windows'));
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', PS_HEADER + body],
      { windowsHide: true, timeout: 15000 }, (err, stdout) => err ? reject(err) : resolve(stdout.trim()));
  });
}

async function getSettings() {
  const out = await runPS(`
$speed = 0; [void]$u::SystemParametersInfo(0x70, 0, [ref]$speed, 0)
$acc = New-Object int[] 3; [void]$u::SystemParametersInfo(0x03, 0, $acc, 0)
$lines = 0; [void]$u::SystemParametersInfo(0x68, 0, [ref]$lines, 0)
$dbl = $u::GetDoubleClickTime()
$swap = $u::GetSystemMetrics(23)
@{ speed=$speed; precision=($acc[2] -ne 0); scroll=$lines; doubleClick=$dbl; swap=($swap -ne 0) } | ConvertTo-Json -Compress
`);
  return JSON.parse(out);
}

async function setSettings(s) {
  const speed = Math.min(20, Math.max(1, Math.round(Number(s.speed))));
  const scroll = Math.min(100, Math.max(1, Math.round(Number(s.scroll))));
  const dbl = Math.min(900, Math.max(200, Math.round(Number(s.doubleClick))));
  const prec = s.precision ? 1 : 0;
  const swap = s.swap ? '$true' : '$false';
  // 0x71 SETMOUSESPEED, 0x04 SETMOUSE, 0x69 SETWHEELSCROLLLINES; flags 3 = guardar + avisar
  await runPS(`
[void]$u::SystemParametersInfo(0x71, 0, [IntPtr]${speed}, 3)
$acc = New-Object int[] 3; [void]$u::SystemParametersInfo(0x03, 0, $acc, 0)
if (${prec} -eq 1) { $acc = @(6, 10, 1) } else { $acc = @(0, 0, 0) }
[void]$u::SystemParametersInfo(0x04, 0, [int[]]$acc, 3)
[void]$u::SystemParametersInfo(0x69, ${scroll}, [IntPtr]::Zero, 3)
[void]$u::SetDoubleClickTime(${dbl})
Set-ItemProperty -Path 'HKCU:\\Control Panel\\Mouse' -Name DoubleClickSpeed -Value '${dbl}'
[void]$u::SwapMouseButton(${swap})
Set-ItemProperty -Path 'HKCU:\\Control Panel\\Mouse' -Name SwapMouseButtons -Value $(if (${swap}) {'1'} else {'0'})
`);
  return getSettings();
}

module.exports = { getSettings, setSettings };
