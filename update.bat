@echo off
rem Updates EmergencyPlus to the latest version. A backup is taken first; your data is kept.
cd /d "%~dp0"
echo 1/3  Backing up your data first...
docker compose run --rm backup now
if errorlevel 1 (
  echo The backup failed, so the update was not started. Run start.bat, then try again.
  pause
  exit /b 1
)
echo 2/3  Downloading the latest version...
git pull
if errorlevel 1 (
  echo Could not download the update. Check the internet connection and try again.
  pause
  exit /b 1
)
echo      Getting the version already built on GitHub (so this PC does not have to build it)...
if exist prebuilt rmdir /s /q prebuilt
if exist prebuilt.zip del /q prebuilt.zip
set "BR="
set "WANT="
set "HAVE="
for /f "delims=" %%b in ('git rev-parse --abbrev-ref HEAD') do set "BR=%%b"
git fetch -q origin "refs/heads/prebuilt/%BR%" 2>nul
if errorlevel 1 goto noprebuilt
git archive --format=zip -o prebuilt.zip FETCH_HEAD
if errorlevel 1 goto noprebuilt
mkdir prebuilt
tar -xf prebuilt.zip -C prebuilt
del /q prebuilt.zip
rem Use it only if it was built from exactly this source.
for /f "delims=" %%s in ('git ls-tree HEAD server web package.json package-lock.json ^| git hash-object --stdin') do set "WANT=%%s"
if exist prebuilt\STAMP set /p HAVE=<prebuilt\STAMP
if not "%HAVE%"=="%WANT%" (
  echo      The ready version is not finished for this update yet: building here instead, slower.
  rmdir /s /q prebuilt
  goto prebuiltdone
)
echo      Ready version found.
goto prebuiltdone
:noprebuilt
echo      No ready version on GitHub: building here instead (slower).
if exist prebuilt rmdir /s /q prebuilt
if exist prebuilt.zip del /q prebuilt.zip
:prebuiltdone
echo 3/3  Restarting with the new version...
docker compose up -d --build
if errorlevel 1 (
  echo Something went wrong while restarting. Run start.bat.
  pause
  exit /b 1
)
echo Update complete.
pause
