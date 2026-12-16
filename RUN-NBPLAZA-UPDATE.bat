@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>&1
if not errorlevel 1 (set "PY=py -3") else (set "PY=python")
%PY% --version
if errorlevel 1 (
 echo Python 3 is required. Install Python from python.org and enable PATH.
 pause
 exit /b 1
)
%PY% -c "import bs4" >nul 2>&1
if errorlevel 1 (
 echo Installing HTML parser dependency beautifulsoup4...
 %PY% -m pip install beautifulsoup4
 if errorlevel 1 goto fail
)
set "ROOT="
set /p "ROOT=Enter extracted AZOBSS website ROOT folder (contains PC-Build and lib): "
if not defined ROOT goto fail
set "ROOT=%ROOT:"=%"
choice /C PA /N /M "P = preview ZIP only, A = update original two JSON files with backup: "
if errorlevel 2 (
 %PY% "%~dp0UPDATE-NBPLAZA.py" "%ROOT%" --apply
) else (
 %PY% "%~dp0UPDATE-NBPLAZA.py" "%ROOT%"
)
if errorlevel 1 goto fail
pause
exit /b 0
:fail
echo Update not completed. Read error above. Do not deploy an incomplete patch.
pause
exit /b 1
