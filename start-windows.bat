@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto NONODE
echo.
echo   RuiC Studio / Ling Ou Gong Fang
echo   --------------------------------------------
echo   Starting local server at http://127.0.0.1:8797/
echo   A minimized server window will open. Close it to stop.
echo.
start "RuiC Studio Server" /min node server.mjs
ping -n 3 127.0.0.1 >nul
start "" http://127.0.0.1:8797/
echo   If the browser could not connect, press F5 once.
echo.
pause
exit /b 0

:NONODE
echo.
echo   Node.js 20+ was not found on this computer.
echo   Install it from https://nodejs.org/ and run this file again.
echo   OR simply double-click index.html - no install needed.
echo.
pause
exit /b 1
