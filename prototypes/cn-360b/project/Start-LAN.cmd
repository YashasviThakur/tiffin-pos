@echo off
cd /d "%~dp0"
"C:\Program Files\nodejs\node.exe" "%~dp0lan.cjs"
if errorlevel 1 pause
