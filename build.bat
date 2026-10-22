@echo off
cd /d "%~dp0"
python -c "import PySide6, numpy, yt_dlp" 2>nul || python -m pip install --user -r requirements.txt || exit /b 1
python -m PyInstaller --version >nul 2>&1 || python -m pip install --user pyinstaller || exit /b 1
python -m PyInstaller --noconfirm --clean --onefile --windowed --name "FLOSS Radio" ^
  --paths ytmp3 --hidden-import yt_dlp --collect-submodules yt_dlp --distpath application --workpath build --specpath build floss_radio.py || exit /b 1
echo Built: %~dp0application\FLOSS Radio.exe
