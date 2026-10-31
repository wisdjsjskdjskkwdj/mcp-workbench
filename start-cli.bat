@echo off
chcp 65001 >nul
title MCP Workbench Control Center
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  if exist "E:\nobe\node-v24.18.0-win-x64\node.exe" (
    set "PATH=E:\nobe\node-v24.18.0-win-x64;%PATH%"
  )
)

node ./micro_agent/cli_frontend.mjs
pause
