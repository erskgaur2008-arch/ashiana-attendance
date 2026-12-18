@echo off
title QR se Print Agent
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
:loop
"%NODE%" agent.mjs
echo Agent stopped. Restarting in 10 seconds...
ping -n 11 127.0.0.1 >nul
goto loop
