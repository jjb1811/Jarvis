"""Git tools — version control operations via subprocess."""

from __future__ import annotations

import json
import logging
import shutil
import subprocess
from pathlib import Path
from typing import Any, Optional

from openjarvis._rust_bridge import get_rust_module
from openjarvis.core.config import DEFAULT_CONFIG_DIR
from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec

logger = logging.getLogger(__name__)

_MAX_OUTPUT_BYTES = 50 * 1024
_TOKEN_PATH = Path(DEFAULT_CONFIG_DIR) / "connectors" / "github.json"


def _truncate(text: str) -> str:
    if len(text.encode("utf-8", errors="replace")) > _MAX_OUTPUT_BYTES:
        text = text[:_MAX_OUTPUT_BYTES] + "\n... (output truncated)"
    return text


def _check_git() -> str | None:
    if shutil.which("git") is None:
        return "git binary not found on PATH."
    return None


def _load_github_token() -> Optional[str]:
    try:
        data = json.loads(_TOKEN_PATH.read_text(encoding="utf-8"))
        token = str(data.get("token") or "").strip()
        return token or None
    except (OSError, json.JSONDecodeError, TypeError, KeyError):
        return None


def _run_git(
    args: list[str],
    cwd: str = ".",
    timeout: int = 120,
) -> ToolResult:
    tool_name = args[1] if len(args) > 1 else "git"
    tool_name = f"git_{tool_name}"

    err = _check_git()
    if err:
        return ToolResult(
            tool_name=tool_name,
            content=err,
            success=False,
        )

    try:
        result = subprocess.run(
            args,
            capture_output=True,
            text=True,
            cwd=cwd,
            timeout=timeout,
        )
    except FileNotFoundError:
        return ToolResult(
            tool_name=tool_name,
            content="git binary not found.",
            success=False,
        )
    except NotADirectoryError as exc:
        return ToolResult(
            tool_name=tool_name,
            content=f"Invalid repository path: {exc}",
            success=False,
        )
    except subprocess.TimeoutExpired:
        return ToolResult(
            tool_name=tool_name,
            content=f"Command timed out after {timeout} seconds.",
            success=False,
        )

    output = result.stdout
    if result.stderr:
        output += ("\n" if output else "") + result.stderr
    output = _truncate(output)

    return ToolResult(
        tool_name=tool_name,
        content=output or "(no output)",
        success=result.returncode == 0,
        metadata={"returncode": result.returncode},
    )


@ToolRegistry.register("git_status")
class GitStatusTool(BaseTool):
    tool_id = "git_status"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="git_status",
            description=(
                "Show the working tree status of a git repository."
                " Returns porcelain-format output."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "repo_path": {
                        "type": "string",
                        "description": (
                            "Path to the git repository. Default: current directory."
                        ),
                    },
                },
                "required": [],
            },
            category="vcs",
            required_capabilities=["file:read"],
        )

    def execute(self, **params: Any) -> ToolResult:
        repo_path = params.get("repo_path", ".")
        try:
            _rust = get_rust_module()
            output = _rust.GitStatusTool().execute(repo_path)
            return ToolResult(
                tool_name="git_status",
                content=output or "(no output)",
                success=True,
                metadata={"returncode": 0},
            )
        except ImportError as exc:
            logger.debug("Rust git_status fallback to CLI: %s", exc)
        except Exception as exc:
            return ToolResult(
                tool_name="git_status",
                content=f"Git status error: {exc}",
                success=False,
            )

        return _run_git(["git", "status", "--porcelain"], cwd=repo_path)


@ToolRegistry.register("git_diff")
class GitDiffTool(BaseTool):
    tool_id = "git_diff"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="git_diff",
            description=(
                "Show changes in the working tree or staging area."
                " Use staged=true for staged changes."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "repo_path": {
                        "type": "string",
                        "description": (
                            "Path to the git repository. Default: current directory."
                        ),
                    },
                    "staged": {
                        "type": "boolean",
                        "description": (
                            "Show staged changes instead of unstaged. Default: false."
                        ),
                    },
                    "path": {
                        "type": "string",
                        "description": (
                            "Specific file path to diff. Default: all files."
                        ),
                    },
                },
                "required": [],
            },
            category="vcs",
            required_capabilities=["file:read"],
        )

    def execute(self, **params: Any) -> ToolResult:
        repo_path = params.get("repo_path", ".")
        staged = params.get("staged", False)
        file_path = params.get("path")

        if not staged and not file_path:
            try:
                _rust = get_rust_module()
                output = _rust.GitDiffTool().execute(repo_path)
                return ToolResult(
                    tool_name="git_diff",
                    content=output or "(no output)",
                    success=True,
                    metadata={"returncode": 0},
                )
            except ImportError as exc:
                logger.debug("Rust git_diff fallback to CLI: %s", exc)
            except Exception as exc:
                return ToolResult(
                    tool_name="git_diff",
                    content=f"Git diff error: {exc}",
                    success=False,
                )

        cmd = ["git", "diff"]
        if staged:
            cmd.append("--staged")
        if file_path:
            cmd.append("--")
            cmd.append(file_path)

        return _run_git(cmd, cwd=repo_path)


