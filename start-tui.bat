@echo off
chcp 65001 >nul
title MCP Workbench TUI Console
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  if exist "E:\nobe\node-v24.18.0-win-x64\node.exe" (
    set "PATH=E:\nobe\node-v24.18.0-win-x64;%PATH%"
  )
)

node ./dist/tui_console.js
pause
