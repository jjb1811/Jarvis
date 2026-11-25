# Install Piper TTS into the same uv environment Jarvis uses, and download
# the free en_GB-jarvis voice model.
#
# Run from the Jarvis repo root in PowerShell:
#   powershell -ExecutionPolicy Bypass -File scripts/setup_piper_jarvis.ps1
#
# Or in Git Bash:
#   uv pip install piper-tts
#   uv run python -c "from openjarvis.speech.piper_tts import ensure_jarvis_model; print(ensure_jarvis_model())"

$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path (Join-Path (Get-Location) "pyproject.toml"))) {
  Set-Location $PSScriptRoot
  Set-Location ..
}

Write-Host "Installing piper-tts via uv (Jarvis backend env)..." -ForegroundColor Cyan
uv pip install piper-tts
if ($LASTEXITCODE -ne 0) {
  Write-Host "uv pip failed; trying: uv add piper-tts" -ForegroundColor Yellow
  uv add piper-tts
}

Write-Host "Downloading en_GB-jarvis-high model if needed..." -ForegroundColor Cyan
uv run python -c "from openjarvis.speech.piper_tts import ensure_jarvis_model; print(ensure_jarvis_model())"

Write-Host ""
Write-Host "Done. Fully restart Jarvis (Stop-Jarvis then Start-Jarvis)." -ForegroundColor Green
Write-Host "Then check: curl http://127.0.0.1:8000/v1/speech/tts/health" -ForegroundColor Gray
Write-Host "Expect: backend = piper" -ForegroundColor Gray
