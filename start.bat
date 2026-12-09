@echo off
cd /d "%~dp0"
start "" http://localhost:8072/
node serve.js
