"""Tools so agents can inspect and search connected data sources.

IMPORTANT: Full mailbox/repo sync is NOT done from chat — that freezes the
agent for minutes. Sync belongs in the Data Sources UI. Chat tools only:
  - report connection/index status (fast)
  - search already-indexed knowledge (fast)
  - never call SyncEngine for a whole source
"""

from __future__ import annotations

import logging
from typing import Any

from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec

logger = logging.getLogger(__name__)


def _get_connector(connector_id: str):
    try:
        from openjarvis.core.registry import ConnectorRegistry

        import openjarvis.connectors  # noqa: F401

        if not ConnectorRegistry.contains(connector_id):
            return None
        return ConnectorRegistry.get(connector_id)()
    except Exception:
        logger.debug("connector load failed for %s", connector_id, exc_info=True)
        return None


def _open_store():
    from openjarvis.connectors.store import KnowledgeStore

    return KnowledgeStore()


@ToolRegistry.register("connector_sync_status")
class ConnectorSyncStatusTool(BaseTool):
    """Fast status only — does not sync or download mail."""

    tool_id = "connector_sync_status"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="connector_sync_status",
            description=(
                "List connector status (Gmail, GitHub, …): connected or not, and "
                "how many knowledge chunks are already indexed. Use this when the "
                "user asks what is connected or whether email/GitHub is available. "
                "Does NOT download or sync data — safe and fast."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "connector_id": {
                        "type": "string",
                        "description": "Optional id (gmail, github). Omit for a short list.",
                    },
                },
                "required": [],
            },
            category="knowledge",
            timeout_seconds=15.0,
        )

    def execute(self, **params: Any) -> ToolResult:
        try:
            return self._run(**params)
        except Exception as exc:
            logger.exception("connector_sync_status failed")
            return ToolResult(
                tool_name="connector_sync_status",
                content=f"Could not read connector status: {exc}",
                success=False,
            )

    def _run(self, **params: Any) -> ToolResult:
        ids = params.get("connector_id")
        targets = (
            [str(ids).strip()]
            if ids
            else ["gmail", "github", "gcalendar", "gdrive", "metatrader5"]
        )

        lines: list[str] = []
        store = None
        try:
            store = _open_store()
        except Exception as exc:
            lines.append(f"(knowledge store unavailable: {exc})")

        try:
            for cid in targets:
                conn = _get_connector(cid)
                if conn is None:
                    lines.append(f"{cid}: not registered")
                    continue
                try:
                    connected = bool(conn.is_connected())
                except Exception as exc:
                    lines.append(f"{cid}: connection check failed ({exc})")
                    continue

                chunks: Any = "?"
                if store is not None:
                    try:
                        row = store._conn.execute(
                            "SELECT COUNT(*) FROM knowledge_chunks "
                            "WHERE source = ? AND deleted_at IS NULL",
                            (cid,),
                        ).fetchone()
                        chunks = row[0] if row else 0
                    except Exception:
                        chunks = "?"

                lines.append(
                    f"{cid}: {'connected' if connected else 'NOT connected'}, "
                    f"indexed_chunks={chunks}"
                )
        finally:
            if store is not None:
                try:
                    store.close()
                except Exception:
                    pass

        lines.append("")
        lines.append(
            "To READ recent email use gmail_recent (live, limited). "
            "To search already-indexed data use connector_search. "
            "Do NOT call connector_sync from chat — full sync freezes the session; "
            "use Data Sources → Sync in the UI instead."
        )
        return ToolResult(
            tool_name="connector_sync_status",
            content="\n".join(lines),
            success=True,
        )


