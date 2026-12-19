# Lets the user pick which printer this PC's QR se Print agent uses. Saves it to config.json and restarts the agent.
param([switch]$NoRestart)
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfgPath = Join-Path $dir 'config.json'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
trap { [void][System.Windows.Forms.MessageBox]::Show('Printer window could not open: ' + $_.Exception.Message, 'QR se Print', 'OK', 'Error'); exit 1 }
if (-not (Test-Path $cfgPath)) { [void][System.Windows.Forms.MessageBox]::Show('config.json not found. Run the setup first.', 'QR se Print', 'OK', 'Error'); exit 1 }
$cfg = (Get-Content $cfgPath -Raw -Encoding UTF8).TrimStart([char]0xFEFF) | ConvertFrom-Json
try { $printers = @(Get-Printer | Sort-Object Name | ForEach-Object { $_.Name }) } catch { $printers = @() }
if ($printers.Count -eq 0) { [void][System.Windows.Forms.MessageBox]::Show('No printer found on this computer. Install your printer, then run "QR se Print - change printer" from the Start menu.', 'QR se Print', 'OK', 'Warning'); exit 0 }
$defaultName = ''
try { $defaultName = (Get-CimInstance Win32_Printer | Where-Object { $_.Default }).Name } catch {}
$f = New-Object System.Windows.Forms.Form
$f.Text = 'QR se Print - choose printer'; $f.Size = New-Object System.Drawing.Size(460, 210); $f.StartPosition = 'CenterScreen'; $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.TopMost = $true
$l = New-Object System.Windows.Forms.Label; $l.Text = 'Which printer should this computer use for QR se Print?'; $l.Location = New-Object System.Drawing.Point(15, 15); $l.Size = New-Object System.Drawing.Size(420, 25); $f.Controls.Add($l)
$c = New-Object System.Windows.Forms.ComboBox; $c.DropDownStyle = 'DropDownList'; $c.Location = New-Object System.Drawing.Point(15, 50); $c.Size = New-Object System.Drawing.Size(415, 25)
foreach ($p in $printers) { [void]$c.Items.Add($p) }
$pick = if ($cfg.printerName -and ($printers -contains $cfg.printerName)) { $cfg.printerName } elseif ($defaultName -and ($printers -contains $defaultName)) { $defaultName } else { $printers[0] }
$c.SelectedItem = $pick; $f.Controls.Add($c)
$ok = New-Object System.Windows.Forms.Button; $ok.Text = 'Save'; $ok.Location = New-Object System.Drawing.Point(255, 110); $ok.Size = New-Object System.Drawing.Size(80, 30); $ok.DialogResult = 'OK'; $f.Controls.Add($ok); $f.AcceptButton = $ok
$cn = New-Object System.Windows.Forms.Button; $cn.Text = 'Skip'; $cn.Location = New-Object System.Drawing.Point(350, 110); $cn.Size = New-Object System.Drawing.Size(80, 30); $cn.DialogResult = 'Cancel'; $f.Controls.Add($cn); $f.CancelButton = $cn
if ($f.ShowDialog() -ne 'OK' -or -not $c.SelectedItem) { exit 0 }
$cfg | Add-Member -NotePropertyName printerName -NotePropertyValue ([string]$c.SelectedItem) -Force
[System.IO.File]::WriteAllText($cfgPath, ($cfg | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))
if (-not $NoRestart) {
  # Restart the agent so the new printer is used right away.
  Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and ($_.CommandLine -match 'agent\.mjs' -or $_.CommandLine -match 'start-agent\.bat') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 1
  Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList ('"' + (Join-Path $dir 'run-hidden.vbs') + '"') -WorkingDirectory $dir
}
[void][System.Windows.Forms.MessageBox]::Show("Printer saved: " + $c.SelectedItem, 'QR se Print', 'OK', 'Information')
