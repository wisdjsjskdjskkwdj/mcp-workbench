@echo off
chcp 65001 >nul
title Stop MCP Workbench
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% equ 0 (
  node ./scripts/stop-daemon.mjs
  timeout /t 2 >nul
  exit /b 0
)

if exist "%~dp0runtime\node-v24.18.0-win-x64\node.exe" (
  "%~dp0runtime\node-v24.18.0-win-x64\node.exe" ./scripts/stop-daemon.mjs
  timeout /t 2 >nul
  exit /b 0
)

echo [INFO] Stopping MCP Workbench Daemon on port 43110...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :43110 ^| findstr LISTENING') do (
  taskkill /F /PID %%a >nul 2>&1
)
if exist ".workbench-daemon.lock.json" del /f /q ".workbench-daemon.lock.json" >nul 2>&1

echo [OK] MCP Workbench Daemon has been stopped.
timeout /t 2 >nul