@ToolRegistry.register("git_commit")
class GitCommitTool(BaseTool):
    tool_id = "git_commit"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="git_commit",
            description=(
                "Stage files and create a git commit."
                " Optionally stage specific files before committing."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "message": {
                        "type": "string",
                        "description": "Commit message.",
                    },
                    "repo_path": {
                        "type": "string",
                        "description": (
                            "Path to the git repository. Default: current directory."
                        ),
                    },
                    "files": {
                        "type": "string",
                        "description": (
                            "Comma-separated files to stage,"
                            ' or "." for all.'
                            " If omitted, commits already-staged files."
                        ),
                    },
                },
                "required": ["message"],
            },
            category="vcs",
            required_capabilities=["file:write"],
            requires_confirmation=True,
        )

    def execute(self, **params: Any) -> ToolResult:
        message = params.get("message", "")
        if not message:
            return ToolResult(
                tool_name="git_commit",
                content="No commit message provided.",
                success=False,
            )

        repo_path = params.get("repo_path", ".")
        files = params.get("files")

        if files:
            file_list = [f.strip() for f in files.split(",") if f.strip()]
            if not file_list:
                return ToolResult(
                    tool_name="git_commit",
                    content="Empty files list after parsing.",
                    success=False,
                )
            add_result = _run_git(
                ["git", "add"] + file_list,
                cwd=repo_path,
            )
            if not add_result.success:
                return ToolResult(
                    tool_name="git_commit",
                    content=f"git add failed: {add_result.content}",
                    success=False,
                    metadata=add_result.metadata,
                )

        return _run_git(
            ["git", "commit", "-m", message],
            cwd=repo_path,
        )


@ToolRegistry.register("git_log")
class GitLogTool(BaseTool):
    tool_id = "git_log"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="git_log",
            description=(
                "Show recent commit history of a git repository."
                " Returns the last N commits."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "repo_path": {
                        "type": "string",
                        "description": (
                            "Path to the git repository. Default: current directory."
                        ),
                    },
                    "count": {
                        "type": "integer",
                        "description": ("Number of commits to show. Default: 10."),
                    },
                    "oneline": {
                        "type": "boolean",
                        "description": ("Use --oneline format. Default: true."),
                    },
                },
                "required": [],
            },
            category="vcs",
            required_capabilities=["file:read"],
        )

    def execute(self, **params: Any) -> ToolResult:
        repo_path = params.get("repo_path", ".")
        count = params.get("count", 10)
        oneline = params.get("oneline", True)

        try:
            _rust = get_rust_module()
            output = _rust.GitLogTool().execute(repo_path, count)
            return ToolResult(
                tool_name="git_log",
                content=output or "(no output)",
                success=True,
                metadata={"returncode": 0},
            )
        except Exception as exc:
            logger.debug("Rust git_log fallback to CLI: %s", exc)

        cmd = ["git", "log", f"-{count}"]
        if oneline:
            cmd.append("--oneline")

        return _run_git(cmd, cwd=repo_path)


@ToolRegistry.register("git_clone")
class GitCloneTool(BaseTool):
    """Clone a git repository to a local path."""

    tool_id = "git_clone"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="git_clone",
            description=(
                "Clone a git repository. Prefer github_open_repo for GitHub "
                "repos (handles auth + default workspace). Use this for "
                "explicit URL + destination path."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "url": {
                        "type": "string",
                        "description": "Git repository URL to clone.",
                    },
                    "dest": {
                        "type": "string",
                        "description": "Local destination directory.",
                    },
                    "branch": {
                        "type": "string",
                        "description": "Optional branch to clone.",
                    },
                },
                "required": ["url", "dest"],
            },
            category="vcs",
            required_capabilities=["network:fetch", "file:write"],
        )

    def execute(self, **params: Any) -> ToolResult:
        url = (params.get("url") or "").strip()
        dest = (params.get("dest") or "").strip()
        branch = (params.get("branch") or "").strip() or None
        if not url or not dest:
            return ToolResult(
                tool_name="git_clone",
                content="Both url and dest are required.",
                success=False,
            )
        cmd = ["git", "clone", "--depth", "50"]
        if branch:
            cmd += ["--branch", branch]
        cmd += [url, dest]
        return _run_git(cmd, cwd=".", timeout=600)


