$files = Get-ChildItem -Recurse -Filter "*.tsx" -Path "c:\OpenJarvis-main\frontend\src" | Where-Object { $_.FullName -notlike "*.test.tsx" }

$mapping = @{
    "var(--color-error)" = "var(--hud-danger)"
    "var(--color-success)" = "var(--hud-success)"
    "var(--color-warning)" = "var(--hud-warning)"
    "var(--color-bg-secondary)" = "var(--hud-bg-secondary)"
    "var(--color-bg-tertiary)" = "var(--hud-bg-tertiary)"
    "var(--color-bg)" = "var(--hud-bg)"
    "var(--color-surface)" = "var(--hud-surface)"
    "var(--color-border-subtle)" = "var(--hud-border-subtle)"
    "var(--color-border)" = "var(--hud-border)"
    "var(--color-text-tertiary)" = "var(--hud-text-tertiary)"
    "var(--color-text-secondary)" = "var(--hud-text-dim)"
    "var(--color-text)" = "var(--hud-text)"
    "var(--color-accent-subtle)" = "var(--hud-accent-subtle)"
    "var(--color-accent)" = "var(--hud-accent)"
    "var(--color-on-accent)" = "var(--hud-text-inverse)"
    "var(--color-disabled-bg)" = "var(--hud-bg-tertiary)"
    "var(--color-accent-purple)" = "var(--hud-accent-purple)"
    "var(--color-accent-amber)" = "var(--hud-accent-amber)"
    "var(--color-accent-amber-subtle)" = "var(--hud-accent-amber-subtle)"
    "var(--color-accent-purple-subtle)" = "var(--hud-accent-purple-subtle)"
    "var(--color-accent-glow)" = "var(--hud-accent-glow)"
    "var(--color-code-bg)" = "var(--hud-code-bg)"
    "var(--color-sidebar)" = "var(--hud-bg-secondary)"
}

$count = 0
foreach ($file in $files) {
    $content = Get-Content $file.FullName -Raw
    $original = $content

    foreach ($key in $mapping.Keys) {
        $content = $content -replace [regex]::Escape($key), $mapping[$key]
    }

    if ($content -ne $original) {
        Set-Content -Path $file.FullName -Value $content -NoNewline
        $count++
        Write-Host "Updated: $($file.Name)"
    }
}
Write-Host "Total files updated: $count"