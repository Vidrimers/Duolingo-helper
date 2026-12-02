@echo off
chcp 65001 >nul
node "%~dp0release.mjs" %*
if errorlevel 1 echo Release failed.
pause
