@echo off
setlocal
rem Launcher for the Kiku voice assistant.
rem Usage: run.bat [config]
rem   без аргументов - запускает помощника (npm start)
rem   с аргументом "config" - открывает интерфейс настройки (npm run configure)

cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js from https://nodejs.org
  pause
  exit /b 1
)

if "%1"=="config" (
  echo Opening configuration interface...
  call npm run configure
) else (
  echo Starting Kiku voice assistant...
  call npm start
)
