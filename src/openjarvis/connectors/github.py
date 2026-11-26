"""GitHub data connector — notifications, assigned issues, and open PRs.

Uses a Personal Access Token (classic or fine-grained) stored under
``~/.openjarvis/connectors/github.json``.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

import httpx

from openjarvis.connectors._stubs import BaseConnector, Document, SyncStatus
from openjarvis.core.config import DEFAULT_CONFIG_DIR
from openjarvis.core.registry import ConnectorRegistry

_DEFAULT_TOKEN_PATH = str(DEFAULT_CONFIG_DIR / "connectors" / "github.json")
_API = "https://api.github.com"


def _headers(token: str) -> Dict[str, str]:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }


def _get_json(token: str, path: str, params: Optional[Dict[str, str]] = None) -> Any:
    resp = httpx.get(
        f"{_API}{path}",
        headers=_headers(token),
        params=params or {},
        timeout=45.0,
    )
    resp.raise_for_status()
    return resp.json()


def _parse_ts(value: str | None) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return datetime.now(timezone.utc)


@ConnectorRegistry.register("github")
class GitHubConnector(BaseConnector):
    """Index GitHub notifications, assigned issues, and open pull requests."""

    connector_id = "github"
    display_name = "GitHub"
    auth_type = "token"

    def __init__(self, *, token_path: str = _DEFAULT_TOKEN_PATH) -> None:
        self._token_path = Path(token_path)
        self._status = SyncStatus()

    def _load_token(self) -> str:
        data = json.loads(self._token_path.read_text(encoding="utf-8"))
        return str(data["token"]).strip()

    def set_token(self, token: str) -> None:
        """Validate a PAT and persist it."""
        token = (token or "").strip()
        if not token:
            raise ValueError("A GitHub personal access token is required")
        # Prove the token works before writing credentials.
        _get_json(token, "/user")
        from openjarvis.security.file_utils import secure_write_json

        secure_write_json(self._token_path, {"token": token})

    def is_connected(self) -> bool:
        try:
            return bool(self._load_token())
        except (OSError, KeyError, json.JSONDecodeError, TypeError):
            return False

    def disconnect(self) -> None:
        if self._token_path.exists():
            self._token_path.unlink()

    def sync(
        self, *, since: Optional[datetime] = None, cursor: Optional[str] = None
    ) -> Iterator[Document]:
        token = self._load_token()
        self._status.state = "syncing"
        count = 0

        # --- Notifications ---
        notif_params: Dict[str, str] = {"all": "true", "per_page": "50"}
        if since is not None:
            notif_params["since"] = since.astimezone(timezone.utc).strftime(
                "%Y-%m-%dT%H:%M:%SZ"
            )
        try:
            notifications: List[Dict[str, Any]] = _get_json(
                token, "/notifications", notif_params
            )
        except Exception:
            notifications = []

        for notif in notifications:
            subject = notif.get("subject") or {}
            repo = (notif.get("repository") or {}).get("full_name", "")
            notif_id = str(notif.get("id", ""))
            title = subject.get("title") or "GitHub notification"
            reason = notif.get("reason", "")
            ntype = subject.get("type", "")
            content = (
                f"GitHub notification in {repo}.\n"
                f"Type: {ntype}. Reason: {reason}.\n"
                f"Title: {title}"
            )
            yield Document(
                doc_id=f"github:notification:{notif_id}",
                source="github",
                doc_type="notification",
                content=content,
                title=f"[{repo}] {title}" if repo else title,
                timestamp=_parse_ts(notif.get("updated_at")),
                url=subject.get("url"),
                metadata={"reason": reason, "repo": repo, "type": ntype},
            )
            count += 1

        # --- Issues assigned to the authenticated user ---
        try:
            issues: List[Dict[str, Any]] = _get_json(
                token,
                "/issues",
                {
                    "filter": "assigned",
                    "state": "open",
                    "per_page": "50",
                    "sort": "updated",
                },
            )
        except Exception:
            issues = []

        for issue in issues:
            # Pull requests also appear under /issues; skip pure PRs here
            # (handled below) when pull_request key is present — still useful
            # as issue-shaped docs, so include all.
            issue_id = str(issue.get("id", ""))
            number = issue.get("number", "")
            repo_url = (issue.get("repository_url") or "").rstrip("/")
            repo = repo_url.split("/")[-2:] if repo_url else []
            repo_name = "/".join(repo) if len(repo) == 2 else ""
            title = issue.get("title") or f"Issue #{number}"
            body = (issue.get("body") or "")[:4000]
            labels = ", ".join(
                (lab.get("name") or "") for lab in (issue.get("labels") or [])
            )
            content = (
                f"GitHub issue #{number} in {repo_name}.\n"
                f"Labels: {labels or 'none'}.\n\n{body}"
            )
            yield Document(
                doc_id=f"github:issue:{issue_id}",
                source="github",
                doc_type="issue",
                content=content,
                title=f"[{repo_name}] #{number} {title}" if repo_name else title,
                author=(issue.get("user") or {}).get("login", ""),
                timestamp=_parse_ts(issue.get("updated_at")),
                url=issue.get("html_url"),
                metadata={
                    "repo": repo_name,
                    "number": number,
                    "state": issue.get("state"),
                },
            )
            count += 1

        # --- Open PRs created by the user ---
        try:
            me = _get_json(token, "/user")
            login = me.get("login") or ""
        except Exception:
            login = ""

        if login:
            try:
                pr_items: List[Dict[str, Any]] = _get_json(
                    token,
                    "/search/issues",
                    {
                        "q": f"is:pr is:open author:{login}",
                        "per_page": "30",
                        "sort": "updated",
                    },
                ).get("items", [])
            except Exception:
                pr_items = []

            for pr in pr_items:
                pr_id = str(pr.get("id", ""))
                number = pr.get("number", "")
                title = pr.get("title") or f"PR #{number}"
                body = (pr.get("body") or "")[:4000]
                repo_url = (pr.get("repository_url") or "").rstrip("/")
                parts = repo_url.split("/")[-2:] if repo_url else []
                repo_name = "/".join(parts) if len(parts) == 2 else ""
                content = (
                    f"GitHub pull request #{number} in {repo_name}.\n\n{body}"
                )
                yield Document(
                    doc_id=f"github:pr:{pr_id}",
                    source="github",
                    doc_type="pull_request",
                    content=content,
                    title=f"[{repo_name}] PR #{number} {title}"
                    if repo_name
                    else title,
                    author=(pr.get("user") or {}).get("login", ""),
                    timestamp=_parse_ts(pr.get("updated_at")),
                    url=pr.get("html_url"),
                    metadata={"repo": repo_name, "number": number},
                )
                count += 1

        self._status.state = "idle"
        self._status.items_synced = count
        self._status.last_sync = datetime.now(timezone.utc)

    def sync_status(self) -> SyncStatus:
        return self._status
