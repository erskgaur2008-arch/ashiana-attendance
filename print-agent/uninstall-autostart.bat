@echo off
title PrintSetu - remove auto-start
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\PrintSetu Agent.lnk" >nul 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and ($_.CommandLine -match 'agent\.mjs' -or $_.CommandLine -match 'start-agent\.bat') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo Auto-start removed and the agent has been stopped.
pause
