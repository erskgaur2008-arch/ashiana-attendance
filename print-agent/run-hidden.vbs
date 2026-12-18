' Starts the QR se Print agent with no window; output goes to agent.log.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
d = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = d
q = Chr(34)
sh.Run "cmd /c " & q & q & d & "\start-agent.bat" & q & " >> " & q & d & "\agent.log" & q & " 2>&1" & q, 0, False
