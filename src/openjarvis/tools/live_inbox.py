"""Live inbox helpers — fetch recent Gmail without a full knowledge sync."""

from __future__ import annotations

import logging
from typing import Any, List, Optional

from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec

logger = logging.getLogger(__name__)


def _try_connector(connector_id: str) -> Optional[Any]:
    """Instantiate a connector if registered; return None on any failure."""
    try:
        from openjarvis.core.registry import ConnectorRegistry

        import openjarvis.connectors  # noqa: F401

        if not ConnectorRegistry.contains(connector_id):
            return None
        return ConnectorRegistry.get(connector_id)()
    except Exception:
        logger.debug("connector %s unavailable", connector_id, exc_info=True)
        return None


@ToolRegistry.register("gmail_recent")
class GmailRecentTool(BaseTool):
    """Fetch a few recent Gmail messages via live API or IMAP (no knowledge.db)."""

    tool_id = "gmail_recent"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="gmail_recent",
            description=(
                "Get the user's most recent Gmail messages LIVE (limited count). "
                "Works with OAuth Gmail or Gmail IMAP (app password). "
                "ALWAYS prefer this for latest/recent email or inbox. "
                "Never use connector_sync for this."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "max_results": {
                        "type": "integer",
                        "description": "How many messages to fetch (1–8, default 5).",
                    },
                    "query": {
                        "type": "string",
                        "description": (
                            "Optional Gmail search query (OAuth path), e.g. is:unread, "
                            "from:boss@example.com, newer_than:7d. "
                            "Ignored on pure IMAP fallback."
                        ),
                    },
                },
                "required": [],
            },
            category="knowledge",
            required_capabilities=["network:fetch"],
            timeout_seconds=45.0,
        )

    def execute(self, **params: Any) -> ToolResult:
        try:
            return self._run(**params)
        except Exception as exc:
            logger.exception("gmail_recent failed")
            return ToolResult(
                tool_name="gmail_recent",
                content=(
                    f"Could not fetch Gmail: {exc}. "
                    "Reconnect under Data Sources (OAuth Gmail or Gmail IMAP), "
                    "or run: uv run jarvis connect gmail_imap"
                ),
                success=False,
            )

    def _run(self, **params: Any) -> ToolResult:
        max_results = params.get("max_results", 5)
        try:
            max_results = int(max_results)
        except (TypeError, ValueError):
            max_results = 5
        max_results = max(1, min(8, max_results))
        query = (params.get("query") or "").strip()

        # Prefer OAuth Gmail, then Gmail IMAP (app password)
        oauth = _try_connector("gmail")
        imap = _try_connector("gmail_imap")

        oauth_ok = bool(oauth and oauth.is_connected())
        imap_ok = bool(imap and imap.is_connected())

        if not oauth_ok and not imap_ok:
            return ToolResult(
                tool_name="gmail_recent",
                content=(
                    "Gmail is not connected.\n"
                    "Option A (OAuth): Data Sources → Gmail → Connect, or\n"
                    "  uv run jarvis connect gmail\n"
                    "Option B (IMAP + app password): Data Sources → Gmail (IMAP), or\n"
                    "  uv run jarvis connect gmail_imap\n"
                    "App passwords: https://myaccount.google.com/apppasswords"
                ),
                success=False,
            )

        docs: list = []
        path_used = ""

        if oauth_ok:
            path_used = "oauth"
            if hasattr(oauth, "fetch_recent"):
                docs = list(oauth.fetch_recent(max_results=max_results, query=query))
            else:
                docs = self._sync_limited(oauth, max_results=max_results, query=query)
        elif imap_ok:
            path_used = "imap"
            docs = self._sync_limited_imap(imap, max_results=max_results)

        if not docs:
            return ToolResult(
                tool_name="gmail_recent",
                content=(
                    "No messages returned"
                    + (f" (query={query!r})" if query and path_used == "oauth" else "")
                    + f" via {path_used}. Mailbox may be empty, or credentials need "
                    "reconnecting under Data Sources."
                ),
                success=True,
                metadata={"path": path_used, "count": 0},
            )

        lines: List[str] = [
            f"Recent Gmail ({len(docs)} message(s) via {path_used}):",
            "",
        ]
        for i, doc in enumerate(docs, start=1):
            title = getattr(doc, "title", "") or "(no subject)"
            author = getattr(doc, "author", "") or ""
            ts = getattr(doc, "timestamp", None)
            body = (getattr(doc, "content", "") or "").strip()
            if len(body) > 600):
                body = body[:600] + "…"
            when = str(ts) if ts is not None else ""
            lines.append(f"{i}. {title}")
            if author:
                lines.append(f"   From: {author}")
            if when:
                lines.append(f"   When: {when}")
            if body:
                lines.append(f"   {body}")
            lines.append("")

        return ToolResult(
            tool_name="gmail_recent",
            content="\n".join(lines).rstrip(),
            success=True,
            metadata={"count": len(docs), "path": path_used},
        )

    def _sync_limited(self, conn: Any, *, max_results: int, query: str) -> list:
        """Pull at most max_results documents from OAuth Gmail."""
        out: list = []
        kwargs: dict[str, Any] = {}
        extra = query if query else "newer_than:30d"
        kwargs["query_extra"] = extra
        try:
            for doc in conn.sync(**kwargs):
                out.append(doc)
                if len(out) >= max_results:
                    break
        except TypeError:
            for doc in conn.sync():
                out.append(doc)
                if len(out) >= max_results:
                    break
        return out

    def _sync_limited_imap(self, conn: Any, *, max_results: int) -> list:
        """Pull at most max_results from IMAP (newest first if connector supports it)."""
        out: list = []
        try:
            # Prefer bounded constructor if connector supports max_messages
            try:
                from openjarvis.core.registry import ConnectorRegistry

                bounded = ConnectorRegistry.get("gmail_imap")(max_messages=max_results)
                if bounded.is_connected():
                    conn = bounded
            except Exception:
                pass
            for doc in conn.sync():
                out.append(doc)
                if len(out) >= max_results:
                    break
        except Exception:
            logger.exception("IMAP limited sync failed")
            raise
        return out


__all__ = ["GmailRecentTool"]
