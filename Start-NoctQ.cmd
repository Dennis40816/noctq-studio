@echo off
rem Start NoctQ and open its page. Double-click it. See docs/GUIDE.md.
chcp 65001 >nul
cd /d "%~dp0"
echo NoctQ 啟動中，約 1 分鐘。好了會自動打開網頁，這個視窗也會自己關掉。
echo.
set "SHELL=pwsh"
where pwsh >nul 2>nul || set "SHELL=powershell"
"%SHELL%" -NoProfile -ExecutionPolicy Bypass -File Start-NoctQ.ps1 %*
if not errorlevel 1 exit /b 0
echo.
echo 沒有啟動成功，原因寫在上面。
pause
exit /b 1
