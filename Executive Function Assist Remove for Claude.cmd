@echo off
title Executive Function Assist Remove for Claude
setlocal
where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(Number(process.versions.node.split(String.fromCharCode(46))[0])>=18?0:1)"
if errorlevel 1 goto nonode
node "%~dp0scripts\setup.js" --remove
goto end
:nonode
echo.
echo Executive Function Assist needs Node.js, version 18 or later. It is a free program from nodejs.org.
echo Open nodejs.org in your browser (not the app store that comes with Windows), download the version marked LTS
echo and install it with the default choices.
echo Then double-click this file again.
:end
echo.
pause
