@echo off
rem Arrete l'ecoute des canaux Telegram lancee sans fenetre par "Canaux PC.bat".
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name like 'python%%'\" | Where-Object { $_.CommandLine -like '*canaux_pc*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo Ecoute des canaux arretee.
timeout /t 3 >nul
