@echo off
rem Bring NoctQ to the newest version from GitHub and restart it. Double-click it. See docs/GUIDE.md.
chcp 65001 >nul
cd /d "%~dp0"
echo 正在從 GitHub 更新 NoctQ，約 2 分鐘。你的圖片、設定、畫風和訓練都不會動到。
echo.
set "SHELL=pwsh"
where pwsh >nul 2>nul || set "SHELL=powershell"
rem In one line, because the update may replace this file while it runs.
"%SHELL%" -NoProfile -ExecutionPolicy Bypass -File Update-NoctQ.ps1 %* && (echo. & echo 更新好了。到網頁按 Ctrl+F5。 & pause & exit /b 0) || (echo. & echo 沒有更新成功，原因寫在上面。 & pause & exit /b 1)
