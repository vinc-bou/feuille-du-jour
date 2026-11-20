@echo off
rem Ecoute des canaux Telegram depuis le PC (lecture seule) : chaque prono part au Worker, verdict sur le telephone.
cd /d "%~dp0"
start "Canaux PC" /min python canaux_pc.py
