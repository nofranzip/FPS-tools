; FPSgames's Windows installer (Inno Setup 6): FPSgames-Setup-x86_64.exe.
; Built by scripts/windows/package.ps1, which passes the version:
;   ISCC /DAppVersion=X.Y.Z [/DBinDir=...] [/DOutputDir=...] heronite.iss
;
; Per user, no administrator rights: %LOCALAPPDATA%\Programs\FPSgames, a Start
; menu shortcut, an optional desktop shortcut and an uninstaller. An installed
; copy is marked by {app}\package-format ("windows-installer"); it never has a
; portable.txt (that would make it keep its data in its own folder).
;
; The app updates itself by running the new setup with
;   /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCANCEL /WAITPID=<pid> /RELAUNCH=1
; /WAITPID=<pid>  waits (60 s at most) for that process (the running app) to
;                 exit before any file is replaced.
; /RELAUNCH=1     starts the installed FPSgames after a silent install;
;                 without it a silent install starts nothing.
; Interactive installs offer the usual "Launch FPSgames" checkbox instead.
;
; Uninstalling removes the program, its shortcuts and the registry entries
; FPSgames writes for itself (the "FPSgames" value of the user's Run key and
; HKCU\Software\Classes\heronite). The library and settings
; (%APPDATA%\heronite, %LOCALAPPDATA%\heronite) stay, unless the user answers
; Yes when an interactive uninstall asks; a silent uninstall never deletes them.

; This file is UTF-8 without a BOM (the translations): Inno Setup reads that
; since 6.3, older versions would garble the accented letters.
#if Ver < EncodeVer(6, 3, 0)
  #error Inno Setup 6.3 or later is needed to compile this script
#endif
#ifndef AppVersion
  #error Pass the version: ISCC /DAppVersion=X.Y.Z heronite.iss
#endif
#ifndef BinDir
  #define BinDir "..\..\target\release"
#endif
#ifndef OutputDir
  #define OutputDir "..\..\dist"
#endif

#define AppExe "fpsgames.exe"
#define AppUrl "https://github.com/nofranzip/FPS-tools"

