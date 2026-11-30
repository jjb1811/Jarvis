"""Coding workflow tools — repo context and post-edit verification."""

from __future__ import annotations

import py_compile
import subprocess
from pathlib import Path
from typing import Any, Iterable, List, Optional

from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec

_SKIP_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    ".tox",
    ".mypy_cache",
    ".pytest_cache",
    "target",
    ".openjarvis",
}


def _iter_tree(root: Path, max_entries: int = 120, max_depth: int = 4) -> List[str]:
    lines: List[str] = []
    root = root.resolve()

    def walk(dir_path: Path, depth: int, prefix: str) -> None:
        if len(lines) >= max_entries or depth > max_depth:
            return
        try:
            entries = sorted(
                dir_path.iterdir(),
                key=lambda p: (not p.is_dir(), p.name.lower()),
            )
        except OSError:
            return
        for i, entry in enumerate(entries):
            if len(lines) >= max_entries:
                lines.append(f"{prefix}… (truncated)")
                return
            name = entry.name
            if name in _SKIP_DIRS or name.startswith(".") and name not in {".github", ".gitignore"}:
                if name not in {".github", ".gitignore"}:
                    continue
            connector = "└── " if i == len(entries) - 1 else "├── "
            if entry.is_dir():
                lines.append(f"{prefix}{connector}{name}/")
                extension = "    " if i == len(entries) - 1 else "│   "
                walk(entry, depth + 1, prefix + extension)
            else:
                lines.append(f"{prefix}{connector}{name}")

    lines.append(str(root))
    walk(root, 1, "")
    return lines


def _run(cmd: List[str], cwd: Path, timeout: int = 60) -> tuple[int, str]:
    try:
        r = subprocess.run(
            cmd,
            cwd=str(cwd),
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        out = (r.stdout or "") + (("\n" + r.stderr) if r.stderr else "")
        return r.returncode, out.strip()
    except FileNotFoundError:
        return 127, f"command not found: {cmd[0]}"
    except subprocess.TimeoutExpired:
        return 124, f"timed out: {' '.join(cmd)}"


@ToolRegistry.register("repo_context")
class RepoContextTool(BaseTool):
    """Show directory tree and key files for a local repository."""

    tool_id = "repo_context"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="repo_context",
            description=(
                "Build working context for a local git repo or project folder: "
                "directory tree plus presence of common manifests (package.json, "
                "pyproject.toml, README, etc.). Call this after github_open_repo "
                "or when editing an existing path so you use real file names."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "repo_path": {
                        "type": "string",
                        "description": "Path to the repository or project root.",
                    },
                    "max_entries": {
                        "type": "integer",
                        "description": "Max tree lines (default 120).",
                    },
                },
                "required": ["repo_path"],
            },
            category="vcs",
            required_capabilities=["file:read"],
        )

    def execute(self, **params: Any) -> ToolResult:
        raw = (params.get("repo_path") or "").strip()
        if not raw:
            return ToolResult(
                tool_name="repo_context",
                content="repo_path is required",
                success=False,
            )
        root = Path(raw).expanduser()
        if not root.exists() or not root.is_dir():
            return ToolResult(
                tool_name="repo_context",
                content=f"Not a directory: {raw}",
                success=False,
            )

        max_entries = int(params.get("max_entries") or 120)
        tree = _iter_tree(root, max_entries=max_entries)

        manifests = [
            "README.md",
            "README",
            "package.json",
            "pyproject.toml",
            "requirements.txt",
            "Cargo.toml",
            "go.mod",
            "Makefile",
            "Dockerfile",
            ".gitignore",
        ]
        found = [m for m in manifests if (root / m).is_file()]

        branch = ""
        sha = ""
        if (root / ".git").exists():
            code, out = _run(["git", "rev-parse", "--abbrev-ref", "HEAD"], root)
            if code == 0:
                branch = out
            code, out = _run(["git", "rev-parse", "--short", "HEAD"], root)
            if code == 0:
                sha = out

        lines = [
            f"Repo path: {root.resolve()}",
        ]
        if branch:
            lines.append(f"Git: {branch} @ {sha}")
        if found:
            lines.append("Manifests: " + ", ".join(found))
        lines.append("")
        lines.append("Tree:")
        lines.extend(tree)
        lines.append("")
        lines.append(
            "Next: file_read specific paths from this tree, then apply_patch/file_write, then verify_code_change."
        )

        return ToolResult(
            tool_name="repo_context",
            content="\n".join(lines),
            success=True,
            metadata={"path": str(root.resolve()), "branch": branch, "sha": sha},
        )


