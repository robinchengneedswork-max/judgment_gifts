@echo off
rem Turn the laptop's Mobile Hotspot on for the phone remote (works with no internet).
rem   hotspot.bat       on
rem   hotspot.bat off   off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File tools\hotspot.ps1 %1
pause
