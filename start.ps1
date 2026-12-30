param(
    [switch]$OpenBrowser,
    [int]$Port = 8000,
    [switch]$Reload
)

$ErrorActionPreference = "Stop"
$url = "http://127.0.0.1:$Port"

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    Write-Error "Python is required to run WordAtlas."
    exit 1
}

Write-Host "Starting WordAtlas (FastAPI + SQLite) at $url ..." -ForegroundColor Cyan

if ($OpenBrowser) {
    Start-Process $url
}

$argsList = @("-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", "$Port")
if ($Reload) {
    $argsList += "--reload"
}

& python @argsList
