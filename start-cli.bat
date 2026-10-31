@echo off
chcp 65001 >nul
title MCP Workbench Control Center
cd /d "%~dp0"
node ./micro_agent/cli_frontend.mjs
pause
