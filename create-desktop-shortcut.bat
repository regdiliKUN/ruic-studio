@echo off
cd /d "%~dp0"
if not exist "RuiCStudio.exe" goto NOEXE
echo.
echo   Creating a desktop shortcut for RuiC Studio ...
echo.
"RuiCStudio.exe" --create-shortcut
echo.
echo   Done. Right-click the new shortcut on your desktop and choose
echo   "Open file location" to jump straight to this folder.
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
