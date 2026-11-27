@echo off
setlocal
cd /d "%~dp0"
rem Double-click to put Lamplit on your own Cloudflare account (deploy.mjs explains each step).
where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22 or later from https://nodejs.org/ and open this file again.
  pause
  exit /b 1
)
node -e "process.exit(+process.versions.node.split('.')[0] >= 22 ? 0 : 1)"
if errorlevel 1 (
  echo Lamplit needs Node.js 22 or later. Update it from https://nodejs.org/ and open this file again.
  pause
  exit /b 1
)
node app\deploy.mjs %*
if errorlevel 1 goto failed
pause
exit /b 0
:failed
echo The deploy did not finish. The message above says why.
pause
exit /b 1
