@echo off
setlocal EnableExtensions
title Machina - Assistente Pessoal (Tauri Native)

rem ================= LIMPEZA AUTOMATICA DE PID ORFAOS =================
rem Remove arquivos de estado antigos se o processo nao existir mais
set "CONFIG_DIR=%USERPROFILE%\.openjarvis"
if exist "%CONFIG_DIR%\server.pid" for /f "usebackq" %%A in ("%CONFIG_DIR%\server.pid") do call :limpar_pid %%A
rem ====================================================================

rem ================= CONFIGURACAO =================
rem Pasta deste arquivo; se ele foi copiado para outro lugar, a pasta padrao.
set "RAIZ=%~dp0"
set "RAIZ=%RAIZ:~0,-1%"
if not exist "%RAIZ%\src\openjarvis\server\avatar_state.py" set "RAIZ=C:\OpenJarvis-main"
set "PORTA=5701"
set "TAURI_EXE=%RAIZ%\frontend\src-tauri\target\x86_64-pc-windows-gnu\release\machina-desktop.exe"
set "TAURI_MSI=%RAIZ%\frontend\src-tauri\target\x86_64-pc-windows-gnu\release\bundle\msi\Machina_1.0.1_x64_en-US.msi"
rem ================================================

rem Uso:  Machina.bat        inicia tudo agora (recompila o app se o codigo mudou)
rem       Machina.bat auto   espera 20s antes (para inicializacao do Windows)
rem       Machina.bat build  atualiza as dependencias e recompila antes de iniciar
rem       Machina.bat config aplica o config.toml do projeto (guarda o anterior em .bak)

rem o uv costuma ficar em %USERPROFILE%\.local\bin
set "PATH=%PATH%;%USERPROFILE%\.local\bin"

rem O app le %CONFIG_DIR%\config.toml, nao o arquivo do projeto.
if /i "%~1"=="config" if exist "%CONFIG_DIR%\config.toml" move /y "%CONFIG_DIR%\config.toml" "%CONFIG_DIR%\config.toml.bak" >nul
if not exist "%CONFIG_DIR%\config.toml" (
  if not exist "%CONFIG_DIR%" mkdir "%CONFIG_DIR%"
  copy /y "%RAIZ%\configs\openjarvis\config.toml" "%CONFIG_DIR%\config.toml" >nul
  echo Configuracao da Machina aplicada.
)

if /i "%~1"=="build" (
  rem o .exe aberto e o servidor antigo travariam a atualizacao
  call "%RAIZ%\Parar-Machina.bat"
  call :compilar
  if errorlevel 1 (
    pause
    exit /b 1
  )
  goto :start_all
)

if /i "%~1"=="auto" (
  echo Aguardando o Windows terminar de iniciar...
  timeout /t 20 /nobreak >nul
)

:start_all
if not exist "%RAIZ%\pyproject.toml" (
  echo [ERRO] Nao encontrei o Machina em %RAIZ%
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

rem ---------- 2) Servidor do Machina (Python FastAPI) ----------
rem Checa se a porta ja esta ocupada por um processo orfao antes de iniciar
call :verificar_porta %PORTA%
curl.exe --max-time 2 -s http://127.0.0.1:%PORTA%/health >nul 2>&1
if errorlevel 1 (
  echo Iniciando o servidor do Machina...
  powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden -FilePath cmd -ArgumentList '/c cd /d %RAIZ% && uv run jarvis serve --port %PORTA%'"
  call :esperar http://127.0.0.1:%PORTA%/health 90 Servidor
  if errorlevel 1 (
    echo.
    echo [ERRO] O servidor nao subiu.
    pause
    exit /b 1
  )
) else (
  echo Servidor ja esta rodando.
)

rem ---------- 3) App Tauri Nativo (nao Chrome App!) ----------
echo Verificando app Tauri nativo...
call :app_desatualizado
if errorlevel 1 (
  if /i "%~1"=="auto" (
    echo [AVISO] O codigo mudou depois da ultima compilacao. Rode: Machina.bat build
  ) else (
    echo O codigo mudou depois da ultima compilacao. Recompilando...
    taskkill /IM machina-desktop.exe /F >nul 2>&1
    call :compilar
    if errorlevel 1 echo [AVISO] Abrindo a versao antiga do app.
  )
)
if exist "%TAURI_EXE%" (
  echo Iniciando Machina ^(Tauri nativo^)...
  start "" "%TAURI_EXE%"
) else if exist "%TAURI_MSI%" (
  echo [AVISO] .exe nao encontrado, instalando MSI...
  msiexec /i "%TAURI_MSI%" /quiet /norestart
  timeout /t 5 >nul
  if exist "%TAURI_EXE%" (
    start "" "%TAURI_EXE%"
  ) else (
    echo [ERRO] Falha ao instalar/iniciar app Tauri.
    echo Tente rodar: Machina.bat build
    pause
    exit /b 1
  )
) else (
  echo [AVISO] App Tauri nao compilado.
  echo Compilando agora ^(pode levar alguns minutos na primeira vez^)...
  call :compilar
  if errorlevel 1 (
    pause
    exit /b 1
  )
  if exist "%TAURI_EXE%" (
    start "" "%TAURI_EXE%"
  ) else (
    echo [ERRO] Build sucedeu mas .exe nao encontrado.
    pause
    exit /b 1
  )
)

