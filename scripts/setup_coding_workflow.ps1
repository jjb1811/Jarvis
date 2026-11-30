# Install Jarvis coding workflow defaults:
#  1) Append coding rules to ~/.openjarvis/SOUL.md (once)
#  2) Print recommended [tools] enabled list for config.toml
#
# Run from repo root or anywhere:
#   powershell -ExecutionPolicy Bypass -File scripts/setup_coding_workflow.ps1

$ErrorActionPreference = "Stop"
$homeOj = Join-Path $env:USERPROFILE ".openjarvis"
$soul = Join-Path $homeOj "SOUL.md"
$marker = "## Coding workflow (required when writing or editing code)"

$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not $repoRoot) { $repoRoot = Get-Location }
$fragment = Join-Path $repoRoot "configs\coding_soul_fragment.md"
if (-not (Test-Path $fragment)) {
  # Fallback when script is run from installed tree without configs/
  $fragment = Join-Path $PSScriptRoot "..\configs\coding_soul_fragment.md"
}

New-Item -ItemType Directory -Force -Path $homeOj | Out-Null

if (-not (Test-Path $fragment)) {
  Write-Host "Fragment not found: $fragment"
  Write-Host "Pull latest Jarvis repo and re-run."
  exit 1
}

$fragText = Get-Content -Raw -Path $fragment

if (Test-Path $soul) {
  $existing = Get-Content -Raw -Path $soul
  if ($existing -like "*$marker*") {
    Write-Host "SOUL.md already contains coding workflow rules — left unchanged."
  } else {
    Add-Content -Path $soul -Value "`n`n$fragText"
    Write-Host "Appended coding workflow rules to $soul"
  }
} else {
  Set-Content -Path $soul -Value $fragText -Encoding UTF8
  Write-Host "Created $soul with coding workflow rules."
}

Write-Host ""
Write-Host "Recommended tools for ~/.openjarvis/config.toml (merge into [tools] enabled):"
Write-Host @'
[tools]
enabled = [
  "github_open_repo",
  "github_list_repos",
  "repo_context",
  "file_read",
  "file_write",
  "apply_patch",
  "verify_code_change",
  "git_status",
  "git_diff",
  "git_log",
  "git_commit",
  "git_pull",
  "git_push",
  "code_interpreter",
  "think",
]
'@
Write-Host ""
Write-Host "Also set [agent] default_agent = \"orchestrator\" and temperature ~0.2 for coding."
Write-Host "Restart Jarvis after updating config.toml."
