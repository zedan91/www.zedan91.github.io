@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  python apply_policy_footer.py
) else (
  py -3 apply_policy_footer.py
)
pause
