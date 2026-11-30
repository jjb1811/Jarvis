"""Manage persistent agent memory (MEMORY.md) with durable-fact discipline."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, List, Tuple

from openjarvis.core.paths import get_config_dir
from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec

# Soft limits — keep MEMORY.md focused on durable facts.
_MAX_ENTRIES = 80
_MAX_ENTRY_CHARS = 280

_NOISE_PATTERNS = [
    re.compile(p, re.I)
    for p in [
        r"\b(today|yesterday|tomorrow|this morning|just now|right now)\b",
        r"\b(currently|at the moment)\b.*\b(looking|working|trying)\b",
        r"\buser said hello\b",
        r"\btemporary\b",
        r"\bignore this\b",
        r"^\s*test\b",
    ]
]

_DURABLE_HINTS = re.compile(
    r"\b(prefer|always|never|my name|i am|i live|timezone|"
    r"project|repo|uses?|deploy|allergic|birthday|"
    r"email|phone|company|role|spouse|partner)\b",
    re.I,
)


def _is_noisy(entry: str) -> bool:
    e = entry.strip()
    if len(e) < 8:
        return True
    if any(p.search(e) for p in _NOISE_PATTERNS) and not _DURABLE_HINTS.search(e):
        return True
    # Pure chit-chat / session notes
    if re.match(r"^(user asked|assistant said|conversation)\b", e, re.I):
        return True
    return False


def _normalize_entry(entry: str) -> str:
    e = " ".join(entry.strip().split())
    if len(e) > _MAX_ENTRY_CHARS:
        e = e[: _MAX_ENTRY_CHARS - 1].rstrip() + "…"
    return e


def _parse_entries(text: str) -> List[str]:
    entries: List[str] = []
    for line in text.splitlines():
        raw = line.strip()
        if not raw:
            continue
        if raw.startswith("#"):
            continue
        if raw.startswith("- "):
            entries.append(raw[2:].strip())
        elif raw.startswith("* "):
            entries.append(raw[2:].strip())
        else:
            entries.append(raw)
    return entries


def _render(entries: List[str]) -> str:
    header = (
        "# MEMORY\n\n"
        "Durable facts only. Skip session chatter, temporary status, and one-off requests.\n\n"
    )
    body = "\n".join(f"- {e}" for e in entries)
    return header + body + ("\n" if body else "")


@ToolRegistry.register("memory_manage")
class MemoryManageTool(BaseTool):
    """Manage persistent agent memory (MEMORY.md)."""

    def __init__(self, memory_path: Path | str | None = None) -> None:
        if memory_path is None:
            memory_path = get_config_dir() / "MEMORY.md"
        self._memory_path = Path(memory_path).expanduser()

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="memory_manage",
            description=(
                "Manage MEMORY.md. Only store durable facts (preferences, identity, "
                "stable project details). Refuse noisy/session-only notes. "
                "Actions: read, add, update, remove, review (list noisy candidates), "
                "decay (remove noisy or excess entries)."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "action": {
                        "type": "string",
                        "enum": ["read", "add", "update", "remove", "review", "decay"],
                        "description": "Action to perform on memory.",
                    },
                    "entry": {
                        "type": "string",
                        "description": "Memory entry content (for add/update/remove).",
                    },
                    "new_entry": {
                        "type": "string",
                        "description": "Replacement content (for update action only).",
                    },
                },
                "required": ["action"],
            },
            category="memory",
        )

    def execute(self, **params: Any) -> ToolResult:
        action = params.get("action", "read")
        entry = params.get("entry", "")
        new_entry = params.get("new_entry", "")
        if action == "read":
            return self._read()
        if action == "add":
            return self._add(entry)
        if action == "update":
            return self._update(entry, new_entry)
        if action == "remove":
            return self._remove(entry)
        if action == "review":
            return self._review()
        if action == "decay":
            return self._decay()
        return ToolResult(
            tool_name=self.spec.name,
            success=False,
            content=f"Unknown action: {action}",
        )

    def _load(self) -> List[str]:
        if not self._memory_path.exists():
            return []
        return _parse_entries(self._memory_path.read_text(encoding="utf-8"))

    def _save(self, entries: List[str]) -> None:
        self._memory_path.parent.mkdir(parents=True, exist_ok=True)
        self._memory_path.write_text(_render(entries), encoding="utf-8")

    def _read(self) -> ToolResult:
        entries = self._load()
        if not entries:
            return ToolResult(
                tool_name=self.spec.name,
                success=True,
                content="(empty)",
            )
        return ToolResult(
            tool_name=self.spec.name,
            success=True,
            content=_render(entries),
        )

    def _add(self, entry: str) -> ToolResult:
        if not entry or not entry.strip():
            return ToolResult(
                tool_name=self.spec.name,
                success=False,
                content="Entry cannot be empty.",
            )
        normalized = _normalize_entry(entry)
        if _is_noisy(normalized):
            return ToolResult(
                tool_name=self.spec.name,
                success=False,
                content=(
                    "Rejected: not a durable fact. MEMORY.md is for lasting "
                    "preferences/identity/project facts — not session chatter."
                ),
            )
        entries = self._load()
        # Dedupe (case-insensitive)
        lower = {e.lower() for e in entries}
        if normalized.lower() in lower:
            return ToolResult(
                tool_name=self.spec.name,
                success=True,
                content=f"Already known: {normalized}",
            )
        entries.append(normalized)
        if len(entries) > _MAX_ENTRIES:
            # Drop oldest noisy first, else oldest
            entries = self._trim(entries)
        self._save(entries)
        return ToolResult(
            tool_name=self.spec.name,
            success=True,
            content=f"Added durable fact: {normalized}",
        )

    def _trim(self, entries: List[str]) -> List[str]:
        while len(entries) > _MAX_ENTRIES:
            noisy_idx = next((i for i, e in enumerate(entries) if _is_noisy(e)), None)
            if noisy_idx is not None:
                entries.pop(noisy_idx)
            else:
                entries.pop(0)
        return entries

    def _update(self, old: str, new: str) -> ToolResult:
        entries = self._load()
        if not entries:
            return ToolResult(
                tool_name=self.spec.name,
                success=False,
                content="Memory file does not exist or is empty.",
            )
        if not new or not new.strip():
            return ToolResult(
                tool_name=self.spec.name,
                success=False,
                content="new_entry cannot be empty.",
            )
        normalized_new = _normalize_entry(new)
        if _is_noisy(normalized_new):
            return ToolResult(
                tool_name=self.spec.name,
                success=False,
                content="Rejected update: replacement is not a durable fact.",
            )
        for i, e in enumerate(entries):
            if old in e or e == old:
                entries[i] = normalized_new
                self._save(entries)
                return ToolResult(
                    tool_name=self.spec.name,
                    success=True,
                    content=f"Updated: {e} -> {normalized_new}",
                )
        return ToolResult(
            tool_name=self.spec.name,
            success=False,
            content=f"Entry not found: {old}",
        )

    def _remove(self, entry: str) -> ToolResult:
        entries = self._load()
        if not entries:
            return ToolResult(
                tool_name=self.spec.name,
                success=False,
                content="Memory file does not exist or is empty.",
            )
        kept: List[str] = []
        removed: List[str] = []
        for e in entries:
            if entry in e or e == entry:
                removed.append(e)
            else:
                kept.append(e)
        if not removed:
            return ToolResult(
                tool_name=self.spec.name,
                success=False,
                content=f"Entry not found: {entry}",
            )
        self._save(kept)
        return ToolResult(
            tool_name=self.spec.name,
            success=True,
            content="Removed: " + "; ".join(removed),
        )

    def _review(self) -> ToolResult:
        entries = self._load()
        if not entries:
            return ToolResult(
                tool_name=self.spec.name,
                success=True,
                content="Memory empty — nothing to review.",
            )
        noisy = [e for e in entries if _is_noisy(e)]
        lines = [
            f"Total entries: {len(entries)} (soft max {_MAX_ENTRIES})",
            f"Noisy / weak candidates: {len(noisy)}",
            "",
        ]
        if noisy:
            lines.append("Candidates to decay:")
            for e in noisy:
                lines.append(f"  - {e}")
        else:
            lines.append("No obvious noise. Memory looks durable.")
        lines.append("")
        lines.append("Run action=decay to remove noisy entries and trim overflow.")
        return ToolResult(
            tool_name=self.spec.name,
            success=True,
            content="\n".join(lines),
        )

    def _decay(self) -> ToolResult:
        entries = self._load()
        before = len(entries)
        kept = [e for e in entries if not _is_noisy(e)]
        kept = self._trim(kept)
        removed = before - len(kept)
        self._save(kept)
        stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        return ToolResult(
            tool_name=self.spec.name,
            success=True,
            content=(
                f"Decay complete ({stamp}): removed {removed}, kept {len(kept)}."
            ),
        )
