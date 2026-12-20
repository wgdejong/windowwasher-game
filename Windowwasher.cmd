@echo off
rem Start Windowwasher voor jou en je vrienden. Sluit dit venster om te stoppen.
title Windowwasher server
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
call npm.cmd run start:online
echo.
echo De server is gestopt. Staat hierboven een foutmelding, lees die dan eerst.
pause
