#!/usr/bin/env bash
# Enable inbox/connector tools in ~/.openjarvis/config.toml and SOUL hints.
# Usage: bash scripts/setup_inbox_tools.sh

set -euo pipefail

HOME_OJ="${OPENJARVIS_HOME:-$HOME/.openjarvis}"
# On Windows Git Bash, prefer the Windows user profile if present
if [[ -d "/c/Users" ]] && [[ -n "${USERPROFILE:-}" ]]; then
  WIN_OJ="$(cygpath -u "$USERPROFILE" 2>/dev/null)/.openjarvis" || true
  if [[ -n "${WIN_OJ:-}" ]]; then
    HOME_OJ="$WIN_OJ"
  fi
fi

CONFIG="$HOME_OJ/config.toml"
SOUL="$HOME_OJ/SOUL.md"
MARKER="## Email & connectors"

TOOLS_LINE='tools = "gmail_recent,connector_sync_status,connector_search,knowledge_search,think,web_search,github_repo"'

mkdir -p "$HOME_OJ"

if [[ ! -f "$CONFIG" ]]; then
  cat > "$CONFIG" <<EOF
[agent]
default_agent = "orchestrator"
max_turns = 12
$TOOLS_LINE
EOF
  echo "Created $CONFIG with inbox tools."
else
  # Ensure [agent] section exists
  if ! grep -qE '^\[agent\]' "$CONFIG"; then
    printf '\n[agent]\n' >> "$CONFIG"
  fi

  # Force / replace tools =
  if grep -qE '^[[:space:]]*tools[[:space:]]*=' "$CONFIG"; then
    # Replace the first tools = assignment
    python3 - <<'PY'
from pathlib import Path
import re, os
p = Path(os.environ["CONFIG_PATH"])
text = p.read_text(encoding="utf-8")
need = "gmail_recent,connector_sync_status,connector_search,knowledge_search,think,web_search,github_repo"
text2, n = re.subn(
    r'^(\s*tools\s*=\s*)(["\']).*$',
    r'\1"' + need + r'"',
    text,
    count=1,
    flags=re.M,
)
if n == 0:
    text2, n = re.subn(
        r'^(\s*tools\s*=\s*)\[.*?\]',
        r'\1["' + '", "'.join(need.split(',')) + r'"]',
        text,
        count=1,
        flags=re.M|re.S,
    )
if n == 0:
    text2 = text.replace("[agent]", "[agent]\ntools = \"" + need + "\"\n", 1)
p.write_text(text2, encoding="utf-8")
print("Updated tools = in", p)
PY
  else
    # Insert tools under [agent]
    awk -v tl="$TOOLS_LINE" '
      BEGIN{done=0}
      /^\[agent\]/ { print; print tl; done=1; next }
      { print }
      END { if (!done) print "[agent]\n" tl }
    ' "$CONFIG" > "$CONFIG.tmp"
    mv "$CONFIG.tmp" "$CONFIG"
    echo "Inserted tools line into $CONFIG"
  fi

  # Prefer an agent that can use tools
  if grep -qE '^[[:space:]]*default_agent[[:space:]]*=' "$CONFIG"; then
    sed -i.bak -E 's/^[[:space:]]*default_agent[[:space:]]*=.*/default_agent = "orchestrator"/' "$CONFIG" 2>/dev/null \
      || python3 -c "
import re
from pathlib import Path
p=Path(r'''$CONFIG''')
t=p.read_text(encoding='utf-8')
t=re.sub(r'(?m)^(\s*default_agent\s*=).*', r'\1 \"orchestrator\"', t, count=1)
p.write_text(t, encoding='utf-8')
"
    rm -f "$CONFIG.bak" 2>/dev/null || true
    echo "Set default_agent = orchestrator"
  else
    python3 -c "
from pathlib import Path
p=Path(r'''$CONFIG''')
t=p.read_text(encoding='utf-8')
if '[agent]' in t:
    t=t.replace('[agent]', '[agent]\ndefault_agent = \"orchestrator\"\n', 1)
else:
    t += '\n[agent]\ndefault_agent = \"orchestrator\"\n'
p.write_text(t, encoding='utf-8')
"
    echo "Added default_agent = orchestrator"
  fi
fi

export CONFIG_PATH="$CONFIG"

# Refresh SOUL guidance
if [[ -f "$SOUL" ]] && grep -qF "$MARKER" "$SOUL"; then
  # Rewrite the section
  python3 - <<'PY'
from pathlib import Path
import os
p = Path(os.path.expanduser(os.environ.get("HOME_OJ", "~/.openjarvis"))) / "SOUL.md"
# HOME_OJ may not expand; use explicit path from env set below
PY
fi

# Always write a clear SOUL section (append or replace marker block)
 - <<'EOF' > "$HOME_OJ/SOUL_connectors_snippet.md"
## Email & connectors
You HAVE tools for the user's local connectors. Never say you cannot access Gmail or GitHub.

When the user asks about email, inbox, or latest messages:
1. Call **gmail_recent** (required).
2. Summarize the tool result. Do not invent emails.

When the user asks what is connected or about connector status:
1. Call **connector_sync_status**.

When the user asks to search old mail or files already synced:
1. Call **connector_search** with a query.

Never call connector_sync from chat (it is blocked). Tell the user to press Sync under Data Sources in the UI for a full index.

If a tool returns an error, report that error honestly and suggest reconnecting under Data Sources.
EOF

if [[ -f "$SOUL" ]] && grep -qF "$MARKER" "$SOUL"; then
  python3 - <<PY
from pathlib import Path
p = Path(r"$SOUL")
text = p.read_text(encoding="utf-8")
snippet = Path(r"$HOME_OJ/SOUL_connectors_snippet.md").read_text(encoding="utf-8").strip()
# Drop old section from marker to next ## or end
import re
text2 = re.sub(r"## Email & connectors[\s\S]*?(?=\n## |\Z)", snippet + "\n\n", text, count=1)
if text2 == text:
    text2 = text.rstrip() + "\n\n" + snippet + "\n"
p.write_text(text2, encoding="utf-8")
print("Updated SOUL.md email section")
PY
else
  cat "$HOME_OJ/SOUL_connectors_snippet.md" >> "$SOUL"
  echo "Appended email guidance to $SOUL"
fi
rm -f "$HOME_OJ/SOUL_connectors_snippet.md"

echo ""
echo "Config: $CONFIG"
grep -E '^(default_agent|tools)' "$CONFIG" || true
echo ""
echo "IMPORTANT: fully stop Jarvis (Stop-Jarvis.bat), then start again."
echo "Then ask: What is my latest email?"
echo "You should see a tool step (gmail_recent), not a long excuse about not having access."
echo "Done."
