@echo off
chcp 65001 >nul
cd /d "%~dp0"
python -m pip install -r requirements.txt pyinstaller
python -m PyInstaller --noconfirm --onefile --windowed --name FPSgames --icon assets\icon.ico ^
  --add-data "ui.html;." --add-data "assets;assets" --collect-submodules winrt --collect-submodules webview --collect-submodules pystray --collect-all soundcard fpsgames.py
echo.
echo Listo: dist\FPSgames.exe
pause
