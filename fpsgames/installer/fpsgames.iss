; Instalador de FPSgames (Inno Setup 6)
; Se compila en GitHub Actions:  iscc /DMyVersion=1.1.0 installer\fpsgames.iss
; Espera la app ya armada con PyInstaller en dist\FPSgames\

#ifndef MyVersion
  #define MyVersion "1.1.0"
#endif

[Setup]
AppId={{7C3F2A51-9B1E-4E6D-A8C4-F95D6B2E0A17}
AppName=FPSgames
AppVersion={#MyVersion}
AppVerName=FPSgames {#MyVersion}
AppPublisher=Nova_323
AppPublisherURL=https://github.com/nofranzip/FPS-tools
AppSupportURL=https://github.com/nofranzip/FPS-tools/issues
DefaultDirName={autopf}\FPSgames
DefaultGroupName=FPSgames
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist
OutputBaseFilename=FPSgames-Setup
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\FPSgames.exe
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
UsedUserAreasWarning=no

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Messages]
es.FinishedLabel=FPSgames quedó instalado, con FFmpeg y el contador de FPS.%n%nImportante: para que el contador de FPS funcione, cierra sesión en Windows y vuelve a entrar (solo esta vez).

[Tasks]
Name: "desktopicon"; Description: "Crear un acceso directo en el escritorio"; GroupDescription: "Accesos directos:"
Name: "startup"; Description: "Abrir FPSgames al iniciar Windows"; GroupDescription: "Opciones:"; Flags: unchecked
Name: "fpsperm"; Description: "Activar el contador de FPS (agrega tu usuario a 'Usuarios del registro de rendimiento')"; GroupDescription: "Opciones:"

[Files]
Source: "..\dist\FPSgames\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "extras.ps1"; DestDir: "{app}\installer"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\FPSgames"; Filename: "{app}\FPSgames.exe"
Name: "{autodesktop}\FPSgames"; Filename: "{app}\FPSgames.exe"; Tasks: desktopicon
Name: "{userstartup}\FPSgames"; Filename: "{app}\FPSgames.exe"; Tasks: startup

[Run]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\installer\extras.ps1"" -AppDir ""{app}"" -Only webview"; StatusMsg: "Revisando WebView2 (lo que muestra la interfaz)..."; Flags: runhidden waituntilterminated
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\installer\extras.ps1"" -AppDir ""{app}"" -Only ffmpeg"; StatusMsg: "Descargando FFmpeg (capturas, clips y grabación)... puede tardar un poco"; Flags: runhidden waituntilterminated
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\installer\extras.ps1"" -AppDir ""{app}"" -Only presentmon"; StatusMsg: "Descargando PresentMon (contador de FPS)..."; Flags: runhidden waituntilterminated
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\installer\extras.ps1"" -AppDir ""{app}"" -Only permiso"; StatusMsg: "Activando el permiso para leer los FPS..."; Flags: runhidden waituntilterminated; Tasks: fpsperm
Filename: "{app}\FPSgames.exe"; Description: "Abrir FPSgames"; Flags: nowait postinstall skipifsilent runasoriginaluser

[UninstallDelete]
Type: filesandordirs; Name: "{app}\ffmpeg"
Type: filesandordirs; Name: "{app}\tools"
Type: files; Name: "{app}\instalacion.log"
