@echo off
rem Starts the server and the client in two windows, then opens the app.
cd /d "%~dp0"
start "GTM server" cmd /k "cd server && npm run dev"
start "GTM client" cmd /k "cd client && npm run dev"
timeout /t 6 >nul
start http://localhost:5173
