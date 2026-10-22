@echo off
cd /d "%~dp0"
python -c "import PySide6, numpy" 2>nul || python -m pip install --user -r requirements.txt || exit /b 1
python floss_radio.py
