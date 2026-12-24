@echo off
title PrintSetu Agent
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
:loop
"%NODE%" agent.mjs >> "%~dp0agent.log" 2>&1
echo [%DATE% %TIME%] Agent stopped. Restarting in 10 seconds... >> "%~dp0agent.log"
ping -n 11 127.0.0.1 >nul
goto loop
