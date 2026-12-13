@echo off
setlocal EnableExtensions
title Machina - Assistente Pessoal (Tauri Native)

rem ================= CONFIGURACAO =================
set "RAIZ=C:\OpenJarvis-main\MachinaAssisbot"
set "PORTA=5701"
set "TAURI_EXE=%RAIZ%\frontend\src-tauri\target\x86_64-pc-windows-gnu\release\openjarvis-desktop.exe"
set "TAURI_MSI=%RAIZ%\frontend\src-tauri\target\x86_64-pc-windows-gnu\release\bundle\msi\OpenJarvis_1.0.1_x64_en-US.msi"
rem ================================================

rem Uso:  Machina.bat        inicia tudo agora (usa .exe se existe, sen?o .msi)
rem       Machina.bat auto   espera 20s antes (para inicializacao do Windows)
rem       Machina.bat build  compila o Tauri antes de iniciar

if /i "%~1"=="build" (
  echo Compilando Tauri app...
  cd /d "%RAIZ%\frontend\src-tauri"
  cargo tauri build
  if errorlevel 1 (
    echo [ERRO] Falha ao compilar Tauri
    pause
    exit /b 1
  )
  echo Build concluido.
  goto :start_all
)

if /i "%~1"=="auto" (
  echo Aguardando o Windows terminar de iniciar...
  timeout /t 20 /nobreak >nul
)

:start_all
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
  timeout /t 5 >nul
) else (
  echo Ollama ja esta rodando.
)

rem ---------- 2) Servidor do Machina (Python FastAPI) ----------
curl.exe --max-time 2 -s http://127.0.0.1:%PORTA%/health >nul 2>&1
if errorlevel 1 (
  echo Iniciando o servidor do Machina...
  powershell -NoProfile -Command "Start-Process -WindowStyle Hidden -FilePath '%RAIZ%\.venv\Scripts\jarvis.exe' -ArgumentList 'serve --port %PORTA%' -WorkingDirectory '%RAIZ%'"
  timeout /t 5 >nul
) else (
  echo Servidor ja esta rodando.
)

rem ---------- 3) App Tauri Nativo (nao Chrome App!) ----------
echo Verificando app Tauri nativo...
if exist "%TAURI_EXE%" (
  echo Iniciando Machina Tauri nativo...
  powershell -NoProfile -Command "Start-Process -FilePath '%TAURI_EXE%' -ArgumentList '' -WorkingDirectory '%RAIZ%' -WindowStyle Normal"
  timeout /t 3 >nul
) else if exist "%TAURI_MSI%" (
  echo [AVISO] .exe nao encontrado, instalando MSI...
  msiexec /i "%TAURI_MSI%" /quiet /norestart
  timeout /t 5 >nul
  if exist "%TAURI_EXE%" (
    powershell -NoProfile -Command "Start-Process -FilePath '%TAURI_EXE%' -ArgumentList '' -WorkingDirectory '%RAIZ%' -WindowStyle Normal"
    timeout /t 3 >nul
  ) else (
    echo [ERRO] Falha ao instalar/iniciar app Tauri.
    echo Tente rodar: Machina.bat build
    timeout /t 3 >nul
  )
) else (
  echo [AVISO] App Tauri nao compilado.
  echo Compilando agora (pode levar alguns minutos na primeira vez)...
  cd /d "%RAIZ%\frontend\src-tauri"
  cargo tauri build
  if errorlevel 1 (
    echo [ERRO] Falha ao compilar Tauri.
    echo Verifique se Rust esta instalado: rustup --version
    timeout /t 3 >nul
  )
  if exist "%TAURI_EXE%" (
    powershell -NoProfile -Command "Start-Process -FilePath '%TAURI_EXE%' -ArgumentList '' -WorkingDirectory '%RAIZ%' -WindowStyle Normal"
    timeout /t 3 >nul
  ) else (
    echo [ERRO] Build sucedeu mas .exe nao encontrado.
    timeout /t 3 >nul
  )
)

rem ---------- 4) Ativar modo de escuta ativa em segundo plano ----------
echo Ativando escuta ativa ("Ei Machina")...
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden -FilePath '%RAIZ%\.venv\Scripts\python.exe' -ArgumentList 'src\openjarvis\voice_assistant.py' -WorkingDirectory '%RAIZ%'"

rem ---------- 5) System Tray Icon (Machina Assistant) ----------
echo Iniciando icone na bandeja (Machina Assistant)...
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden -FilePath '%RAIZ%\.venv\Scripts\python.exe' -ArgumentList 'src\openjarvis\tray_icon.py' -WorkingDirectory '%RAIZ%'"

rem ---------- 6) Ativar janela do avatar ----------
echo Ativando janela do avatar...
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden -FilePath '%RAIZ%\.venv\Scripts\python.exe' -ArgumentList 'src\openjarvis\avatar_control.py' -WorkingDirectory '%RAIZ%'"

echo.
echo ==========================================
echo Pronto! O Machina esta rodando NATIVO (Tauri)
echo ==========================================
echo - Servidor API: http://127.0.0.1:%PORTA%
echo - App Tauri:    %TAURI_EXE%
echo - Ollama:       http://127.0.0.1:11434
echo - Modo voz:     ouvindo "Ei Machina" (Shift+Insert)
echo - Bandeja:      icone Machina Assistant ativo
echo - Hotkey global: Ctrl+Space (precisa tauri-plugin-global-shortcut)
echo.
echo DICA: Use "Machina.bat build" para recompilar apos mudacoes no frontend.
timeout /t 5 >nul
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
