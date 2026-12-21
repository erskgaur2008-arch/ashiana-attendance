; QR se Print Agent - Windows installer (Inno Setup 6).
; Built by .github/workflows/build-print-agent-installer.yml, which first puts node.exe, SumatraPDF.exe and
; the "QR se Print" desktop app (Electron, renamed + printer icon) into installer\build\. Installs per user (no administrator needed).

#define AppName "QR se Print Agent"
#define AppVersion "1.0.0"

[Setup]
AppId={{8D3F6A52-7B1C-4E0A-9F25-3C6B1E4A7D90}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Ashiana Public School
DefaultDirName={localappdata}\QR se Print Agent
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
OutputDir=output
OutputBaseFilename=QR-se-Print-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName={#AppName}
SetupIconFile=printer.ico
UninstallDisplayIcon={app}\printer.ico

[Files]
Source: "..\agent.mjs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\run-hidden.vbs"; DestDir: "{app}"; Flags: ignoreversion
Source: "build\app\*"; DestDir: "{app}\app"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "printer.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\choose-printer.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\show-qr.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "start-agent.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "build\node.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "build\SumatraPDF.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
; The "QR se Print" desktop app (own window + tray icon) - desktop + Start menu
Name: "{userdesktop}\QR se Print"; Filename: "{app}\app\QR se Print.exe"; WorkingDir: "{app}\app"; IconFilename: "{app}\printer.ico"; Comment: "QR se Print counter"
Name: "{userprograms}\QR se Print"; Filename: "{app}\app\QR se Print.exe"; WorkingDir: "{app}\app"; IconFilename: "{app}\printer.ico"; Comment: "QR se Print counter"
; Print agent starts with Windows (no window)
Name: "{userstartup}\QR se Print Agent"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\run-hidden.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\printer.ico"
Name: "{userprograms}\QR se Print - Customer QR"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\show-qr.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\printer.ico"
Name: "{userdesktop}\QR se Print - Customer QR"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\show-qr.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\printer.ico"
Name: "{userprograms}\QR se Print - change printer"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\choose-printer.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\printer.ico"
Name: "{userprograms}\QR se Print Agent - open log"; Filename: "{win}\notepad.exe"; Parameters: """{app}\agent.log"""; IconFilename: "{app}\printer.ico"

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\run-hidden.vbs"""; WorkingDir: "{app}"; Flags: nowait runhidden; StatusMsg: "Starting the print agent..."
Filename: "{app}\app\QR se Print.exe"; WorkingDir: "{app}\app"; Description: "Open QR se Print"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM ""QR se Print.exe"""; Flags: runhidden; RunOnceId: "StopApp"
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -Command ""Get-CimInstance Win32_Process | Where-Object {{ $_.ProcessId -ne $PID -and ($_.CommandLine -match 'agent\.mjs' -or $_.CommandLine -match 'start-agent\.bat') } | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"""; Flags: runhidden; RunOnceId: "StopAgent"

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
var
  KeyPage: TInputQueryWizardPage;

procedure InitializeWizard;
begin
  KeyPage := CreateInputQueryPage(wpSelectDir, 'Agent key',
    'Connect this computer to your QR se Print admin page',
    'In the app open: Admin > QR se Print > Counters > (your counter) > "Create agent key". Each PC needs its own counter and its own key. Copy the key (it starts with qpa_) and paste it below.' + #13#10 +
    'If you are updating an existing installation you can leave this empty to keep the current key.');
  KeyPage.Add('Agent key:', False);
end;

function KeyLooksValid(const K: String): Boolean;
var
  I: Integer;
  C: Char;
begin
  Result := (Length(K) >= 20) and (Length(K) <= 100) and (Copy(K, 1, 4) = 'qpa_');
  if not Result then Exit;
  for I := 1 to Length(K) do
  begin
    C := K[I];
    if not (((C >= 'a') and (C <= 'z')) or ((C >= '0') and (C <= '9')) or (C = '_')) then
    begin
      Result := False;
      Exit;
    end;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  K: String;
begin
  Result := True;
  if CurPageID = KeyPage.ID then
  begin
    K := Trim(KeyPage.Values[0]);
    if (K = '') and FileExists(ExpandConstant('{app}\config.json')) then Exit;
    if not KeyLooksValid(K) then
    begin
      MsgBox('That does not look like an agent key. Copy the whole key from the admin page (it starts with qpa_).', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  { Stop an agent that is already running so its files can be replaced. }
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM "QR se Print.exe"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec('powershell.exe',
    '-NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and ($_.CommandLine -match ''agent\.mjs'' -or $_.CommandLine -match ''start-agent\.bat'') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"',
    '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  K, Json: String;
  Code: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    K := Trim(KeyPage.Values[0]);
    if K <> '' then
    begin
      Json := '{' + #13#10 +
        '  "supabaseUrl": "https://oalfzgluqroqbbrulhpr.supabase.co",' + #13#10 +
        '  "anonKey": "sb_publishable_PND9f9FKbNrxlEakSgLKYA_5EsqLHkg",' + #13#10 +
        '  "agentKey": "' + K + '",' + #13#10 +
        '  "pollSeconds": 5' + #13#10 +
        '}' + #13#10;
      SaveStringToFile(ExpandConstant('{app}\config.json'), Json, False);
    end;
    { Ask which printer this PC uses. Runs now (config.json exists) and before the agent is started by [Run]. }
    if FileExists(ExpandConstant('{app}\config.json')) then
      Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
        '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + ExpandConstant('{app}\choose-printer.ps1') + '" -NoRestart',
        ExpandConstant('{app}'), SW_SHOWNORMAL, ewWaitUntilTerminated, Code);
  end;
end;
