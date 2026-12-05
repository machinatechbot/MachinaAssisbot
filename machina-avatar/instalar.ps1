# Instala o avatar 3D do Machina no frontend do OpenJarvis.
#
# Como usar (PowerShell, dentro da pasta onde voce extraiu o zip):
#   powershell -ExecutionPolicy Bypass -File .\instalar.ps1
#
# Se o frontend nao estiver em C:\OpenJarvis-main\frontend:
#   powershell -ExecutionPolicy Bypass -File .\instalar.ps1 -Frontend "D:\caminho\frontend"

param([string]$Frontend = "C:\OpenJarvis-main\frontend")

$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Test-Path (Join-Path $Frontend "package.json"))) {
  Write-Host "Nao encontrei package.json em: $Frontend" -ForegroundColor Red
  Write-Host "Rode de novo informando a pasta do frontend com -Frontend." -ForegroundColor Red
  exit 1
}

$files = @(
  "public\machina.glb",
  "src\lib\machinaAvatar.ts",
  "src\components\MachinaAvatar.tsx",
  "src\machina-preview.ts",
  "machina-preview.html"
)

Write-Host ""
Write-Host "Copiando arquivos para $Frontend" -ForegroundColor Cyan
foreach ($f in $files) {
  $src = Join-Path $Here $f
  $dst = Join-Path $Frontend $f
  if (-not (Test-Path $src)) { throw "Arquivo ausente no pacote: $f" }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
  if ((Test-Path $dst) -and -not (Test-Path "$dst.bak")) { Copy-Item $dst "$dst.bak" }
  Copy-Item $src $dst -Force
  Write-Host "  OK  $f"
}

Push-Location $Frontend
try {
  # avisos do npm saem no stderr; nao queremos que isso aborte o script
  $ErrorActionPreference = "Continue"
  Write-Host ""
  Write-Host "Instalando three.js (pode levar um minuto)..." -ForegroundColor Cyan
  npm install three
  if ($LASTEXITCODE -ne 0) { throw "npm install three falhou. Confira a versao do npm (npm -v precisa ser 11.19 ou maior)." }

  # @types/three na mesma versao do three, para o TypeScript nao reclamar
  $three = Get-Content "node_modules\three\package.json" -Raw | ConvertFrom-Json
  $parts = $three.version.Split(".")
  $range = "~" + $parts[0] + "." + $parts[1] + ".0"
  npm install --save-dev "@types/three@$range"
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Versao exata do @types/three nao achada, instalando a mais recente..." -ForegroundColor Yellow
    npm install --save-dev "@types/three"
    if ($LASTEXITCODE -ne 0) { throw "npm install @types/three falhou." }
  }
}
finally {
  Pop-Location
}

Write-Host ""
Write-Host "Pronto! Para ver o avatar:" -ForegroundColor Green
Write-Host "  1. cd C:\OpenJarvis-main ; uv run jarvis gui"
Write-Host "  2. No navegador, no mesmo endereco que abriu, troque o final por /machina-preview.html"
Write-Host "     (exemplo: http://localhost:1420/machina-preview.html)"
Write-Host ""
