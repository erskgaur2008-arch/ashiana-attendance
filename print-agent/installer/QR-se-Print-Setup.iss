; PrintSetu Agent - Windows installer (Inno Setup 6).
; Built by .github/workflows/build-print-agent-installer.yml, which first puts node.exe, SumatraPDF.exe and
; the "PrintSetu" desktop app (Electron, renamed + printer icon) into installer\build\. Installs per user (no administrator needed).

#define AppName "PrintSetu Agent"
#define AppVersion "1.0.0"

[Setup]
AppId={{8D3F6A52-7B1C-4E0A-9F25-3C6B1E4A7D90}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Ashiana Public School
DefaultDirName={localappdata}\PrintSetu Agent
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
OutputDir=output
OutputBaseFilename=PrintSetu-Setup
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
; The "PrintSetu" desktop app (own window + tray icon) - desktop + Start menu
Name: "{userdesktop}\PrintSetu"; Filename: "{app}\app\PrintSetu.exe"; WorkingDir: "{app}\app"; IconFilename: "{app}\printer.ico"; Comment: "PrintSetu counter"
Name: "{userprograms}\PrintSetu"; Filename: "{app}\app\PrintSetu.exe"; WorkingDir: "{app}\app"; IconFilename: "{app}\printer.ico"; Comment: "PrintSetu counter"
; Print agent starts with Windows (no window)
Name: "{userstartup}\PrintSetu Agent"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\run-hidden.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\printer.ico"
Name: "{userprograms}\PrintSetu - Customer QR"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\show-qr.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\printer.ico"
Name: "{userdesktop}\PrintSetu - Customer QR"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\show-qr.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\printer.ico"
Name: "{userprograms}\PrintSetu - change printer"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\choose-printer.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\printer.ico"
Name: "{userprograms}\PrintSetu Agent - open log"; Filename: "{win}\notepad.exe"; Parameters: """{app}\agent.log"""; IconFilename: "{app}\printer.ico"

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\run-hidden.vbs"""; WorkingDir: "{app}"; Flags: nowait runhidden; StatusMsg: "Starting the print agent..."
Filename: "{app}\app\PrintSetu.exe"; WorkingDir: "{app}\app"; Description: "Open PrintSetu"; Flags: nowait postinstall skipifsilent; Check: ShouldOpenAfterWizard
Filename: "{app}\app\PrintSetu.exe"; WorkingDir: "{app}\app"; Flags: nowait; Check: IsSilentUpdate

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM ""PrintSetu.exe"""; Flags: runhidden; RunOnceId: "StopApp"
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -Command ""Get-CimInstance Win32_Process | Where-Object {{ $_.ProcessId -ne $PID -and ($_.CommandLine -match 'agent\.mjs' -or $_.CommandLine -match 'start-agent\.bat') } | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"""; Flags: runhidden; RunOnceId: "StopAgent"

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
var
  KeyPage: TInputQueryWizardPage;

procedure InitializeWizard;
begin
  KeyPage := CreateInputQueryPage(wpSelectDir, 'Enter Agent Key (Provided by Company)', 'Leave blank if updating an existing installation.', '');
  KeyPage.Add('', False);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if (PageID = KeyPage.ID) and FileExists(ExpandConstant('{app}\config.json')) then
    Result := True;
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
  AppDirEsc: String;
begin
  { Stop PrintSetu.exe and this install directory's agent process tree cleanly (no orphaned cmd.exe lock on agent.log). }
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM "PrintSetu.exe"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(2000);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM "PrintSetu.exe"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(1000);
  AppDirEsc := ExpandConstant('{app}');
  StringChangeEx(AppDirEsc, '''', '''''', True);
  Exec('powershell.exe',
    '-NoProfile -ExecutionPolicy Bypass -Command "$d=''' + AppDirEsc + '''; Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.ToLower().Contains($d.ToLower()) -and ($_.CommandLine -match ''agent\.mjs|start-agent\.bat'') } | ForEach-Object { taskkill /F /T /PID $_.ProcessId 2>$null | Out-Null }"',
    '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(500);
  Result := '';
end;

function IsSilentUpdate: Boolean;
begin
  Result := ExpandConstant('{param:UPDATE|0}') = '1';
end;

function ShouldOpenAfterWizard: Boolean;
begin
  Result := not IsSilentUpdate;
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
    { Ask which printer this PC uses on fresh installs, not during silent in-app updates. }
    if (not IsSilentUpdate) and FileExists(ExpandConstant('{app}\config.json')) then
      Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
        '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + ExpandConstant('{app}\choose-printer.ps1') + '" -NoRestart',
        ExpandConstant('{app}'), SW_SHOWNORMAL, ewWaitUntilTerminated, Code);
  end;
end;
