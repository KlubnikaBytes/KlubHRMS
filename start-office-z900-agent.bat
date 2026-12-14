@echo off
title KlubHRMS - Office Z900 Cloud Relay Agent
cd /d "%~dp0"
echo Starting TeamOffice Z900 Office Wi-Fi to Cloud Atlas Live Sync Agent...
echo Keep this running on an office PC connected to the same Wi-Fi as the Z900 machine.
npm --prefix backend run agent:z900
pause