@ToolRegistry.register("git_pull")
class GitPullTool(BaseTool):
    tool_id = "git_pull"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="git_pull",
            description="Pull latest changes into a local git repository.",
            parameters={
                "type": "object",
                "properties": {
                    "repo_path": {
                        "type": "string",
                        "description": "Path to the git repository.",
                    },
                },
                "required": [],
            },
            category="vcs",
            required_capabilities=["network:fetch", "file:write"],
        )

    def execute(self, **params: Any) -> ToolResult:
        repo_path = params.get("repo_path", ".")
        return _run_git(["git", "pull", "--ff-only"], cwd=repo_path)


@ToolRegistry.register("git_push")
class GitPushTool(BaseTool):
    """Push commits to origin; uses GitHub connector token when needed."""

    tool_id = "git_push"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="git_push",
            description=(
                "Push local commits to the remote (origin). "
                "For GitHub, uses the connected PAT when available. "
                "Requires confirmation."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "repo_path": {
                        "type": "string",
                        "description": "Path to the git repository.",
                    },
                    "remote": {
                        "type": "string",
                        "description": "Remote name (default origin).",
                    },
                    "branch": {
                        "type": "string",
                        "description": "Branch to push (default current).",
                    },
                    "set_upstream": {
                        "type": "boolean",
                        "description": "Pass -u to set upstream (default true).",
                    },
                },
                "required": [],
            },
            category="vcs",
            required_capabilities=["network:fetch", "file:write"],
            requires_confirmation=True,
        )

    def execute(self, **params: Any) -> ToolResult:
        repo_path = params.get("repo_path", ".")
        remote = (params.get("remote") or "origin").strip()
        branch = (params.get("branch") or "").strip()
        set_upstream = params.get("set_upstream", True)

        err = _check_git()
        if err:
            return ToolResult(tool_name="git_push", content=err, success=False)

        # Detect GitHub remote and temporarily use token URL for auth
        remote_url_res = subprocess.run(
            ["git", "remote", "get-url", remote],
            capture_output=True,
            text=True,
            cwd=repo_path,
            timeout=30,
        )
        original_url = (remote_url_res.stdout or "").strip()
        token = _load_github_token()
        temp_auth = False

        if token and "github.com" in original_url and "x-access-token" not in original_url:
            # Build authenticated URL
            if original_url.startswith("git@github.com:"):
                path = original_url.split(":", 1)[1]
                auth_url = f"https://x-access-token:{token}@github.com/{path}"
            elif original_url.startswith("https://github.com/"):
                path = original_url.removeprefix("https://github.com/")
                auth_url = f"https://x-access-token:{token}@github.com/{path}"
            else:
                auth_url = original_url
            if auth_url != original_url:
                subprocess.run(
                    ["git", "remote", "set-url", remote, auth_url],
                    cwd=repo_path,
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
                temp_auth = True

        try:
            cmd = ["git", "push"]
            if set_upstream:
                cmd.append("-u")
            cmd.append(remote)
            if branch:
                cmd.append(branch)
            result = _run_git(cmd, cwd=repo_path, timeout=180)
            # Scrub token from any leaked output
            if token and token in (result.content or ""):
                result = ToolResult(
                    tool_name=result.tool_name,
                    content=result.content.replace(token, "***"),
                    success=result.success,
                    metadata=result.metadata,
                )
            return result
        finally:
            if temp_auth and original_url:
                subprocess.run(
                    ["git", "remote", "set-url", remote, original_url],
                    cwd=repo_path,
                    capture_output=True,
                    text=True,
                    timeout=30,
                )


__all__ = [
    "GitStatusTool",
    "GitDiffTool",
    "GitCommitTool",
    "GitLogTool",
    "GitCloneTool",
    "GitPullTool",
    "GitPushTool",
]
