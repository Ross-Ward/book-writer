@echo off
rem Starts Book Writer and opens it in your browser.
cd /d "%~dp0"
start "" "http://127.0.0.1:5180"
node server.mjs
pause
