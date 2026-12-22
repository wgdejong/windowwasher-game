@echo off
rem Starts Windowwasher for you and your friends. Close this window to stop.
title Windowwasher server
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
call npm.cmd run start:online
echo.
echo The server has stopped. If there is an error message above, read that first.
pause
