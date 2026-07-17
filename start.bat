@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [YUNORA] Node.js 20.19 or newer is required.
  echo Download: https://nodejs.org/
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo [YUNORA] Installing dependencies...
  call npm install
  if errorlevel 1 goto :error
)
if not exist "dist\client\index.html" (
  echo [YUNORA] Building production files...
  call npm run build
  if errorlevel 1 goto :error
)
echo.
echo [YUNORA] Open http://localhost:8787 in your browser.
echo [YUNORA] Press Ctrl+C to stop the service.
echo.
call npm start
exit /b %errorlevel%

:error
echo [YUNORA] Startup failed. Review the message above.
pause
exit /b 1