@ToolRegistry.register("verify_code_change")
class VerifyCodeChangeTool(BaseTool):
    """Post-edit checks: git status/diff and light syntax/tests."""

    tool_id = "verify_code_change"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="verify_code_change",
            description=(
                "Run after editing code. Reports git status, git diff, and "
                "optional syntax checks (Python py_compile; node syntax if "
                "package.json exists). Use repo_path of the project you edited. "
                "Do not claim the task is done until this looks clean or failures "
                "are explained."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "repo_path": {
                        "type": "string",
                        "description": "Repository or project root path.",
                    },
                    "files": {
                        "type": "string",
                        "description": (
                            "Optional comma-separated relative paths to focus "
                            "syntax checks on."
                        ),
                    },
                    "run_tests": {
                        "type": "boolean",
                        "description": (
                            "If true, try a lightweight test command when detected "
                            "(default false)."
                        ),
                    },
                },
                "required": ["repo_path"],
            },
            category="vcs",
            required_capabilities=["file:read"],
        )

    def execute(self, **params: Any) -> ToolResult:
        raw = (params.get("repo_path") or "").strip()
        if not raw:
            return ToolResult(
                tool_name="verify_code_change",
                content="repo_path is required",
                success=False,
            )
        root = Path(raw).expanduser().resolve()
        if not root.is_dir():
            return ToolResult(
                tool_name="verify_code_change",
                content=f"Not a directory: {raw}",
                success=False,
            )

        sections: List[str] = [f"Verify: {root}"]
        ok = True

        if (root / ".git").exists():
            code, status = _run(["git", "status", "--porcelain"], root)
            sections.append("\n## git status")
            sections.append(status or "(clean)")
            code, diff = _run(["git", "diff", "--stat"], root)
            sections.append("\n## git diff --stat")
            sections.append(diff or "(no unstaged diff)")
            code, diff_full = _run(["git", "diff"], root)
            if diff_full:
                # Cap very large diffs
                if len(diff_full) > 12000:
                    diff_full = diff_full[:12000] + "\n... (diff truncated)"
                sections.append("\n## git diff")
                sections.append(diff_full)
        else:
            sections.append("\n(No .git directory — skipped git checks)")

        file_list: List[Path] = []
        files_param = (params.get("files") or "").strip()
        if files_param:
            for part in files_param.split(","):
                p = (root / part.strip()).resolve()
                if p.is_file():
                    file_list.append(p)
        else:
            # Changed files from git if available
            if (root / ".git").exists():
                code, out = _run(["git", "diff", "--name-only"], root)
                code2, out2 = _run(["git", "diff", "--name-only", "--cached"], root)
                names = set()
                if code == 0:
                    names.update(x for x in out.splitlines() if x.strip())
                if code2 == 0:
                    names.update(x for x in out2.splitlines() if x.strip())
                for name in sorted(names):
                    p = (root / name).resolve()
                    if p.is_file():
                        file_list.append(p)

        sections.append("\n## syntax checks")
        if not file_list:
            sections.append("(no specific files to compile)")
        for path in file_list[:40]:
            rel = path.relative_to(root) if path.is_relative_to(root) else path
            if path.suffix == ".py":
                try:
                    py_compile.compile(str(path), doraise=True)
                    sections.append(f"OK  py_compile {rel}")
                except Exception as exc:
                    ok = False
                    sections.append(f"FAIL py_compile {rel}: {exc}")
            elif path.suffix in {".ts", ".tsx", ".js", ".jsx"} and (root / "package.json").is_file():
                # Cheap parse check via node if present
                code, out = _run(["node", "--check", str(path)], root)
                if code == 0:
                    sections.append(f"OK  node --check {rel}")
                elif code == 127:
                    sections.append(f"SKIP node --check {rel} (node not installed)")
                else:
                    ok = False
                    sections.append(f"FAIL node --check {rel}: {out}")

        if params.get("run_tests"):
            sections.append("\n## tests")
            if (root / "package.json").is_file():
                code, out = _run(["npm", "test", "--", "--watchAll=false"], root, timeout=180)
                sections.append(out or f"exit {code}")
                if code not in (0, 127):
                    ok = False
            elif (root / "pyproject.toml").is_file() or (root / "pytest.ini").is_file():
                code, out = _run(["pytest", "-q"], root, timeout=180)
                sections.append(out or f"exit {code}")
                if code not in (0, 127):
                    ok = False
            else:
                sections.append("(no standard test runner detected)")

        sections.append("\n## summary")
        sections.append("PASS" if ok else "ISSUES FOUND — fix before claiming done")

        return ToolResult(
            tool_name="verify_code_change",
            content="\n".join(sections),
            success=ok,
            metadata={"path": str(root), "ok": ok},
        )


__all__ = ["RepoContextTool", "VerifyCodeChangeTool"]
