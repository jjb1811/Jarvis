# Install Piper TTS + download the free en_GB-jarvis voice for OpenJarvis.
# Run in PowerShell or Git Bash from anywhere.

$ErrorActionPreference = "Stop"

Write-Host "Installing piper-tts..." -ForegroundColor Cyan
python -m pip install --upgrade piper-tts

$voiceDir = Join-Path $env:USERPROFILE ".openjarvis\voices\piper"
New-Item -ItemType Directory -Force -Path $voiceDir | Out-Null

$model = Join-Path $voiceDir "en_GB-jarvis-high.onnx"
$config = Join-Path $voiceDir "en_GB-jarvis-high.onnx.json"
$base = "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/jarvis/high"

if (-not (Test-Path $model)) {
  Write-Host "Downloading Jarvis model (this may take a minute)..." -ForegroundColor Cyan
  Invoke-WebRequest -Uri "$base/en_GB-jarvis-high.onnx" -OutFile $model
} else {
  Write-Host "Model already present: $model" -ForegroundColor Green
}

if (-not (Test-Path $config)) {
  Write-Host "Downloading model config..." -ForegroundColor Cyan
  Invoke-WebRequest -Uri "$base/en_GB-jarvis-high.onnx.json" -OutFile $config
} else {
  Write-Host "Config already present: $config" -ForegroundColor Green
}

Write-Host ""
Write-Host "Done. Restart Jarvis (backend) so it picks up Piper." -ForegroundColor Green
Write-Host "Voice files: $voiceDir" -ForegroundColor Gray
Write-Host "In Settings, Voice backend should show: piper / en_GB-jarvis-high" -ForegroundColor Gray
