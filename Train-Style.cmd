@echo off
rem Train a drawing style of your own. Double-click it and follow the questions. See docs/TRAIN-STYLE.md.
chcp 65001 >nul
cd /d "%~dp0"
set "PY=python_embeded\python.exe"
if not exist "%PY%" set "PY=python"
"%PY%" -X utf8 tools\train_style.py %*
echo.
pause
