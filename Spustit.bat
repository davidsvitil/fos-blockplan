@echo off
start "" http://localhost:5318/
node "%~dp0nastroje\server.mjs"
pause
