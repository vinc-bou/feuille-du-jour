@echo off
rem Premiere connexion a Telegram pour l'ecoute des canaux depuis le PC (numero puis code recu dans Telegram).
cd /d "%~dp0"
python canaux_pc.py --connexion
pause
