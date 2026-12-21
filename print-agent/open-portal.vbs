' Opens the QR se Print counter portal like an app window (Edge/Chrome app mode); falls back to the default browser.
Const URL = "https://erskgaur2008-arch.github.io/ashiana-attendance/qr-print-counter.html"
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
Dim cands(3)
cands(0) = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe"
cands(1) = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe"
cands(2) = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Google\Chrome\Application\chrome.exe"
cands(3) = sh.ExpandEnvironmentStrings("%LocalAppData%") & "\Google\Chrome\Application\chrome.exe"
For Each c In cands
  If fso.FileExists(c) Then
    sh.Run """" & c & """ --app=" & URL & " --window-size=1280,860", 1, False
    WScript.Quit
  End If
Next
sh.Run URL, 1, False
