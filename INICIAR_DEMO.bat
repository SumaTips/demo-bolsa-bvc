@echo off
cd /d "%~dp0"
node --env-file=.env server.mjs
pause
