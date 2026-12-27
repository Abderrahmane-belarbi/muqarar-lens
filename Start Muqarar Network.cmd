@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "MUQARAR_DEV_HTTP=1"
if /i "%~1"=="--https" set "MUQARAR_DEV_HTTP="
call "%~dp0Start Muqarar Lens.cmd" --network
exit /b %errorlevel%
