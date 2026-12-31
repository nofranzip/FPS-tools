; Instalador de FPS Voice (Inno Setup 6): ISCC /DAppVersion=X.Y.Z fpsvoice.iss
; Para el usuario, sin administrador. Los ajustes, voces y sonidos (%APPDATA%\FPSVoice) solo se
; borran al desinstalar si el usuario dice que sí.
#ifndef AppVersion
  #error Falta la version: ISCC /DAppVersion=X.Y.Z fpsvoice.iss
#endif

[Setup]
; No cambiar nunca: Windows reconoce por aquí la copia instalada.
AppId={{B3D0C1E4-7A52-4C6F-9E1D-58F2A6C97B10}
AppName=FPS Voice
AppVersion={#AppVersion}
AppPublisher=Nova_323 (FPS tools)
AppPublisherURL=https://github.com/nofranzip/FPS-tools
AppCopyright=GPL-3.0-only
VersionInfoVersion={#AppVersion}
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\FPS Voice
DisableDirPage=auto
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist
OutputBaseFilename=FPSVoice-Setup-x86_64
SetupIconFile=..\assets\fpsvoice.ico
UninstallDisplayIcon={app}\fpsvoice.exe
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=force

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\target\release\fpsvoice.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\licenses\*"; DestDir: "{app}\licenses"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\FPS Voice"; Filename: "{app}\fpsvoice.exe"
Name: "{autodesktop}\FPS Voice"; Filename: "{app}\fpsvoice.exe"; Tasks: desktopicon

[Registry]
; La escribe el programa; aquí solo se borra al desinstalar.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "FPSVoice"; Flags: dontcreatekey uninsdeletevalue

[Run]
Filename: "{app}\fpsvoice.exe"; Description: "{cm:LaunchProgram,FPS Voice}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM fpsvoice.exe"; Flags: runhidden; RunOnceId: "cerrar"

[Code]
procedure CurUninstallStepChanged(Paso: TUninstallStep);
var
  Datos: String;
begin
  Datos := ExpandConstant('{userappdata}\FPSVoice');
  if (Paso = usPostUninstall) and not UninstallSilent() and DirExists(Datos) then
    if MsgBox('¿Borrar también tus voces, sonidos y ajustes?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(Datos, True, True, True);
end;
