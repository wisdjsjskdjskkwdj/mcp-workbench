@echo off
title MCP Workbench Port Switcher
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% equ 0 goto RUN_APP

if exist "%~dp0runtime\node-v24.18.0-win-x64\node.exe" (
  set "PATH=%~dp0runtime\node-v24.18.0-win-x64;%PATH%"
  goto RUN_APP
)

if exist "%~dp0installers\node-v24.18.0-win-x64.zip" (
  echo [INFO] Initializing bundled Node.js runtime...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup_node.ps1"
  if exist "%~dp0runtime\node-v24.18.0-win-x64\node.exe" (
    set "PATH=%~dp0runtime\node-v24.18.0-win-x64;%PATH%"
    goto RUN_APP
  )
)

echo [ERROR] Node.js is required but not found.
pause
exit /b 1

:RUN_APP
node ./scripts/switch-port.mjs %*
pause