rem ---------- 4) Assistente de voz ----------
rem O microfone so abre com o avatar flutuante ligado ou ao apertar Shift+Insert.
echo Iniciando o assistente de voz...
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden -FilePath '%RAIZ%\.venv\Scripts\python.exe' -ArgumentList 'src\openjarvis\voice_assistant.py' -WorkingDirectory '%RAIZ%'"

rem ---------- 5) System Tray Icon (Machina Assistant) ----------
echo Iniciando icone na bandeja (Machina Assistant)...
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden -FilePath '%RAIZ%\.venv\Scripts\python.exe' -ArgumentList 'src\openjarvis\tray_icon.py' -WorkingDirectory '%RAIZ%'"

echo.
echo ==========================================
echo Pronto! O Machina esta rodando NATIVO (Tauri)
echo ==========================================
echo - Servidor API: http://127.0.0.1:%PORTA%
echo - App Tauri:    %TAURI_EXE%
echo - Ollama:       http://127.0.0.1:11434
echo - Modo voz:     ligue o avatar flutuante, ou Shift+Insert
echo - Bandeja:      icone Machina Assistant ativo
echo.
echo DICA: Use "Machina.bat build" depois de atualizar o codigo.
timeout /t 5 >nul
exit /b 0

rem ---------- sub-rotina: apaga o estado de um servidor que nao existe mais ----------
:limpar_pid
tasklist /FI "PID eq %~1" 2>nul | findstr /C:"%~1" >nul && exit /b 0
echo [LIMPEZA] Removendo PID orfao %~1...
del /f /q "%CONFIG_DIR%\server.pid" "%CONFIG_DIR%\server.json" "%CONFIG_DIR%\server.lock" 2>nul
exit /b 0

rem ---------- sub-rotina: 1 se algum fonte do app e mais novo que o .exe ----------
:app_desatualizado
if not exist "%TAURI_EXE%" exit /b 0
powershell -NoProfile -Command "$exe=(Get-Item '%TAURI_EXE%').LastWriteTime; Set-Location '%RAIZ%\frontend'; $novo=Get-ChildItem -Recurse -File src,public,index.html,overlay.html,package-lock.json,src-tauri\src,src-tauri\tauri.conf.json,src-tauri\Cargo.toml -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -gt $exe } | Select-Object -First 1; if ($novo) { exit 1 }; exit 0"
exit /b %ERRORLEVEL%

rem ---------- sub-rotina: dependencias + compilacao do app ----------
:compilar
echo Atualizando as dependencias do Python (inclui a voz)...
cd /d "%RAIZ%"
call uv sync --inexact --extra desktop --extra voice --extra gpu-metrics --group desktop-native
if errorlevel 1 echo [AVISO] Algumas dependencias do Python falharam. A voz pode nao funcionar.
echo Atualizando as dependencias da interface...
cd /d "%RAIZ%\frontend"
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo [ERRO] Falha no npm install. Verifique se o Node esta instalado: node --version
  exit /b 1
)
echo Compilando o app Tauri (pode levar varios minutos)...
cd /d "%RAIZ%\frontend\src-tauri"
cargo tauri build
if errorlevel 1 (
  echo [ERRO] Falha ao compilar. Verifique se o Rust esta instalado: rustup --version
  exit /b 1
)
rem marca o .exe como mais novo que o codigo, mesmo se o cargo nao precisou religar
powershell -NoProfile -Command "(Get-Item '%TAURI_EXE%').LastWriteTime = Get-Date"
echo Build concluido.
exit /b 0

rem ---------- sub-rotina: verifica e libera a porta se ocupada por processo orfao ----------
:verificar_porta
set "PORTA_CHECK=%~1"
for /f "tokens=5" %%A in ('netstat -ano ^| findstr ":%PORTA_CHECK%" ^| findstr LISTENING') do (
  set "PID_CHECK=%%A"
  if defined PID_CHECK (
    for /f "usebackq tokens=2" %%B in (`tasklist /FI "PID eq %%A" /FO CSV ^| findstr /C:"%%A"`) do set "PROC_CHECK=%%B"
    echo Porta %PORTA_CHECK% ocupada pelo PID %%A (%%PROC_CHECK%%).
    if /i "%%PROC_CHECK%%"=="machina-desktop.exe" (
      echo O proprio machina-desktop ja esta na porta. Nada a fazer.
      exit /b 0
    )
    echo Encerrando processo orfao na porta %PORTA_CHECK%...
    taskkill /PID %%A /F >nul 2>&1
    timeout /t 2 /nobreak >nul
    echo Processo encerrado.
  )
)
exit /b 0

rem ---------- sub-rotina: espera um endereco responder ----------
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
