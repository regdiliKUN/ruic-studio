@echo off
cd /d "%~dp0"
if not exist "RuiCStudio.exe" goto NOEXE
echo.
echo   Creating desktop + Start menu shortcuts for RuiC Studio ...
echo.
"RuiCStudio.exe" --create-shortcut
echo.
echo   Done. A confirmation dialog shows where the shortcuts were created.
echo.
pause
exit /b 0

:NOEXE
echo.
echo   [ERROR] RuiCStudio.exe was not found in this folder.
echo   Keep this .bat next to RuiCStudio.exe and run it again.
echo.
pause
exit /b 1