[Setup]
; Never change the AppId: Windows and Setup find the installed copy by it.
AppId={{5E2B7A90-3C1D-4F8E-9A6B-2D4C8F1E7B35}
AppName=FPSgames
AppVersion={#AppVersion}
AppVerName=FPSgames {#AppVersion}
AppPublisher=Nova_323 (FPS tools)
AppPublisherURL=https://github.com/nofranzip/FPS-tools
AppSupportURL={#AppUrl}/issues
AppUpdatesURL={#AppUrl}/releases
AppCopyright=GPL-3.0-only
VersionInfoVersion={#AppVersion}
VersionInfoProductName=FPSgames
VersionInfoDescription=FPSgames Setup
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\FPSgames
DisableDirPage=auto
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutputDir}
OutputBaseFilename=FPSgames-Setup-x86_64
SetupIconFile=heronite.ico
UninstallDisplayName=FPSgames
UninstallDisplayIcon={app}\{#AppExe}
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
; A running FPSgames is closed (Restart Manager) before its files are
; replaced; the "Launch FPSgames" checkbox or /RELAUNCH=1 starts it again.
CloseApplications=yes
RestartApplications=no
; Every run writes "Setup Log <date> #<n>.txt" to the user's %TEMP%
; (/LOG="file" picks the name).
SetupLogging=yes
; Two setups at once (two update attempts) would fight over the files.
SetupMutex=FPSgamesSetup
; Inno's defaults, written out because updates rely on them: an interactive
; setup asks for the language, and an update (also the app's silent one,
; which passes no /LANG) keeps the one chosen at install.
UsePreviousLanguage=yes
ShowLanguageDialog=yes
#ifdef Sign
; package.ps1 defines the "heronite" sign tool (ISCC /Sheronite=...) when a
; code signing certificate is configured; Setup and the uninstaller are then
; signed like fpsgames.exe, heronite-epic-login.exe and heronite-ext-host.exe.
SignTool=heronite
SignedUninstaller=yes
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "german"; MessagesFile: "compiler:Languages\German.isl"
Name: "french"; MessagesFile: "compiler:Languages\French.isl"

[CustomMessages]
english.DeleteUserData=Also delete your FPSgames library, settings and cache?%n%n%1%n%2%n%nGames you installed are not in these folders and stay where they are. Choose No to keep everything for a later install.
english.PortableFolder=This folder holds a portable copy of FPSgames (portable.txt). Choose another folder, or delete portable.txt to turn that copy into an installed one.
english.CloseRunning=FPSgames is running. Close it and continue uninstalling?
english.ShortcutComment=Every game you own, in one launcher
english.OldVersion=The previous FPSgames (version 1) is installed. Uninstall it now? FPSgames 2 replaces it; your games are not touched.
english.FpsPermission=Allow the FPS counter (asks for administrator permission once; sign out and in again afterwards)
brazilianportuguese.DeleteUserData=Excluir também sua biblioteca, configurações e cache do FPSgames?%n%n%1%n%2%n%nOs jogos que você instalou não ficam nessas pastas e continuarão onde estão. Escolha Não para manter tudo para uma instalação futura.
brazilianportuguese.PortableFolder=Esta pasta contém uma cópia portátil do FPSgames (portable.txt). Escolha outra pasta ou exclua portable.txt para transformar essa cópia em uma instalação.
brazilianportuguese.CloseRunning=O FPSgames está em execução. Deseja fechá-lo e continuar a desinstalação?
brazilianportuguese.ShortcutComment=Todos os seus jogos em um só launcher
brazilianportuguese.OldVersion=O FPSgames anterior (versão 1) está instalado. Desinstalá-lo agora? O FPSgames 2 o substitui; seus jogos não são afetados.
brazilianportuguese.FpsPermission=Permitir o contador de FPS (pede permissão de administrador uma vez; saia e entre de novo depois)
spanish.DeleteUserData=¿Quieres eliminar también tu biblioteca, configuración y caché de FPSgames?%n%n%1%n%2%n%nLos juegos que has instalado no están en estas carpetas y permanecerán donde están. Elige No para conservarlo todo para una instalación futura.
spanish.PortableFolder=Esta carpeta contiene una copia portátil de FPSgames (portable.txt). Elige otra carpeta o elimina portable.txt para convertir esa copia en una instalación.
spanish.CloseRunning=FPSgames se está ejecutando. ¿Quieres cerrarlo y continuar con la desinstalación?
spanish.ShortcutComment=Todos tus juegos en un solo lanzador
spanish.OldVersion=Tienes instalado el FPSgames anterior (versión 1). ¿Desinstalarlo ahora? FPSgames 2 lo reemplaza; tus juegos no se tocan.
spanish.FpsPermission=Permitir el contador de FPS (pide permiso de administrador una vez; cierra sesión y vuelve a entrar después)
german.DeleteUserData=Auch deine FPSgames-Bibliothek, Einstellungen und den Cache löschen?%n%n%1%n%2%n%nDeine installierten Spiele befinden sich nicht in diesen Ordnern und bleiben erhalten. Wähle Nein, um alles für eine spätere Installation zu behalten.
german.PortableFolder=Dieser Ordner enthält eine portable Kopie von FPSgames (portable.txt). Wähle einen anderen Ordner oder lösche portable.txt, um diese Kopie in eine installierte Version umzuwandeln.
german.CloseRunning=FPSgames wird ausgeführt. Möchtest du es schließen und mit der Deinstallation fortfahren?
german.ShortcutComment=Alle deine Spiele in einem Launcher
german.OldVersion=Das vorherige FPSgames (Version 1) ist installiert. Jetzt deinstallieren? FPSgames 2 ersetzt es; deine Spiele bleiben unberührt.
german.FpsPermission=FPS-Zähler erlauben (fragt einmal nach Administratorrechten; danach ab- und wieder anmelden)

french.DeleteUserData=Supprimer aussi votre bibliothèque, vos paramètres et le cache de FPSgames ?%n%n%1%n%2%n%nVos jeux installés ne sont pas dans ces dossiers et resteront à leur emplacement actuel. Choisissez Non pour tout conserver en vue d’une installation ultérieure.
french.PortableFolder=Ce dossier contient une copie portable de FPSgames (portable.txt). Choisissez un autre dossier ou supprimez portable.txt pour convertir cette copie en version installée.
french.CloseRunning=FPSgames est en cours d’exécution. Le fermer et poursuivre la désinstallation ?
french.ShortcutComment=Tous vos jeux dans un seul launcher
french.OldVersion=L’ancien FPSgames (version 1) est installé. Le désinstaller maintenant ? FPSgames 2 le remplace ; vos jeux ne sont pas touchés.
french.FpsPermission=Autoriser le compteur de FPS (demande une fois les droits d’administrateur ; déconnectez-vous puis reconnectez-vous ensuite)

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "fpspermission"; Description: "{cm:FpsPermission}"

[Files]
Source: "{#BinDir}\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion
; The stores' login window, in a subfolder so fpsgames.exe is the only
; program at the top (the app looks for it there).
Source: "{#BinDir}\heronite-epic-login.exe"; DestDir: "{app}\helpers"; Flags: ignoreversion
; The extension host, which runs general extensions; also looked for there.
Source: "{#BinDir}\heronite-ext-host.exe"; DestDir: "{app}\helpers"; Flags: ignoreversion
; FFmpeg: the replay (clips) on Windows.
Source: "{#BinDir}\ffmpeg.exe"; DestDir: "{app}\helpers"; Flags: ignoreversion
; PresentMon (Intel, MIT): the FPS counter.
Source: "{#BinDir}\PresentMon.exe"; DestDir: "{app}\helpers"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "package-format"; DestDir: "{app}"; Flags: ignoreversion

[InstallDelete]
; Where older versions put the login window.
Type: files; Name: "{app}\heronite-epic-login.exe"

[Icons]
Name: "{autoprograms}\FPSgames"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; Comment: "{cm:ShortcutComment}"
Name: "{autodesktop}\FPSgames"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; Comment: "{cm:ShortcutComment}"; Tasks: desktopicon

[Registry]
; Written by the app itself (system/autostart.rs, system/protocol.rs), not by
; Setup: dontcreatekey only makes the uninstaller delete them.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "FPSgames"; Flags: dontcreatekey uninsdeletevalue
Root: HKCU; Subkey: "Software\Classes\fpsgames"; Flags: dontcreatekey uninsdeletekey

[Run]
; The FPS counter reads Windows' graphics events: the "Performance Log Users"
; group (SID S-1-5-32-559) allows it without administrator rights. Asked once,
; only on an interactive install.
Filename: "powershell.exe"; Parameters: "-NoProfile -WindowStyle Hidden -Command ""Add-LocalGroupMember -SID 'S-1-5-32-559' -Member '{computername}\{username}' -ErrorAction SilentlyContinue"""; Flags: shellexec runhidden waituntilterminated; Verb: runas; Tasks: fpspermission; Check: not WizardSilent
Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; Description: "{cm:LaunchProgram,FPSgames}"; Flags: nowait postinstall; Check: ShouldLaunch

[Code]
const
  SYNCHRONIZE = $00100000;
  WAIT_OBJECT_0 = 0;
  WAITPID_TIMEOUT_MS = 60000;

function OpenProcess(DesiredAccess: DWORD; InheritHandle: BOOL; ProcessId: DWORD): THandle;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(Handle: THandle; Milliseconds: DWORD): DWORD;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(Handle: THandle): BOOL;
  external 'CloseHandle@kernel32.dll stdcall';

{ Waits up to TimeoutMs for process Pid to exit. True when it has exited (or
  was already gone). }
function WaitForProcess(Pid: DWORD; TimeoutMs: DWORD): Boolean;
var
  Handle: THandle;
begin
  Handle := OpenProcess(SYNCHRONIZE, False, Pid);
  if Handle = 0 then begin
    Log(Format('Process %d is not running', [Pid]));
    Result := True;
    exit;
  end;
  Result := WaitForSingleObject(Handle, TimeoutMs) = WAIT_OBJECT_0;
  CloseHandle(Handle);
end;

{ /WAITPID=<pid>: the app that started this update exits first, so its
  files can be replaced. After the timeout Setup goes on: Restart Manager
  (CloseApplications) closes it if it still holds the files. }
{ FPSgames 1 (the Python version, its own installer in Program Files):
  offered to be uninstalled once, on an interactive install. }
procedure OfferOldVersionRemoval();
var
  Key, Cmd: String;
  Code: Integer;
begin
  Key := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{7C3F2A51-9B1E-4E6D-A8C4-F95D6B2E0A17}_is1';
  if not RegQueryStringValue(HKLM, Key, 'UninstallString', Cmd) then
    if not RegQueryStringValue(HKCU, Key, 'UninstallString', Cmd) then
      exit;
  Cmd := RemoveQuotes(Cmd);
  if not FileExists(Cmd) then exit;
  if MsgBox(CustomMessage('OldVersion'), mbConfirmation, MB_YESNO) = IDYES then
    ShellExec('runas', Cmd, '/SILENT /NORESTART', '', SW_SHOW, ewWaitUntilTerminated, Code);
end;

function InitializeSetup(): Boolean;
var
  Pid: Integer;
begin
  Result := True;
  if not WizardSilent() then
    OfferOldVersionRemoval();
  Pid := StrToIntDef(ExpandConstant('{param:WAITPID|0}'), 0);
  if Pid > 0 then begin
    Log(Format('Waiting for process %d to exit', [Pid]));
    if WaitForProcess(Pid, WAITPID_TIMEOUT_MS) then
      Log(Format('Process %d has exited', [Pid]))
    else
      Log(Format('Process %d still runs after %d ms; going on', [Pid, WAITPID_TIMEOUT_MS]));
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\portable.txt')) then
    Result := CustomMessage('PortableFolder');
end;

{ Interactive installs: the "Launch FPSgames" checkbox. Silent installs:
  only with /RELAUNCH=1 (the app's own updates). }
function ShouldLaunch(): Boolean;
begin
  Result := (not WizardSilent()) or (ExpandConstant('{param:RELAUNCH|0}') = '1');
end;

{ The process ids of the FPSgames started from this installation (other
  copies, like a portable one, are left alone). }
function RunningCopies(): TArrayOfInteger;
var
  Locator, Service, Procs, Proc: Variant;
  Exe, Path: String;
  I, N: Integer;
begin
  SetArrayLength(Result, 0);
  Exe := Lowercase(ExpandConstant('{app}\{#AppExe}'));
  try
    Locator := CreateOleObject('WbemScripting.SWbemLocator');
    Service := Locator.ConnectServer('.', 'root\CIMV2');
    Procs := Service.ExecQuery('SELECT ProcessId, ExecutablePath FROM Win32_Process WHERE Name = ''{#AppExe}''');
    N := 0;
    for I := 0 to Procs.Count - 1 do begin
      Proc := Procs.ItemIndex(I);
      if VarIsNull(Proc.ExecutablePath) then
        continue;
      Path := Proc.ExecutablePath;
      if Lowercase(Path) = Exe then begin
        SetArrayLength(Result, N + 1);
        Result[N] := Proc.ProcessId;
        N := N + 1;
      end;
    end;
  except
    Log('Listing running copies failed: ' + GetExceptionMessage);
  end;
end;

{ Asks each copy to quit like a plain taskkill does (WM_CLOSE: FPSgames
  saves and exits, even from the tray), then ends the ones still running
  after 10 s. }
procedure CloseCopies(Pids: TArrayOfInteger);
var
  I, Code: Integer;
begin
  for I := 0 to GetArrayLength(Pids) - 1 do begin
    Log(Format('Asking FPSgames (process %d) to quit', [Pids[I]]));
    Exec(ExpandConstant('{sys}\taskkill.exe'), Format('/PID %d', [Pids[I]]), '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
  for I := 0 to GetArrayLength(Pids) - 1 do
    if not WaitForProcess(Pids[I], 10000) then begin
      Log(Format('Process %d did not quit; ending it', [Pids[I]]));
      Exec(ExpandConstant('{sys}\taskkill.exe'), Format('/F /PID %d', [Pids[I]]), '', SW_HIDE, ewWaitUntilTerminated, Code);
      WaitForProcess(Pids[I], 5000);
    end;
end;

{ The uninstaller has no Restart Manager step: a running FPSgames would keep
  its program file. }
function InitializeUninstall(): Boolean;
var
  Pids: TArrayOfInteger;
begin
  Result := True;
  Pids := RunningCopies();
  if GetArrayLength(Pids) = 0 then
    exit;
  if not UninstallSilent() then
    if MsgBox(CustomMessage('CloseRunning'), mbConfirmation, MB_OKCANCEL) <> IDOK then begin
      Result := False;
      exit;
    end;
  CloseCopies(Pids);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Roaming, Local: String;
begin
  if (CurUninstallStep <> usPostUninstall) or UninstallSilent() then
    exit;
  Roaming := ExpandConstant('{userappdata}\fpsgames');
  Local := ExpandConstant('{localappdata}\fpsgames');
  if not DirExists(Roaming) and not DirExists(Local) then
    exit;
  if MsgBox(FmtMessage(CustomMessage('DeleteUserData'), [Roaming, Local]), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then begin
    DelTree(Roaming, True, True, True);
    DelTree(Local, True, True, True);
  end;
end;
