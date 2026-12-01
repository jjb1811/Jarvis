"""Tools so agents can actually use connected data sources (Gmail, GitHub, …)."""

from __future__ import annotations

from typing import Any, Optional

from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec


def _get_store():
    try:
        from openjarvis.connectors.store import KnowledgeStore

        return KnowledgeStore()
    except Exception:
        return None


def _get_connector(connector_id: str):
    try:
        from openjarvis.core.registry import ConnectorRegistry

        # Ensure connectors package is imported
        import openjarvis.connectors  # noqa: F401

        cls = ConnectorRegistry.get(connector_id)
        if cls is None:
            return None
        return cls()
    except Exception:
        return None


@ToolRegistry.register("connector_sync_status")
class ConnectorSyncStatusTool(BaseTool):
    """Report connection + last sync status for data sources."""

    tool_id = "connector_sync_status"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="connector_sync_status",
            description=(
                "Check whether Gmail, GitHub, or other data sources are connected "
                "and whether their data has been synced into searchable knowledge. "
                "Use this when the user asks about email or GitHub and results are empty."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "connector_id": {
                        "type": "string",
                        "description": (
                            "Optional id: gmail, github, etc. "
                            "Omit to list common connectors."
                        ),
                    },
                },
                "required": [],
            },
            category="knowledge",
        )

    def execute(self, **params: Any) -> ToolResult:
        ids = params.get("connector_id")
        if ids:
            targets = [str(ids).strip()]
        else:
            targets = ["gmail", "github", "gcalendar", "gdrive", "slack", "notion"]

        lines: list[str] = []
        for cid in targets:
            conn = _get_connector(cid)
            if conn is None:
                lines.append(f"{cid}: not available in this build")
                continue
            try:
                connected = bool(conn.is_connected())
            except Exception as exc:
                lines.append(f"{cid}: error checking connection ({exc})")
                continue
            status_extra = ""
            try:
                st = conn.sync_status()
                status_extra = (
                    f", sync_state={getattr(st, 'state', '?')}, "
                    f"items={getattr(st, 'items_synced', '?')}, "
                    f"last={getattr(st, 'last_sync', None)}"
                )
            except Exception:
                pass
            lines.append(
                f"{cid}: {'connected' if connected else 'not connected'}{status_extra}"
            )

        lines.append("")
        lines.append(
            "Connected only means credentials exist. "
            "Data is usable after sync — use connector_sync then knowledge_search / connector_search."
        )
        return ToolResult(
            tool_name="connector_sync_status",
            content="\n".join(lines),
            success=True,
        )


@ToolRegistry.register("connector_sync")
class ConnectorSyncTool(BaseTool):
    """Pull latest data from a connected source into the knowledge store."""

    tool_id = "connector_sync"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="connector_sync",
            description=(
                "Sync a connected data source (e.g. gmail, github) into local "
                "knowledge so it can be searched. Call this if connector_search "
                "returns nothing but the source shows connected."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "connector_id": {
                        "type": "string",
                        "description": "Connector id, e.g. gmail or github.",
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
                content="connector_id is required (e.g. gmail, github)",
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
                        f"{cid} is not connected. Connect it under Data Sources first."
                    ),
                    success=False,
                )
        except Exception as exc:
            return ToolResult(
                tool_name="connector_sync",
                content=f"Cannot check {cid}: {exc}",
                success=False,
            )

        store = _get_store()
        count = 0
        errors: list[str] = []
        try:
            for doc in conn.sync():
                count += 1
                if store is not None:
                    try:
                        # Best-effort ingest — store APIs vary by version
                        if hasattr(store, "upsert_document"):
                            store.upsert_document(doc)
                        elif hasattr(store, "add_document"):
                            store.add_document(doc)
                        elif hasattr(store, "ingest"):
                            store.ingest(doc)
                    except Exception as exc:
                        if len(errors) < 3:
                            errors.append(str(exc))
        except Exception as exc:
            return ToolResult(
                tool_name="connector_sync",
                content=f"Sync failed for {cid}: {exc}",
                success=False,
            )

        msg = f"Synced {cid}: {count} documents."
        if store is None:
            msg += " (No knowledge store — documents were pulled but not indexed.)"
        if errors:
            msg += " Index warnings: " + "; ".join(errors)
        msg += " Next: connector_search or knowledge_search with source filter."
        return ToolResult(
            tool_name="connector_sync",
            content=msg,
            success=True,
            metadata={"connector_id": cid, "count": count},
        )


@ToolRegistry.register("connector_search")
class ConnectorSearchTool(BaseTool):
    """Search synced connector data (Gmail, GitHub notifications, etc.)."""

    tool_id = "connector_search"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="connector_search",
            description=(
                "Search personal data from connected sources. "
                "Use source='gmail' for email, source='github' for GitHub "
                "notifications/issues/PRs. If empty, run connector_sync first."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Search text.",
                    },
                    "source": {
                        "type": "string",
                        "description": "Optional source filter: gmail, github, …",
                    },
                    "top_k": {
                        "type": "integer",
                        "description": "Max hits (default 8).",
                    },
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

        store = _get_store()
        if store is None:
            return ToolResult(
                tool_name="connector_search",
                content="Knowledge store not available.",
                success=False,
            )

        try:
            if hasattr(store, "retrieve"):
                results = store.retrieve(
                    query, top_k=top_k, source=source
                )
            else:
                return ToolResult(
                    tool_name="connector_search",
                    content="Store does not support retrieve().",
                    success=False,
                )
        except TypeError:
            # older signature without source=
            try:
                results = store.retrieve(query, top_k=top_k)
            except Exception as exc:
                return ToolResult(
                    tool_name="connector_search",
                    content=f"Search failed: {exc}",
                    success=False,
                )
        except Exception as exc:
            return ToolResult(
                tool_name="connector_search",
                content=f"Search failed: {exc}",
                success=False,
            )

        if not results:
            hint = (
                f"No results for {query!r}"
                + (f" in source={source}" if source else "")
                + ". If the connector shows Connected, run connector_sync "
                f"for '{source or 'gmail or github'}' then search again."
            )
            return ToolResult(
                tool_name="connector_search",
                content=hint,
                success=True,
                metadata={"num_results": 0},
            )

        lines: list[str] = []
        for i, r in enumerate(results, start=1):
            meta = getattr(r, "metadata", None) or {}
            if not isinstance(meta, dict):
                meta = {}
            title = meta.get("title") or getattr(r, "title", "") or ""
            src = getattr(r, "source", None) or meta.get("source", "")
            content = getattr(r, "content", None) or str(r)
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
