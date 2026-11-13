@echo off
rem Closes Hive processes launched from this local project folder only.
powershell -NoProfile -Command "$exe=Join-Path '%~dp0' 'node_modules\electron\dist\electron.exe'; Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | Stop-Process"
