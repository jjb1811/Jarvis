"""Tools so agents can sync and search connected data sources (Gmail, GitHub, …)."""

from __future__ import annotations

import logging
from typing import Any, Optional

from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec

logger = logging.getLogger(__name__)


def _get_connector(connector_id: str):
    try:
        from openjarvis.core.registry import ConnectorRegistry

        import openjarvis.connectors  # noqa: F401

        cls = ConnectorRegistry.get(connector_id)
        if cls is None:
            return None
        return cls()
    except Exception:
        logger.debug("connector load failed for %s", connector_id, exc_info=True)
        return None


def _open_store():
    from openjarvis.connectors.store import KnowledgeStore

    return KnowledgeStore()


@ToolRegistry.register("connector_sync_status")
class ConnectorSyncStatusTool(BaseTool):
    tool_id = "connector_sync_status"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="connector_sync_status",
            description=(
                "Check Gmail, GitHub, and other data sources: connected or not, "
                "and how many knowledge chunks are indexed. Use when email/GitHub "
                "answers seem empty."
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
        )

    def execute(self, **params: Any) -> ToolResult:
        ids = params.get("connector_id")
        targets = [str(ids).strip()] if ids else ["gmail", "github", "gcalendar", "gdrive"]

        lines: list[str] = []
        try:
            store = _open_store()
        except Exception as exc:
            store = None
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

                chunks = "?"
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

                st_extra = ""
                try:
                    st = conn.sync_status()
                    st_extra = (
                        f", state={getattr(st, 'state', '?')}, "
                        f"items_synced={getattr(st, 'items_synced', '?')}"
                    )
                except Exception:
                    pass

                lines.append(
                    f"{cid}: {'connected' if connected else 'NOT connected'}, "
                    f"indexed_chunks={chunks}{st_extra}"
                )
        finally:
            if store is not None:
                try:
                    store.close()
                except Exception:
                    pass

        lines.append("")
        lines.append(
            "If connected but indexed_chunks=0, run connector_sync for that id, "
            "then connector_search or knowledge_search."
        )
        return ToolResult(
            tool_name="connector_sync_status",
            content="\n".join(lines),
            success=True,
        )


@ToolRegistry.register("connector_sync")
class ConnectorSyncTool(BaseTool):
    tool_id = "connector_sync"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="connector_sync",
            description=(
                "Sync a connected source into local knowledge (same pipeline as "
                "Data Sources). Use connector_id=gmail or github. Required before "
                "search if indexed_chunks is 0."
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
            required_capabilities=["network:fetch"],
        )

    def execute(self, **params: Any) -> ToolResult:
        cid = (params.get("connector_id") or "").strip()
        if not cid:
            return ToolResult(
                tool_name="connector_sync",
                content="connector_id is required (gmail or github)",
                success=False,
            )

        conn = _get_connector(cid)
        if conn is None:
            return ToolResult(
                tool_name="connector_sync",
                content=f"Unknown connector: {cid}",
                success=False,
            )

        try:
            if not conn.is_connected():
                return ToolResult(
                    tool_name="connector_sync",
                    content=(
                        f"{cid} is not connected. Open Data Sources, connect it, "
                        "then retry."
                    ),
                    success=False,
                )
        except Exception as exc:
            return ToolResult(
                tool_name="connector_sync",
                content=f"Cannot check {cid}: {exc}",
                success=False,
            )

        try:
            from openjarvis.connectors.embeddings import default_embedder
            from openjarvis.connectors.pipeline import IngestionPipeline
            from openjarvis.connectors.store import KnowledgeStore
            from openjarvis.connectors.sync_engine import SyncEngine

            with KnowledgeStore() as store:
                before = store._conn.execute(
                    "SELECT COUNT(*) FROM knowledge_chunks "
                    "WHERE source = ? AND deleted_at IS NULL",
                    (cid,),
                ).fetchone()
                before_n = int(before[0]) if before else 0

                try:
                    embedder = default_embedder()
                except Exception:
                    embedder = None

                with SyncEngine(
                    pipeline=IngestionPipeline(store=store, embedder=embedder),
                ) as engine:
                    engine.sync(conn)

                after = store._conn.execute(
                    "SELECT COUNT(*) FROM knowledge_chunks "
                    "WHERE source = ? AND deleted_at IS NULL",
                    (cid,),
                ).fetchone()
                after_n = int(after[0]) if after else 0

            return ToolResult(
                tool_name="connector_sync",
                content=(
                    f"Sync finished for {cid}. "
                    f"Indexed chunks: {before_n} → {after_n}. "
                    f"Now use connector_search query=... source={cid}"
                ),
                success=True,
                metadata={"connector_id": cid, "chunks": after_n},
            )
        except Exception as exc:
            logger.exception("connector_sync failed for %s", cid)
            return ToolResult(
                tool_name="connector_sync",
                content=f"Sync failed for {cid}: {exc}",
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
                "Search synced personal data. Use source='gmail' or 'github'. "
                "If empty, run connector_sync first."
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
        )

    def execute(self, **params: Any) -> ToolResult:
        query = (params.get("query") or "").strip()
        if not query:
            return ToolResult(
                tool_name="connector_search",
                content="query is required",
                success=False,
            )
        source = (params.get("source") or "").strip() or None
        top_k = int(params.get("top_k") or 8)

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
                    f"No results for {query!r}"
                    + (f" (source={source})" if source else "")
                    + ". If the connector is connected, run connector_sync then retry."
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
            lines.append(content[:2000])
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
