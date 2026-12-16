@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js tidak dijumpai. Sila gunakan Node.js 20 atau lebih baharu.
  pause
  exit /b 1
)
set "ROOT=%~1"
if not defined ROOT (
  echo Masukkan path folder root website yang telah diextract.
  echo Contoh: C:\AZOBSS\Website
  set /p "ROOT=Folder website: "
)
set "ROOT=%ROOT:"=%"
if not defined ROOT exit /b 1
node "%~dp0APPLY-PATCH.cjs" "%ROOT%"
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
