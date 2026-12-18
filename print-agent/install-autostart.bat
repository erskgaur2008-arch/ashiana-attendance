@echo off
title QR se Print - install auto-start
cd /d "%~dp0"
if not exist "config.json" (
  echo config.json not found. Copy config.example.json to config.json and add the agent key first.
  pause
  exit /b 1
)
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 18 or newer first.
  pause
  exit /b 1
)
echo Stopping any agent that is already running...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and ($_.CommandLine -match 'agent\.mjs' -or $_.CommandLine -match 'start-agent\.bat') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo Adding the agent to Windows Startup...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\QR se Print Agent.lnk'); $s.TargetPath='wscript.exe'; $s.Arguments='\"%~dp0run-hidden.vbs\"'; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Save()"
if errorlevel 1 (
  echo Could not create the Startup shortcut.
  pause
  exit /b 1
)
echo Starting the agent in the background...
start "" wscript.exe "%~dp0run-hidden.vbs"
echo.
echo Done. The agent now starts automatically when you log in to Windows.
echo In the admin page it should show Online within a few seconds.
echo Messages are saved in agent.log in this folder.
echo.
pause
