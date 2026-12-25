@echo off
title Machina - Parar

echo Encerrando todos os processos do Machina...

rem 1) Servidor jarvis (serve, gui), inclusive orfao sem o cmd que o abriu
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'cmd.exe','uv.exe','jarvis.exe','python.exe' -and $_.CommandLine -match 'jarvis\S* +(serve|gui)' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }"

rem 2) voice_assistant.py (assistente de voz)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -match 'voice_assistant\.py' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }"

rem 3) tray_icon.py (icone na bandeja)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -match 'tray_icon\.py' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }"

rem 4) Processos uv relacionados ao Machina
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'uv.exe' -and $_.CommandLine -match 'jarvis' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }"

rem 5) Chrome App "Machina" (somente janela app --app=...5701; nao mata outras abas Chrome)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'chrome.exe' -and $_.CommandLine -match '--app=.*(127\.0\.0\.1|localhost):5701' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }"

rem 6) App Tauri nativo (machina-desktop.exe)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'machina-desktop.exe' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }"

echo.
echo Pronto. Todos os processos do Machina foram encerrados.
echo O Ollama continua ligado de proposito, para voltar rapido.
timeout /t 3 >nul
