@echo off
chcp 65001 >nul
title FPSgames
cd /d "%~dp0"

python --version >nul 2>nul
if errorlevel 1 (
  echo Instalando Python 3.12...
  winget install -e --id Python.Python.3.12 --accept-source-agreements --accept-package-agreements
  echo.
  echo Cierra esta ventana y abre Iniciar.bat de nuevo.
  pause
  exit /b
)

if not exist ".instalado" (
  echo Instalando lo que necesita FPSgames ^(solo la primera vez^)...
  python -m pip install --upgrade pip >nul
  python -m pip install -r requirements.txt
  if errorlevel 1 ( pause & exit /b )
  echo ok> .instalado
)

where ffmpeg >nul 2>nul
if errorlevel 1 if not exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe" (
  echo Instalando FFmpeg para capturas y clips...
  winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
)

start "" pythonw fpsgames.py
