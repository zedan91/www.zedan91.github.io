@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
 echo Node.js diperlukan.
 pause
 exit /b 1
)
set "ROOT=%~1"
if not defined ROOT set /p "ROOT=Masukkan folder root website yang telah diextract: "
set "ROOT=%ROOT:"=%"
if not defined ROOT exit /b 1
node "%~dp0APPLY-NAV-FIX.cjs" "%ROOT%"
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
