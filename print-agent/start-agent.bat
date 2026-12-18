@echo off
title QR se Print Agent
cd /d "%~dp0"
:loop
node agent.mjs
echo Agent stopped. Restarting in 10 seconds...
ping -n 11 127.0.0.1 >nul
goto loop
