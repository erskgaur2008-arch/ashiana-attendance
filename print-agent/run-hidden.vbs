' Starts the PrintSetu agent with no window; start-agent.bat writes output to agent.log.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
d = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = d
q = Chr(34)
sh.Run q & d & "\start-agent.bat" & q, 0, False
