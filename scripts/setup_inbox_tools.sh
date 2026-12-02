#!/usr/bin/env bash
# Enable inbox/connector tools in ~/.openjarvis/config.toml and SOUL hints.
# Usage: bash scripts/setup_inbox_tools.sh

set -euo pipefail

HOME_OJ="${OPENJARVIS_HOME:-$HOME/.openjarvis}"
CONFIG="$HOME_OJ/config.toml"
SOUL="$HOME_OJ/SOUL.md"
MARKER="## Email & connectors"

mkdir -p "$HOME_OJ"

if [[ ! -f "$CONFIG" ]]; then
  cat > "$CONFIG" <<'EOF'
[agent]
default_agent = "orchestrator"
max_turns = 12
tools = "gmail_recent,connector_sync_status,connector_search,knowledge_search,think,web_search"
EOF
  echo "Created $CONFIG with inbox tools."
else
  if grep -qE '^[[:space:]]*tools[[:space:]]*=' "$CONFIG"; then
    # Append missing tool names into existing tools = "..." line (first match)
    python3 - <<'PY'
from pathlib import Path
import re
import os
p = Path(os.path.expanduser(os.environ.get("OPENJARVIS_HOME", str(Path.home()/'.openjarvis')))) / 'config.toml'
text = p.read_text(encoding='utf-8')
need = ['gmail_recent','connector_sync_status','connector_search','knowledge_search','think']
m = re.search(r'^(?P<prefix>\s*tools\s*=\s*)(?P<q>["\'])(?P<body>.*?)(?P=q)', text, re.M)
if not m:
    # try TOML array form tools = ["a", "b"]
    m2 = re.search(r'^(?P<prefix>\s*tools\s*=\s*)\[(?P<body>.*?)\]', text, re.M|re.S)
    if m2:
        body = m2.group('body')
        existing = {x.strip().strip('"').strip("'") for x in body.split(',') if x.strip()}
        for n in need:
            existing.add(n)
        new_body = ', '.join(f'"{x}"' for x in sorted(existing))
        text = text[:m2.start()] + m2.group('prefix') + '[' + new_body + ']' + text[m2.end():]
        p.write_text(text, encoding='utf-8')
        print('Updated tools array in config.toml')
    else:
        # add under [agent]
        if '[agent]' in text:
            text = text.replace('[agent]', '[agent]\ntools = "' + ','.join(need) + '"\n', 1)
        else:
            text += '\n[agent]\ntools = "' + ','.join(need) + '"\n'
        p.write_text(text, encoding='utf-8')
        print('Added tools line under [agent]')
else:
    body = m.group('body')
    parts = [x.strip() for x in body.split(',') if x.strip()]
    for n in need:
        if n not in parts:
            parts.append(n)
    q = m.group('q')
    new = m.group('prefix') + q + ','.join(parts) + q
    text = text[:m.start()] + new + text[m.end():]
    p.write_text(text, encoding='utf-8')
    print('Merged inbox tools into existing tools = line')
PY
  else
    if grep -q '^\[agent\]' "$CONFIG"; then
      # insert after [agent]
      awk 'BEGIN{done=0} /^\[agent\]/{print; print "tools = \"gmail_recent,connector_sync_status,connector_search,knowledge_search,think\""; done=1; next} {print}' "$CONFIG" > "$CONFIG.tmp"
      mv "$CONFIG.tmp" "$CONFIG"
    else
      printf '\n[agent]\ntools = "gmail_recent,connector_sync_status,connector_search,knowledge_search,think"\n' >> "$CONFIG"
    fi
    echo "Added tools line to $CONFIG"
  fi
fi

if [[ -f "$SOUL" ]] && grep -qF "$MARKER" "$SOUL"; then
  echo "SOUL.md already has email guidance."
else
  cat >> "$SOUL" <<'EOF'

## Email & connectors
- For "latest email" / inbox questions, call **gmail_recent** (live Gmail API). Do not run a full mailbox connector_sync unless the user asks to index everything.
- connector_sync can be slow; prefer gmail_recent for recent mail.
- If gmail_recent fails with auth errors, tell the user to reconnect Gmail under Data Sources.
EOF
  echo "Appended email guidance to $SOUL"
fi

echo ""
echo "Restart Jarvis backend, then ask: What is my latest email?"
echo "Done."
