@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
title Muqarar Lens v1.2
set "NODE_OPTIONS="
set "NODE_PATH="
if exist "%ProgramFiles%\nodejs\node.exe" (
  "%ProgramFiles%\nodejs\node.exe" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
  if not errorlevel 1 (
    set "NODE_DIR=%ProgramFiles%\nodejs"
    goto installed
  )
)
set "NODE_DIR=%CD%\.runtime\node-v24.21.0-win-x64"
set "NODE_ZIP=.runtime\cache\node.zip"
if exist "%NODE_DIR%\.ready" if exist "%NODE_DIR%\node.exe" if exist "%NODE_DIR%\node_modules\npm\bin\npm-cli.js" goto installed
if not exist ".runtime\cache" mkdir ".runtime\cache" || goto failed
echo First launch - downloading and verifying Node.js for Windows x64 ...
if exist "%NODE_ZIP%" goto verify
curl.exe -fL --retry 3 --connect-timeout 25 --proto "=https" --proto-redir "=https" --output "%NODE_ZIP%.part" "https://nodejs.org/dist/v24.21.0/node-v24.21.0-win-x64.zip" || goto failed
move /y "%NODE_ZIP%.part" "%NODE_ZIP%" >nul || goto failed
:verify
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($env:NODE_ZIP))).Replace('-','') -ne '158f7685b44de51f6c0df1d153526cbcd3e1bc739a8dfc607721cef75de9e541'){exit 2}"
if errorlevel 2 goto invalid
if errorlevel 1 goto failed
tar.exe -xf "%NODE_ZIP%" -C .runtime || goto failed
>"%NODE_DIR%\.ready" echo 24.21.0
:installed
set "PATH=%NODE_DIR%;%PATH%"
if not defined MUQARAR_PREVIOUS_PAGES if exist "%CD%\..\muqarar-lens\outputs\pages" set "MUQARAR_PREVIOUS_PAGES=%CD%\..\muqarar-lens\outputs\pages"
"%NODE_DIR%\node.exe" scripts\setup.ts || goto failed
if /i "%~1"=="--setup-only" exit /b 0
if /i "%~1"=="--network" goto network
"%NODE_DIR%\node.exe" server\index.ts --open
if errorlevel 1 goto failed
exit /b 0
:network
title Muqarar Lens - Network
"%NODE_DIR%\node.exe" server\index.ts --network
if errorlevel 1 goto failed
exit /b 0
:invalid
echo Damaged Node.js archive. Renaming it for a fresh download on the next run.
move /y "%NODE_ZIP%" "%NODE_ZIP%.invalid" >nul
:failed
echo Setup or launch failed. Review the message above and run Start Muqarar Lens.cmd again.
if /i not "%~1"=="--setup-only" pause
exit /b 1
