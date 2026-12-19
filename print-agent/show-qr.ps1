# Opens this counter's customer QR page (download / print the QR) in the default browser.
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
Add-Type -AssemblyName System.Windows.Forms
$f = Join-Path $dir 'station.json'
if (-not (Test-Path $f)) { [void][System.Windows.Forms.MessageBox]::Show("This computer has not connected yet. Wait a minute until it shows Online in the admin page, then try again.", 'QR se Print', 'OK', 'Information'); exit 0 }
try { $st = (Get-Content $f -Raw -Encoding UTF8).TrimStart([char]0xFEFF) | ConvertFrom-Json } catch { $st = $null }
if (-not $st -or -not $st.id) { [void][System.Windows.Forms.MessageBox]::Show("Counter details are missing. Restart the computer or wait a minute and try again.", 'QR se Print', 'OK', 'Warning'); exit 0 }
$url = 'https://erskgaur2008-arch.github.io/ashiana-attendance/qr.html?c=' + [uri]::EscapeDataString([string]$st.id) + '&n=' + [uri]::EscapeDataString([string]$st.name)
Start-Process $url
