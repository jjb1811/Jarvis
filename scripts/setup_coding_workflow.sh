#!/usr/bin/env bash
# Install Jarvis coding workflow defaults (Git Bash / MSYS / Linux / macOS)
# Usage from repo root:
#   bash scripts/setup_coding_workflow.sh

set -euo pipefail

HOME_OJ="${OPENJARVIS_HOME:-$HOME/.openjarvis}"
SOUL="$HOME_OJ/SOUL.md"
MARKER="## Coding workflow (required when writing or editing code)"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
FRAGMENT="$REPO_ROOT/configs/coding_soul_fragment.md"

if [[ ! -f "$FRAGMENT" ]]; then
  echo "Fragment not found: $FRAGMENT"
  echo "Run: cd ~/Documents/Jarvis && git pull && bash scripts/setup_coding_workflow.sh"
  exit 1
fi

mkdir -p "$HOME_OJ"

if [[ -f "$SOUL" ]] && grep -qF "$MARKER" "$SOUL"; then
  echo "SOUL.md already contains coding workflow rules — left unchanged."
else
  {
    if [[ -f "$SOUL" ]]; then
      cat "$SOUL"
      printf '\n\n'
    fi
    cat "$FRAGMENT"
  } > "$SOUL.tmp"
  mv "$SOUL.tmp" "$SOUL"
  echo "Updated coding workflow rules in $SOUL"
fi

CONFIG="$HOME_OJ/config.toml"
echo ""
echo "If tools are restricted in config.toml, ensure these are enabled under [tools]:"
cat <<'EOF'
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
  "knowledge_search",
  "code_interpreter",
  "think",
]
EOF

echo ""
echo "Also set:"
echo '  [agent]'
echo '  default_agent = "orchestrator"'
echo "Restart Jarvis after changing config."
echo "Done."
