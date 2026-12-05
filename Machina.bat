@echo off
setlocal EnableExtensions
title Machina - Iniciador

rem ================= CONFIGURACAO =================
set "RAIZ=C:\OpenJarvis-main"
set "PORTA=8000"
rem ================================================

rem Uso:  Machina.bat        inicia tudo agora
rem       Machina.bat auto   espera 20 s antes (use na inicializacao do Windows)

if /i "%~1"=="auto" (
  echo Aguardando o Windows terminar de iniciar...
  timeout /t 20 /nobreak >nul
)

rem o uv costuma ficar em %USERPROFILE%\.local\bin
set "PATH=%PATH%;%USERPROFILE%\.local\bin"

if not exist "%RAIZ%\pyproject.toml" (
  echo [ERRO] Nao encontrei o OpenJarvis em %RAIZ%
  pause
  exit /b 1
)

where uv >nul 2>&1
if errorlevel 1 (
  echo [ERRO] O comando uv nao foi encontrado.
  pause
  exit /b 1
)

rem ---------- 1) Ollama, o motor do modelo ----------
curl.exe --max-time 2 -s http://127.0.0.1:11434 >nul 2>&1
if errorlevel 1 (
  echo Iniciando o Ollama...
  powershell -NoProfile -Command "Start-Process -WindowStyle Hidden -FilePath ollama -ArgumentList serve"
  call :esperar http://127.0.0.1:11434 30 Ollama
) else (
  echo Ollama ja esta rodando.
)

rem ---------- 2) Servidor do Machina ----------
curl.exe --max-time 2 -s http://127.0.0.1:%PORTA%/health >nul 2>&1
if errorlevel 1 (
  echo Iniciando o servidor do Machina...
  start "Machina - Servidor" /min cmd /k "cd /d %RAIZ% && uv run jarvis serve --port %PORTA%"
  call :esperar http://127.0.0.1:%PORTA%/health 90 Servidor
  if errorlevel 1 (
    echo.
    echo [ERRO] O servidor nao subiu. Veja a janela Machina - Servidor na barra de tarefas.
    pause
    exit /b 1
  )
) else (
  echo Servidor ja esta rodando.
)

rem ---------- 3) Interface no navegador ----------
echo Abrindo a interface...
start "Machina - Interface" /min cmd /k "cd /d %RAIZ% && uv run jarvis gui"

echo.
echo Pronto! O Machina esta abrindo no navegador.
timeout /t 5 >nul
exit /b 0


rem ---------- sub-rotina: espera um endereco responder ----------
rem  %1 = endereco   %2 = numero maximo de tentativas   %3 = nome (para a mensagem)
:esperar
set /a N=0
:esperar_loop
curl.exe --max-time 2 -s %1 >nul 2>&1
if not errorlevel 1 exit /b 0
set /a N+=1
if %N% GEQ %2 (
  echo [AVISO] %3 nao respondeu a tempo.
  exit /b 1
)
timeout /t 2 /nobreak >nul
goto esperar_loop
