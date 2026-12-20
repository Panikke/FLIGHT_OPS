$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root "backend\.venv\Scripts\python.exe"
$frontend = Join-Path $root "frontend"
$craco = Join-Path $frontend "node_modules\@craco\craco\dist\bin\craco.js"
$node = Get-Command node.exe -ErrorAction SilentlyContinue
$mongo = Get-Command mongod.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source

if (-not $mongo) {
    $mongoRoot = Join-Path $env:ProgramFiles "MongoDB\Server"
    $mongo = Get-ChildItem -LiteralPath $mongoRoot -Directory -ErrorAction SilentlyContinue |
        ForEach-Object { Join-Path $_.FullName "bin\mongod.exe" } |
        Where-Object { Test-Path -LiteralPath $_ } |
        Select-Object -First 1
}
if (-not $mongo -or -not $node -or -not (Test-Path $python) -or -not (Test-Path $craco)) {
    throw "Install the project's Python and frontend dependencies and MongoDB first. See docs/Setup-Windows.md."
}

$oldBuildPath = $env:BUILD_PATH
$oldBackendUrl = $env:REACT_APP_BACKEND_URL
Push-Location $frontend
try {
    $env:BUILD_PATH = Join-Path $root ".codex-runtime\first-recovery\site"
    $env:REACT_APP_BACKEND_URL = "."
    & $node.Source $craco build
    if ($LASTEXITCODE -ne 0) { throw "The frontend build failed." }
} finally {
    $env:BUILD_PATH = $oldBuildPath
    $env:REACT_APP_BACKEND_URL = $oldBackendUrl
    Pop-Location
}

& $python (Join-Path $PSScriptRoot "serve.py") $mongo
if ($LASTEXITCODE -ne 0) { throw "The demo server exited with code $LASTEXITCODE." }
