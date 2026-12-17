@echo off
title QR se Print Agent
cd /d "%~dp0"
:loop
node agent.mjs
echo Agent stopped. Restarting in 10 seconds...
timeout /t 10 /nobreak >nul
goto loop
