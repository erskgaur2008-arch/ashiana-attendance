@echo off
title QR se Print - install auto-start
cd /d "%~dp0"
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"

if not exist "config.json" (
  echo config.json not found. Copy config.example.json to config.json and add the agent key first.
  pause
  exit /b 1
)
if not exist "agent.mjs" (
  echo agent.mjs not found. Run this file from inside the print-agent folder.
  pause
  exit /b 1
)
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 18 or newer first.
  pause
  exit /b 1
)

echo [1/5] Stopping any agent that is already running...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and ($_.CommandLine -match 'agent\.mjs' -or $_.CommandLine -match 'start-agent\.bat') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"

echo [2/5] Updating start-agent.bat and run-hidden.vbs...
(
  echo @echo off
  echo title QR se Print Agent
  echo cd /d "%%~dp0"
  echo :loop
  echo node agent.mjs
  echo echo Agent stopped. Restarting in 10 seconds...
  echo ping -n 11 127.0.0.1 ^>nul
  echo goto loop
) > "start-agent.bat"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$q=[char]34; $l=@(\"' Starts the QR se Print agent with no window; output goes to agent.log.\",'Set sh = CreateObject(\"WScript.Shell\")','Set fso = CreateObject(\"Scripting.FileSystemObject\")','d = fso.GetParentFolderName(WScript.ScriptFullName)','sh.CurrentDirectory = d','q = Chr(34)','sh.Run \"cmd /c \" & q & q & d & \"\\start-agent.bat\" & q & \" >> \" & q & d & \"\\agent.log\" & q & \" 2>&1\" & q, 0, False'); Set-Content -Path 'run-hidden.vbs' -Value $l -Encoding ASCII"
if not exist "run-hidden.vbs" (
  echo Could not create run-hidden.vbs.
  pause
  exit /b 1
)

echo [3/5] Cleaning old Startup entries...
del /q "%STARTUP%\*start-agent*" "%STARTUP%\*install-autostart*" "%STARTUP%\QR se Print Agent.lnk" >nul 2>&1

echo [4/5] Adding the agent to Windows Startup...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:STARTUP+'\QR se Print Agent.lnk'); $s.TargetPath='wscript.exe'; $s.Arguments='\"%~dp0run-hidden.vbs\"'; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Save()"
if not exist "%STARTUP%\QR se Print Agent.lnk" (
  echo Could not create the Startup shortcut in: %STARTUP%
  pause
  exit /b 1
)

echo [5/5] Starting the agent in the background...
start "" wscript.exe "%~dp0run-hidden.vbs"

echo.
echo Done. Startup shortcut created:
echo   %STARTUP%\QR se Print Agent.lnk
echo The agent starts automatically when you log in to Windows, with no window.
echo In the admin page it should show Online within a few seconds.
echo Messages are saved in agent.log in this folder.
echo.
pause
