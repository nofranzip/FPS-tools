; Instalador de FPSmouse (familia FPS tools)
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel user

!define APPNAME "FPSmouse"
!define VERSION "1.1.0"
!define PUBLISHER "FPS tools - Nova_323"
!define SRC "..\dist\win-unpacked"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FPSmouse"

Name "${APPNAME}"
OutFile "..\dist\FPSmouse-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\FPSmouse"
InstallDirRegKey HKCU "Software\FPSmouse" "InstallDir"
BrandingText "FPS tools · FPSmouse ${VERSION}"

!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Instalar FPSmouse"
!define MUI_WELCOMEPAGE_TEXT "FPSmouse es el programa de configuración de mouse de FPS tools: Mi mouse (DPI, sensibilidad de clic, polling, botones), CHEATS, Entrenamiento, ajustes de Windows y temas de color.$\r$\n$\r$\nFunciona sin internet."
!define MUI_FINISHPAGE_RUN "$INSTDIR\FPSmouse.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir FPSmouse ahora"

Var StartWithWindows
Var ChkStart
Var ChkDesktop
Var WantDesktop

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "..\LICENSE"
!insertmacro MUI_PAGE_DIRECTORY
Page custom OptionsPage OptionsLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Function OptionsPage
  !insertmacro MUI_HEADER_TEXT "Opciones" "Elige cómo quieres usar FPSmouse"
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateCheckbox} 0 10u 100% 12u "Crear acceso directo en el escritorio"
  Pop $ChkDesktop
  ${NSD_Check} $ChkDesktop
  ${NSD_CreateCheckbox} 0 30u 100% 12u "Iniciar FPSmouse con Windows (en la bandeja, junto al reloj)"
  Pop $ChkStart
  ${NSD_CreateLabel} 0 50u 100% 30u "Al cerrar la ventana, FPSmouse sigue activo en la bandeja del sistema. Puedes cambiar estas opciones luego desde el menú Opciones o el ícono de la bandeja."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function OptionsLeave
  ${NSD_GetState} $ChkStart $StartWithWindows
  ${NSD_GetState} $ChkDesktop $WantDesktop
FunctionEnd

Section "FPSmouse" SecMain
  ; Cerrar FPSmouse si está abierto
  nsExec::Exec 'taskkill /F /IM FPSmouse.exe'
  Sleep 500
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Desinstalar FPSmouse.exe"

  CreateDirectory "$SMPROGRAMS\FPS tools"
  CreateShortcut "$SMPROGRAMS\FPS tools\FPSmouse.lnk" "$INSTDIR\FPSmouse.exe" "" "$INSTDIR\FPSmouse.exe" 0
  CreateShortcut "$SMPROGRAMS\FPS tools\Desinstalar FPSmouse.lnk" "$INSTDIR\Desinstalar FPSmouse.exe"
  ${If} $WantDesktop == ${BST_CHECKED}
    CreateShortcut "$DESKTOP\FPSmouse.lnk" "$INSTDIR\FPSmouse.exe" "" "$INSTDIR\FPSmouse.exe" 0
  ${EndIf}
  ${If} $StartWithWindows == ${BST_CHECKED}
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.nova323.fpsmouse" '"$INSTDIR\FPSmouse.exe" --hidden'
  ${EndIf}

  WriteRegStr HKCU "Software\FPSmouse" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "FPSmouse"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\FPSmouse.exe"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Desinstalar FPSmouse.exe"'
  WriteRegStr HKCU "${UNINSTKEY}" "URLInfoAbout" "https://github.com/nofranzip/FPS-tools"
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM FPSmouse.exe'
  Sleep 500
  Delete "$SMPROGRAMS\FPS tools\FPSmouse.lnk"
  Delete "$SMPROGRAMS\FPS tools\Desinstalar FPSmouse.lnk"
  RMDir "$SMPROGRAMS\FPS tools"
  Delete "$DESKTOP\FPSmouse.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.nova323.fpsmouse"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\FPSmouse"
  RMDir /r "$INSTDIR"
SectionEnd
