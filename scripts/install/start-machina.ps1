# start-machina.ps1 — Verifica porta 5701 antes de iniciar o machina-desktop.exe
# Uso: .\scripts\install\start-machina.ps1

$ErrorActionPreference = "Stop"
$PORT = 5701
$EXE = "C:\OpenJarvis-main\frontend\src-tauri\target\x86_64-pc-windows-msvc\release\machina-desktop.exe"

Write-Host "=== Machina Startup Check ===" -ForegroundColor Cyan

# 1. Verifica se a porta 5701 está em uso
$conn = Get-NetTCPConnection -LocalPort $PORT -ErrorAction SilentlyContinue | Where-Object { $_.State -eq 'Listen' }

if ($conn) {
    $owner = @($conn)[0].OwningProcess
    $proc = Get-Process -Id $owner -ErrorAction SilentlyContinue
    Write-Host "Porta $PORT já está em uso pelo PID $owner ($($proc.ProcessName))" -ForegroundColor Yellow

    # Se for o próprio machina-desktop, não faz nada (já está rodando)
    if ($proc.ProcessName -eq 'machina-desktop') {
        Write-Host "machina-desktop já está rodando. Saindo." -ForegroundColor Green
        exit 0
    }

    # Servidor saudável fica; só encerra python/uv que não responde (backend órfão)
    curl.exe --max-time 2 -s "http://127.0.0.1:$PORT/health" | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "O servidor já está respondendo." -ForegroundColor Green
    } elseif ($proc.ProcessName -eq 'python' -or $proc.ProcessName -eq 'uv') {
        Write-Host "Encerrando backend órfão (PID $owner) na porta $PORT..." -ForegroundColor Yellow
        Stop-Process -Id $owner -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
        Write-Host "Processo encerrado." -ForegroundColor Green
    } else {
        Write-Host "Processo desconhecido na porta $PORT. Encerre manualmente e rode este script novamente." -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host "Porta $PORT está livre." -ForegroundColor Green
}

# 2. Verifica se machina-desktop já está rodando (sem porta)
$existing = Get-Process -Name 'machina-desktop' -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "machina-desktop já está em execução (PID $($existing.Id))." -ForegroundColor Green
    exit 0
}

# 3. Inicia o machina-desktop
Write-Host "Iniciando machina-desktop..." -ForegroundColor Cyan
Start-Process -FilePath $EXE
Write-Host "machina-desktop iniciado. Aguarde alguns segundos e teste http://127.0.0.1:$PORT/health" -ForegroundColor Green
