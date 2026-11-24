@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uploadMiniProgram.ps1" %*
exit /b %errorlevel%
