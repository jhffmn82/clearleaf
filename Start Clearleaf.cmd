@echo off
setlocal
cd /d "%~dp0"
where.exe node >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 24, then reopen this launcher.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Clearleaf requires Node.js 24 or later.
  pause
  exit /b 1
)
if not defined CLEARLEAF_PYTHON if exist "%~dp0.venv\Scripts\python.exe" set "CLEARLEAF_PYTHON=%~dp0.venv\Scripts\python.exe"
if not defined PORT set "PORT=4176"
echo Open http://127.0.0.1:%PORT%/ after the server starts. Keep this window open.
echo Use fictional records only. Demo imports are saved on this computer.
echo Allow time for indexing before opening a new chart. Press Ctrl+C to stop.
node serve.cjs
if errorlevel 1 (
  echo See README.md for setup and troubleshooting.
  pause
  exit /b 1
)
