@echo off
rem Ecoute des canaux Telegram depuis le PC (lecture seule), SANS fenetre : chaque prono part au Worker, verdict sur le telephone.
rem Journal : resultats\canaux-pc.log. Pour arreter : "Arreter canaux PC.bat".
cd /d "%~dp0"
start "" pythonw canaux_pc.py
