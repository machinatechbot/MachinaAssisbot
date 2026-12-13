$ErrorActionPreference = 'Stop'

$configDir = if ($env:OPENJARVIS_PREFLIGHT_CONFIG_DIR) {
    $env:OPENJARVIS_PREFLIGHT_CONFIG_DIR
} else {
    Join-Path $env:USERPROFILE '.openjarvis'
}

$pidFile = Join-Path $configDir 'server.pid'
$stateFile = Join-Path $configDir 'server.json'
$identityFile = Join-Path $configDir 'server.identity.json'

function Remove-StaleServerState {
    param([string]$Reason)

    foreach ($file in @($pidFile, $stateFile, $identityFile)) {
        if (Test-Path -LiteralPath $file) {
            Remove-Item -LiteralPath $file -Force
        }
    }

    Write-Host "[Machina preflight] Registro orfao removido: $Reason"
}

if (-not (Test-Path -LiteralPath $pidFile)) {
    if (Test-Path -LiteralPath $stateFile) {
        Remove-StaleServerState 'server.pid ausente'
    } else {
        Write-Host '[Machina preflight] Nenhum registro antigo encontrado.'
    }
    exit 0
}

$pidText = (Get-Content -LiteralPath $pidFile -Raw).Trim()
$registeredPid = 0
if (-not [int]::TryParse($pidText, [ref]$registeredPid) -or $registeredPid -le 0) {
    Remove-StaleServerState 'PID invalido'
    exit 0
}

$process = Get-Process -Id $registeredPid -ErrorAction SilentlyContinue
if ($null -eq $process) {
    Remove-StaleServerState "PID $registeredPid nao esta ativo"
    exit 0
}

try {
    $commandLine = (Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $registeredPid" -ErrorAction Stop).CommandLine
} catch {
    Write-Host "[Machina preflight] Nao foi possivel verificar o PID $registeredPid; registro preservado."
    exit 0
}

if ([string]::IsNullOrWhiteSpace($commandLine)) {
    Write-Host "[Machina preflight] Linha de comando do PID $registeredPid indisponivel; registro preservado."
    exit 0
}

if ($commandLine -notmatch '(?i)(jarvis(\.exe)?|openjarvis).*serve') {
    Remove-StaleServerState "PID $registeredPid pertence a outro processo"
    exit 0
}

Write-Host "[Machina preflight] Servidor jarvis ativo encontrado (PID $registeredPid)."
