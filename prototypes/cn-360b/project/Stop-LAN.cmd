@echo off
powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter 'Name=''node.exe''' | Where-Object { $_.CommandLine -match '\sE:\\CN-360B\\lan\.cjs\s*$' } | ForEach-Object { Stop-Process -Id $_.ProcessId }"
