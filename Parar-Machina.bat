@echo off
title Machina - Parar

echo Encerrando o servidor e a interface do Machina...

rem Fecha as janelas do Machina e tudo que roda dentro delas (uv, python, node).
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'jarvis (serve|gui)' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }"

echo.
echo Pronto. O Ollama continua ligado de proposito, para voltar rapido.
timeout /t 3 >nul
