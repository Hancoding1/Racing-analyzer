@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js with npm, then run again.
  pause
  exit /b 1
)
node scripts\tasks.cjs build
pause
