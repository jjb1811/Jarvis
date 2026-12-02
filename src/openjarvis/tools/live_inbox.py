"""Live inbox helpers — fetch recent Gmail without a full knowledge sync."""

from __future__ import annotations

import logging
from typing import Any, List

from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec

logger = logging.getLogger(__name__)


@ToolRegistry.register("gmail_recent")
class GmailRecentTool(BaseTool):
    """Fetch a few recent Gmail messages via the live API (no knowledge.db)."""

    tool_id = "gmail_recent"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="gmail_recent",
            description=(
                "Get the user's most recent Gmail messages LIVE from the Gmail API "
                "(limited count). ALWAYS prefer this for latest/recent email, inbox, "
                "or 'what's in my mail'. Never use connector_sync for this. "
                "Does not require knowledge indexing."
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
                            "Optional Gmail search query, e.g. is:unread, "
                            "from:boss@example.com, newer_than:7d."
                        ),
                    },
                },
                "required": [],
            },
            category="knowledge",
            required_capabilities=["network:fetch"],
            # Hard cap so a hung OAuth/network call does not freeze the UI forever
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
                    "If the connector shows Connected, try disconnecting and "
                    "reconnecting under Data Sources (OAuth may have expired)."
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

        from openjarvis.core.registry import ConnectorRegistry

        try:
            import openjarvis.connectors.gmail  # noqa: F401
        except Exception:
            pass

        if not ConnectorRegistry.contains("gmail"):
            return ToolResult(
                tool_name="gmail_recent",
                content="Gmail connector is not available in this install.",
                success=False,
            )

        conn = ConnectorRegistry.get("gmail")()
        if not conn.is_connected():
            return ToolResult(
                tool_name="gmail_recent",
                content=(
                    "Gmail is not connected. Open Data Sources → Gmail → Connect, "
                    "complete Google sign-in, then try again."
                ),
                success=False,
            )

        if hasattr(conn, "fetch_recent"):
            docs = list(conn.fetch_recent(max_results=max_results, query=query))
        else:
            docs = self._sync_limited(conn, max_results=max_results, query=query)

        if not docs:
            return ToolResult(
                tool_name="gmail_recent",
                content=(
                    "No messages returned. "
                    + (f"Query={query!r}. " if query else "")
                    + "Mailbox may be empty, or the OAuth token lacks gmail.readonly. "
                    "Try reconnecting Gmail under Data Sources."
                ),
                success=True,
            )

        lines: List[str] = [f"Recent Gmail ({len(docs)} message(s)):", ""]
        for i, doc in enumerate(docs, start=1):
            title = getattr(doc, "title", "") or "(no subject)"
            author = getattr(doc, "author", "") or ""
            ts = getattr(doc, "timestamp", None)
            body = (getattr(doc, "content", "") or "").strip()
            if len(body) > 600:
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
            metadata={"count": len(docs)},
        )

    def _sync_limited(self, conn: Any, *, max_results: int, query: str) -> list:
        """Pull at most max_results documents — never the whole mailbox."""
        out: list = []
        kwargs: dict[str, Any] = {}
        # Prefer recent primary inbox-ish mail when no query given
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


__all__ = ["GmailRecentTool"]
