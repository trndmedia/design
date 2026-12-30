@echo off
rem Double-click on Windows. Keep this window open while you listen.
cd /d "%~dp0"
where npm >nul 2>nul || (echo Install Node.js first: https://nodejs.org - pick LTS - then open this again. & pause & exit /b 1)
if not exist node_modules\tesseract.js call npm install
call npm run build
call npm run preview -- --port 4199 --strictPort --open
pause
