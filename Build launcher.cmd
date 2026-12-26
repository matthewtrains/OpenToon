@echo off
rem Builds the launcher, OpenToon.exe. Needed once, and after changes to launcher/.
cd /d "%~dp0"
node tools\port.js --launcher "%USERPROFILE%\OpenToon" || pause
