@echo off
rem EmergencyPlus AI Growth - installs or updates the cloud engine on the clinic's OWN Cloudflare account.
rem The clinic computer still opens no port: the engine receives WhatsApp / Messenger / Instagram / call webhooks,
rem and EmergencyPlus collects them from it. See docs\AI-GROWTH-OPERATIONS.md before running this.
chcp 65001 >nul
cd /d "%~dp0"
docker info >nul 2>&1
if errorlevel 1 (
  echo Docker Desktop is not running. Start it, wait until it is ready, then run this again.
  pause
  exit /b 1
)
echo.
echo === EmergencyPlus AI Growth - cloud engine ===
echo You need (docs\AI-GROWTH-OPERATIONS.md, step 1):
echo   - A Cloudflare account, and an API token with: Workers Scripts - Edit, D1 - Edit, Account Settings - Read.
echo   - The Account ID (Cloudflare dashboard, right side of the Workers page).
echo The token is used only for this run and is not saved anywhere.
echo.
set "CLOUDFLARE_API_TOKEN="
set /p "CLOUDFLARE_API_TOKEN=Cloudflare API token: "
set "CLOUDFLARE_ACCOUNT_ID="
set /p "CLOUDFLARE_ACCOUNT_ID=Cloudflare Account ID: "
if "%CLOUDFLARE_API_TOKEN%"=="" goto missing
if "%CLOUDFLARE_ACCOUNT_ID%"=="" goto missing
docker run --rm -it -v "%cd%\growth-engine:/app" -e CLOUDFLARE_API_TOKEN -e CLOUDFLARE_ACCOUNT_ID -e RESET_SYNC node:22-bookworm-slim sh /app/scripts/deploy.sh
if errorlevel 1 (
  echo.
  echo The engine was not installed. Read the messages above (usually the token permissions), then run this again.
  pause
  exit /b 1
)
set "CLOUDFLARE_API_TOKEN="
pause
exit /b 0

:missing
echo Both values are needed. Nothing was changed.
pause
exit /b 1
