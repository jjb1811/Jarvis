Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

' Run the batch file completely hidden (0 = hidden window)
batPath = fso.GetParentFolderName(WScript.ScriptFullName) & "\Start-Jarvis.bat"
WshShell.Run """" & batPath & """", 0, False

Set WshShell = Nothing
Set fso = Nothing
