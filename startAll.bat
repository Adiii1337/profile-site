@echo off
setlocal enableextensions enabledelayedexpansion

echo ============================================
echo   Updating and Starting Profile Website
echo ============================================

REM Move into the folder where this .bat file lives
cd /d %~dp0

REM Ensure db folder exists
if not exist db (
  echo [*] Creating db folder...
  mkdir db
)

REM Install / update dependencies
echo [*] Installing / updating dependencies...
call npm install
if errorlevel 1 (
  echo [!] npm install failed. Check the error above.
  echo     Tip: run "npm install sqlite@^5 sqlite3@^5"
  echo     Then re-run this script.
  goto :END
)

REM Stop any old node servers
echo [*] Stopping old node processes (if any)...
taskkill /F /IM node.exe >nul 2>&1

REM Start server with nodemon in a new window
echo [*] Starting server with nodemon...
start "Profile Server" cmd /k "npx nodemon server.js"

REM Wait a few seconds for the server to boot
echo [*] Waiting for server to boot...
timeout /t 5 >nul

REM Open site
echo [*] Opening http://localhost:3000 ...
start "" http://localhost:3000

echo ============================================
echo   Done. The server window stays open.
echo ============================================

:END
pause
