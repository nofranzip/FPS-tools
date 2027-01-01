; Instalador de FPS Optimizer (Inno Setup 6): ISCC /DAppVersion=X.Y.Z fpsoptimizer.iss
; Con administrador y en Archivos de programa: el programa corre con permisos altos y nadie más debe poder cambiarlo.
; El respaldo de los ajustes (%ProgramData%\FPSOptimizer) no se borra, para poder deshacer si se reinstala.
#ifndef AppVersion
  #error Falta la version: ISCC /DAppVersion=X.Y.Z fpsoptimizer.iss
#endif

[Setup]
; No cambiar nunca: Windows reconoce por aquí la copia instalada.
AppId={{6E0F4B52-91C7-4D38-A4BE-2D7C0E93F1A6}
AppName=FPS Optimizer
AppVersion={#AppVersion}
AppPublisher=Nova_323 (FPS tools)
AppPublisherURL=https://github.com/nofranzip/FPS-tools
AppCopyright=GPL-3.0-only
VersionInfoVersion={#AppVersion}
PrivilegesRequired=admin
DefaultDirName={autopf}\FPS Optimizer
DisableDirPage=auto
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist
OutputBaseFilename=FPSOptimizer-Setup-x86_64
SetupIconFile=..\assets\fpsoptimizer.ico
UninstallDisplayIcon={app}\fpsoptimizer.exe
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=force

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\target\release\fpsoptimizer.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\licenses\*"; DestDir: "{app}\licenses"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\FPS Optimizer"; Filename: "{app}\fpsoptimizer.exe"
Name: "{autodesktop}\FPS Optimizer"; Filename: "{app}\fpsoptimizer.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\fpsoptimizer.exe"; Description: "{cm:LaunchProgram,FPS Optimizer}"; Flags: nowait postinstall skipifsilent runascurrentuser

[UninstallDelete]
Type: filesandordirs; Name: "{app}\descargas"

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM fpsoptimizer.exe"; Flags: runhidden; RunOnceId: "cerrar"

[Code]
function InitializeUninstall(): Boolean;
begin
  Result := True;
  if not UninstallSilent() and FileExists(ExpandConstant('{commonappdata}\FPSOptimizer\respaldo.json')) then
    Result := MsgBox('Los ajustes que pusiste se quedan como están.' + #13#10 + 'Si quieres devolverlos, abre antes FPS Optimizer y usa Deshacer.' + #13#10#13#10 + '¿Desinstalar de todas formas?', mbConfirmation, MB_YESNO) = IDYES;
end;