@ToolRegistry.register("connector_sync")
class ConnectorSyncTool(BaseTool):
    """Intentionally blocked in chat — full sync freezes the agent."""

    tool_id = "connector_sync"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="connector_sync",
            description=(
                "DEPRECATED in chat. Full source sync is disabled here because it "
                "blocks the UI for a long time. Tell the user to open Data Sources "
                "and press Sync. For email, use gmail_recent instead."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "connector_id": {
                        "type": "string",
                        "description": "e.g. gmail or github",
                    },
                },
                "required": ["connector_id"],
            },
            category="knowledge",
            timeout_seconds=5.0,
        )

    def execute(self, **params: Any) -> ToolResult:
        cid = (params.get("connector_id") or "").strip() or "that source"
        return ToolResult(
            tool_name="connector_sync",
            content=(
                f"Full sync of '{cid}' is disabled in chat to prevent freezes. "
                "Open **Data Sources** in the UI and press **Sync** there. "
                "For recent Gmail, call **gmail_recent**. "
                "For already-indexed mail/files, call **connector_search**."
            ),
            success=False,
        )


@ToolRegistry.register("connector_search")
class ConnectorSearchTool(BaseTool):
    tool_id = "connector_search"

    def __init__(self, store: Any = None) -> None:
        self._store = store

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="connector_search",
            description=(
                "Search already-indexed personal data (FTS). source='gmail' or "
                "'github'. If indexed_chunks is 0, tell the user to Sync in Data "
                "Sources UI — do not run connector_sync. For live recent email, "
                "prefer gmail_recent."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search text"},
                    "source": {
                        "type": "string",
                        "description": "gmail | github | …",
                    },
                    "top_k": {"type": "integer", "description": "Max hits (default 8)"},
                },
                "required": ["query"],
            },
            category="knowledge",
            timeout_seconds=20.0,
        )

    def execute(self, **params: Any) -> ToolResult:
        try:
            return self._run(**params)
        except Exception as exc:
            logger.exception("connector_search failed")
            return ToolResult(
                tool_name="connector_search",
                content=f"Search failed: {exc}",
                success=False,
            )

    def _run(self, **params: Any) -> ToolResult:
        query = (params.get("query") or "").strip()
        if not query:
            return ToolResult(
                tool_name="connector_search",
                content="query is required",
                success=False,
            )
        source = (params.get("source") or "").strip() or None
        try:
            top_k = int(params.get("top_k") or 8)
        except (TypeError, ValueError):
            top_k = 8
        top_k = max(1, min(20, top_k))

        owns_store = False
        store = self._store
        if store is None:
            try:
                store = _open_store()
                owns_store = True
            except Exception as exc:
                return ToolResult(
                    tool_name="connector_search",
                    content=f"Knowledge store unavailable: {exc}",
                    success=False,
                )

        try:
            results = store.retrieve(query, top_k=top_k, source=source)
        except Exception as exc:
            return ToolResult(
                tool_name="connector_search",
                content=f"Search failed: {exc}",
                success=False,
            )
        finally:
            if owns_store and store is not None:
                try:
                    store.close()
                except Exception:
                    pass

        if not results:
            return ToolResult(
                tool_name="connector_search",
                content=(
                    f"No indexed results for {query!r}"
                    + (f" (source={source})" if source else "")
                    + ". If the connector is connected, open Data Sources → Sync "
                    "(do not full-sync from chat). For recent email use gmail_recent."
                ),
                success=True,
                metadata={"num_results": 0},
            )

        lines: list[str] = []
        for i, r in enumerate(results, start=1):
            meta = getattr(r, "metadata", None) or {}
            if not isinstance(meta, dict):
                meta = {}
            title = meta.get("title") or ""
            src = getattr(r, "source", None) or meta.get("source", "")
            content = getattr(r, "content", "") or ""
            lines.append(f"{i}. [{src}] {title}".strip())
            lines.append(content[:1500])
            lines.append("")

        return ToolResult(
            tool_name="connector_search",
            content="\n".join(lines).rstrip(),
            success=True,
            metadata={"num_results": len(results)},
        )


__all__ = [
    "ConnectorSyncStatusTool",
    "ConnectorSyncTool",
    "ConnectorSearchTool",
]
