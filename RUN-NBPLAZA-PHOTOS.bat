@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>&1
if errorlevel 1 (
  set "PY=python"
) else (
  set "PY=py -3"
)
%PY% -c "import PIL, bs4" >nul 2>&1
if errorlevel 1 (
  echo Installing required Pillow and BeautifulSoup packages...
  %PY% -m pip install Pillow beautifulsoup4
  if errorlevel 1 goto end
)
:menu
cls
echo AZOBSS - NB Plaza Laptop Photo Recovery
echo 1. Download missing photo candidates and open review
echo 2. Apply approved photos from approvals.json
echo 3. Audit current photo coverage
echo 4. Exit
choice /C 1234 /N /M "Select: "
if errorlevel 4 goto end
if errorlevel 3 goto audit
if errorlevel 2 goto apply
%PY% UPDATE-NBPLAZA-PHOTOS.py preview
if exist "%USERPROFILE%\AZOBSS-NBPLAZA-PHOTO-REVIEW\review.html" start "" "%USERPROFILE%\AZOBSS-NBPLAZA-PHOTO-REVIEW\review.html"
pause
goto menu
:apply
set "APPROVAL="
set /p "APPROVAL=Full path to exported approvals.json (without quotes): "
if not defined APPROVAL goto menu
%PY% UPDATE-NBPLAZA-PHOTOS.py apply --approvals "%APPROVAL%"
pause
goto menu
:audit
%PY% UPDATE-NBPLAZA-PHOTOS.py audit
pause
goto menu
:end
endlocal
