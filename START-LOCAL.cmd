@echo off
REM jalanTerus local launcher (website only). Never installs, deploys or prints secrets.
REM Usage: double-click, or run START-LOCAL.cmd from this folder. Stop with Ctrl+C.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [missing] Node.js 22 or newer is required: https://nodejs.org/
  goto :end
)
if not exist "node_modules\" (
  echo [missing] Dependencies are not installed. Run this yourself first:  npm install
  goto :end
)
if not exist ".env.local" (
  echo [missing] .env.local not found. Copy .env.example to .env.local and fill it in.
  goto :end
)
findstr /c:"YOUR_" ".env.local" >nul
if not errorlevel 1 (
  echo [warning] .env.local still contains YOUR_... placeholders. The app will show setup messages.
)
echo Starting jalanTerus at http://127.0.0.1:3000  (Ctrl+C to stop)
echo Reminder: the Firebase backend must be deployed separately (docs\setup\02-FIREBASE-SETUP.md).
call npm run dev

:end
endlocal
pause
