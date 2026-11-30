"""Open and manage GitHub repositories for coding agents.

Uses the PAT from the GitHub data-source connector when available so private
repos work without re-entering credentials. Clones live under
``~/.openjarvis/repos/<owner>__<repo>``.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

import httpx

from openjarvis.core.config import DEFAULT_CONFIG_DIR
from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec

_REPOS_ROOT = Path(DEFAULT_CONFIG_DIR) / "repos"
_TOKEN_PATH = Path(DEFAULT_CONFIG_DIR) / "connectors" / "github.json"
_API = "https://api.github.com"


def _load_github_token() -> Optional[str]:
    try:
        data = json.loads(_TOKEN_PATH.read_text(encoding="utf-8"))
        token = str(data.get("token") or "").strip()
        return token or None
    except (OSError, json.JSONDecodeError, TypeError, KeyError):
        return None


def _parse_repo(spec: str) -> tuple[str, str]:
    """Accept 'owner/repo', full https URL, or git@github.com:owner/repo.git."""
    s = (spec or "").strip()
    if not s:
        raise ValueError("Empty repository specification")

    m = re.match(r"^([^/\s]+)/([^/\s]+?)(?:\.git)?$", s)
    if m and "github.com" not in s:
        return m.group(1), m.group(2)

    if s.startswith("git@"):
        # git@github.com:owner/repo.git
        part = s.split(":", 1)[-1]
        owner, repo = part.split("/", 1)
        return owner, repo.removesuffix(".git")

    parsed = urlparse(s if "://" in s else f"https://{s}")
    path = parsed.path.strip("/")
    parts = path.split("/")
    if len(parts) >= 2:
        return parts[0], parts[1].removesuffix(".git")

    raise ValueError(
        f"Could not parse repository from {spec!r}. "
        "Use owner/repo or a GitHub URL."
    )


def _local_path(owner: str, repo: str) -> Path:
    safe = f"{owner}__{repo}"
    safe = re.sub(r"[^a-zA-Z0-9._-]", "_", safe)
    return _REPOS_ROOT / safe


def _clone_url(owner: str, repo: str, token: Optional[str]) -> str:
    if token:
        return f"https://x-access-token:{token}@github.com/{owner}/{repo}.git"
    return f"https://github.com/{owner}/{repo}.git"


def _run(cmd: list[str], cwd: Optional[Path] = None, timeout: int = 300) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        cwd=str(cwd) if cwd else None,
        timeout=timeout,
    )


@ToolRegistry.register("github_open_repo")
class GitHubOpenRepoTool(BaseTool):
    """Clone (or update) a GitHub repo locally so other tools can edit it."""

    tool_id = "github_open_repo"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="github_open_repo",
            description=(
                "Open a GitHub repository for reading and editing. "
                "Clones it under ~/.openjarvis/repos/ if needed, or pulls "
                "latest if it already exists. Returns the local path — "
                "then use file_read, file_write, apply_patch, git_status, "
                "git_diff, git_commit, and git_push on that path. "
                "Accepts owner/repo or a GitHub URL. Uses the connected "
                "GitHub token for private repos when available."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "repo": {
                        "type": "string",
                        "description": (
                            "Repository as owner/name or "
                            "https://github.com/owner/name"
                        ),
                    },
                    "branch": {
                        "type": "string",
                        "description": "Optional branch to check out after clone/pull.",
                    },
                },
                "required": ["repo"],
            },
            category="vcs",
            required_capabilities=["network:fetch", "file:write"],
        )

    def execute(self, **params: Any) -> ToolResult:
        if shutil.which("git") is None:
            return ToolResult(
                tool_name="github_open_repo",
                content="git is not installed or not on PATH.",
                success=False,
            )

        try:
            owner, repo = _parse_repo(params.get("repo", ""))
        except ValueError as exc:
            return ToolResult(
                tool_name="github_open_repo",
                content=str(exc),
                success=False,
            )

        branch = (params.get("branch") or "").strip() or None
        token = _load_github_token()
        dest = _local_path(owner, repo)
        _REPOS_ROOT.mkdir(parents=True, exist_ok=True)
        url = _clone_url(owner, repo, token)

        try:
            if dest.exists() and (dest / ".git").is_dir():
                # Update existing clone
                fetch = _run(["git", "fetch", "--all", "--prune"], cwd=dest)
                if fetch.returncode != 0:
                    return ToolResult(
                        tool_name="github_open_repo",
                        content=f"git fetch failed:\n{fetch.stderr or fetch.stdout}",
                        success=False,
                    )
                if branch:
                    co = _run(["git", "checkout", branch], cwd=dest)
                    if co.returncode != 0:
                        # try create tracking branch
                        co = _run(
                            ["git", "checkout", "-B", branch, f"origin/{branch}"],
                            cwd=dest,
                        )
                    if co.returncode != 0:
                        return ToolResult(
                            tool_name="github_open_repo",
                            content=f"checkout {branch} failed:\n{co.stderr or co.stdout}",
                            success=False,
                        )
                pull = _run(["git", "pull", "--ff-only"], cwd=dest)
                action = "updated"
                extra = (pull.stdout or pull.stderr or "").strip()
            else:
                if dest.exists():
                    shutil.rmtree(dest)
                cmd = ["git", "clone", "--depth", "50", url, str(dest)]
                if branch:
                    cmd = [
                        "git",
                        "clone",
                        "--depth",
                        "50",
                        "--branch",
                        branch,
                        url,
                        str(dest),
                    ]
                clone = _run(cmd, timeout=600)
                if clone.returncode != 0:
                    # Scrub token from error text if present
                    err = (clone.stderr or clone.stdout or "clone failed").replace(
                        token or "", "***"
                    )
                    return ToolResult(
                        tool_name="github_open_repo",
                        content=f"git clone failed:\n{err}",
                        success=False,
                    )
                action = "cloned"
                extra = ""

            # Remove embedded token from remote URL for safety on disk
            if token:
                _run(
                    [
                        "git",
                        "remote",
                        "set-url",
                        "origin",
                        f"https://github.com/{owner}/{repo}.git",
                    ],
                    cwd=dest,
                )
                # Store credential helper via insteadOf is complex; for push we
                # re-inject token in git_push / github_push_repo.

            head = _run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=dest)
            sha = _run(["git", "rev-parse", "--short", "HEAD"], cwd=dest)
            branch_name = (head.stdout or "").strip()
            short_sha = (sha.stdout or "").strip()

            lines = [
                f"Repository {owner}/{repo} {action}.",
                f"Local path: {dest}",
                f"Branch: {branch_name} @ {short_sha}",
                "",
                "Next steps for editing:",
                f"  • file_read / file_write / apply_patch with paths under {dest}",
                f"  • git_status / git_diff with repo_path={dest}",
                f"  • git_commit with repo_path={dest}",
                f"  • git_push with repo_path={dest} (uses GitHub connector token)",
            ]
            if extra:
                lines.append("")
                lines.append(extra)

            return ToolResult(
                tool_name="github_open_repo",
                content="\n".join(lines),
                success=True,
                metadata={
                    "owner": owner,
                    "repo": repo,
                    "path": str(dest),
                    "branch": branch_name,
                    "sha": short_sha,
                    "action": action,
                },
            )
        except subprocess.TimeoutExpired:
            return ToolResult(
                tool_name="github_open_repo",
                content="git operation timed out.",
                success=False,
            )
        except Exception as exc:
            return ToolResult(
                tool_name="github_open_repo",
                content=f"Failed to open repo: {exc}",
                success=False,
            )


@ToolRegistry.register("github_list_repos")
class GitHubListReposTool(BaseTool):
    """List repositories visible to the connected GitHub account."""

    tool_id = "github_list_repos"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="github_list_repos",
            description=(
                "List GitHub repositories for the connected account "
                "(needs GitHub connector PAT). Useful before github_open_repo."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "limit": {
                        "type": "integer",
                        "description": "Max repos to return (default 20, max 50).",
                    },
                    "type": {
                        "type": "string",
                        "description": "all | owner | member (default all).",
                    },
                },
                "required": [],
            },
            category="vcs",
            required_capabilities=["network:fetch"],
        )

    def execute(self, **params: Any) -> ToolResult:
        token = _load_github_token()
        if not token:
            return ToolResult(
                tool_name="github_list_repos",
                content=(
                    "No GitHub token found. Connect GitHub under Data Sources "
                    "(personal access token with repo scope), then try again."
                ),
                success=False,
            )

        limit = int(params.get("limit") or 20)
        limit = max(1, min(limit, 50))
        rtype = (params.get("type") or "all").strip()

        try:
            resp = httpx.get(
                f"{_API}/user/repos",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": "2022-11-28",
                },
                params={
                    "per_page": str(limit),
                    "sort": "updated",
                    "type": rtype,
                },
                timeout=45.0,
            )
            resp.raise_for_status()
            repos = resp.json()
        except Exception as exc:
            return ToolResult(
                tool_name="github_list_repos",
                content=f"GitHub API error: {exc}",
                success=False,
            )

        if not repos:
            return ToolResult(
                tool_name="github_list_repos",
                content="No repositories returned.",
                success=True,
            )

        lines = ["Repositories (most recently updated):"]
        for r in repos:
            full = r.get("full_name", "?")
            priv = "private" if r.get("private") else "public"
            desc = (r.get("description") or "").strip()
            lines.append(f"  • {full} ({priv})" + (f" — {desc}" if desc else ""))

        lines.append("")
        lines.append("Open one with: github_open_repo repo=owner/name")

        return ToolResult(
            tool_name="github_list_repos",
            content="\n".join(lines),
            success=True,
            metadata={"count": len(repos)},
        )


__all__ = ["GitHubOpenRepoTool", "GitHubListReposTool"]
