"""FastAPI router for /v1/connectors — connector management endpoints."""

from __future__ import annotations

import logging
import threading
from functools import wraps
from typing import TYPE_CHECKING, Any, Dict, Optional

if TYPE_CHECKING:
    from starlette.requests import Request
else:
    try:
        from starlette.requests import Request
    except ImportError:
        Request = Any  # type: ignore[assignment,misc]

logger = logging.getLogger(__name__)

_instances: Dict[str, Any] = {}
_SYNC_STOP_TIMEOUT_SECONDS = 5.0


def _knowledge_sources(connector_id: str, connector: Any = None) -> tuple[str, ...]:
    if connector is not None and not isinstance(connector, type):
        getter = getattr(connector, "knowledge_sources", None)
        if callable(getter):
            return tuple(getter())
    explicit = getattr(connector, "indexed_sources", ())
    return tuple(explicit) if explicit else (connector_id,)


def _ensure_connectors_registered() -> None:
    import importlib
    import sys

    from openjarvis.core.registry import ConnectorRegistry

    try:
        import openjarvis.connectors  # noqa: F401
    except Exception:
        pass

    if not ConnectorRegistry.keys():
        for mod_name in list(sys.modules):
            if (
                mod_name.startswith("openjarvis.connectors.")
                and not mod_name.endswith("_stubs")
                and not mod_name.endswith("pipeline")
                and not mod_name.endswith("store")
                and not mod_name.endswith("chunker")
                and not mod_name.endswith("retriever")
                and not mod_name.endswith("sync_engine")
                and not mod_name.endswith("oauth")
                and not mod_name.endswith("embeddings")
            ):
                try:
                    importlib.reload(sys.modules[mod_name])
                except Exception:
                    pass


try:
    from pydantic import BaseModel as _BaseModel

    class ConnectRequest(_BaseModel):
        path: Optional[str] = None
        token: Optional[str] = None
        code: Optional[str] = None
        email: Optional[str] = None
        password: Optional[str] = None
        config: Optional[Dict[str, Any]] = None
        host: Optional[str] = None
        port: Optional[int] = None
        security: Optional[str] = None

except ImportError:
    ConnectRequest = None  # type: ignore[assignment,misc]


def create_connectors_router():
    try:
        from fastapi import APIRouter, HTTPException
    except ImportError as exc:
        raise ImportError(
            "fastapi and pydantic are required for the connectors router"
        ) from exc

    if ConnectRequest is None:
        raise ImportError("pydantic is required for the connectors router")

    from openjarvis.core.registry import ConnectorRegistry

    router = APIRouter(prefix="/v1/connectors", tags=["connectors"])

    def _get_or_create(connector_id: str) -> Any:
        if connector_id not in _instances:
            cls = ConnectorRegistry.get(connector_id)
            _instances[connector_id] = cls()
        return _instances[connector_id]

    def _connector_summary(connector_id: str, instance: Any) -> Dict[str, Any]:
        chunks = 0
        try:
            from openjarvis.connectors.store import KnowledgeStore

            sources = _knowledge_sources(connector_id, instance)
            placeholders = ", ".join("?" for _ in sources)
            with KnowledgeStore() as store:
                rows = store._conn.execute(
                    f"SELECT COUNT(*) FROM knowledge_chunks "
                    f"WHERE source IN ({placeholders})",
                    sources,
                ).fetchone()
                chunks = rows[0] if rows else 0
        except Exception:
            pass

        return {
            "connector_id": connector_id,
            "display_name": getattr(instance, "display_name", connector_id),
            "auth_type": getattr(instance, "auth_type", "unknown"),
            "connected": instance.is_connected(),
            "chunks": chunks,
        }

    def _maybe_oauth_client_pair(
        connector_id: str, req: ConnectRequest
    ) -> Optional[Dict[str, Any]]:
        from openjarvis.connectors.oauth import (
            get_provider_for_connector,
            save_client_credentials,
        )

        raw = (req.code or req.token or "").strip()
        provider = get_provider_for_connector(connector_id)

        is_google_pair = ".apps.googleusercontent.com" in raw
        is_non_google_pair = provider is not None and provider.name != "google"
        if ":" not in raw or not (is_google_pair or is_non_google_pair):
            return None

        if provider is None:
            raise HTTPException(
                status_code=400,
                detail=f"No OAuth provider configured for '{connector_id}'",
            )

        client_id, client_secret = raw.split(":", 1)
        client_id = client_id.strip()
        client_secret = client_secret.strip()
        if not client_id or not client_secret:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Malformed credentials — expected 'CLIENT_ID:CLIENT_SECRET'. "
                    f"Create an OAuth client at: {provider.setup_url}"
                ),
            )

        save_client_credentials(provider, client_id, client_secret)
        for cid in provider.connector_ids:
            _instances.pop(cid, None)

        return {
            "connector_id": connector_id,
            "connected": False,
            "status": "oauth_required",
            "oauth_start": f"/v1/connectors/{connector_id}/oauth/start",
            "sync_status": None,
        }

    _sync_threads: Dict[str, Any] = {}
    _sync_cancel_events: Dict[str, threading.Event] = {}
    _sync_state: Dict[str, Dict[str, Any]] = {}
    _sync_lock = threading.Lock()
    _sync_generations: Dict[str, int] = {}
    _lifecycle_lock = threading.RLock()

    def _disconnect_pending(connector_id: str) -> bool:
        with _sync_lock:
            cancel_event = _sync_cancel_events.get(connector_id)
            return (
                connector_id in _sync_threads
                and cancel_event is not None
                and cancel_event.is_set()
            )

    def _reject_pending_disconnect(connector_id: str) -> None:
        if _disconnect_pending(connector_id):
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Sync for '{connector_id}' is still stopping; "
                    "retry disconnect before reconnecting or syncing"
                ),
            )

    def _serialized_async(func):
        @wraps(func)
        async def wrapped(*args, **kwargs):
            with _lifecycle_lock:
                return await func(*args, **kwargs)

        return wrapped

    def _serialized_sync(func):
        @wraps(func)
        def wrapped(*args, **kwargs):
            with _lifecycle_lock:
                return func(*args, **kwargs)

        return wrapped

    def _publish_sync_state(
        connector_id: str,
        generation: int,
        state: Dict[str, Any],
    ) -> bool:
        with _sync_lock:
            if _sync_generations.get(connector_id, 0) != generation:
                return False
            _sync_state[connector_id] = state
            return True

    def _translate_sync_error(raw: str) -> str:
        if "401" in raw or "Unauthorized" in raw:
            return "Authentication failed — credentials may have expired."
        if "429" in raw or "Too Many Requests" in raw or "rate limited" in raw.lower():
            return "Rate limited — wait a minute and try again."
        if "403" in raw or "Forbidden" in raw:
            return "Permission denied — check API scopes."
        if "timeout" in raw.lower():
            return "Connection timed out."
        return raw

    @_serialized_sync
    def _start_sync(connector_id: str, instance: Any) -> str:
        with _sync_lock:
            existing = _sync_threads.get(connector_id)
            if existing and existing.is_alive():
                return "already_syncing"
            start_generation = _sync_generations.get(connector_id, 0)

        baseline_items = 0
        try:
            from openjarvis.connectors.pipeline import IngestionPipeline
            from openjarvis.connectors.store import KnowledgeStore
            from openjarvis.connectors.sync_engine import SyncEngine

            with KnowledgeStore() as store:
                with SyncEngine(
                    pipeline=IngestionPipeline(store=store),
                ) as engine:
                    cp = engine.get_checkpoint(connector_id)
            if cp and cp.get("items_synced") is not None:
                baseline_items = int(cp["items_synced"])
        except Exception:
            baseline_items = 0

        cancel_event = threading.Event()

        def _run_sync() -> None:
            try:
                from openjarvis.connectors.embeddings import default_embedder
                from openjarvis.connectors.pipeline import IngestionPipeline
                from openjarvis.connectors.store import KnowledgeStore
                from openjarvis.connectors.sync_engine import SyncEngine

                with KnowledgeStore() as store:
                    with SyncEngine(
                        pipeline=IngestionPipeline(
                            store=store, embedder=default_embedder()
                        ),
                    ) as engine:
                        engine.sync(instance, cancel_event=cancel_event)
                final_state = "cancelled" if cancel_event.is_set() else "complete"
                logger.info("Sync %s for %s", final_state, connector_id)
                _publish_sync_state(
                    connector_id,
                    start_generation,
                    {
                        "state": final_state,
                        "error": None,
                        "baseline_items": baseline_items,
                    },
                )
            except Exception as exc:
                if cancel_event.is_set():
                    _publish_sync_state(
                        connector_id,
                        start_generation,
                        {
                            "state": "cancelled",
                            "error": None,
                            "baseline_items": baseline_items,
                        },
                    )
                    return
                error_msg = _translate_sync_error(str(exc))
                logger.error("Sync failed for %s: %s", connector_id, error_msg)
                _publish_sync_state(
                    connector_id,
                    start_generation,
                    {
                        "state": "error",
                        "error": error_msg,
                        "baseline_items": baseline_items,
                    },
                )

        t = threading.Thread(target=_run_sync, daemon=True)
        with _sync_lock:
            if _sync_generations.get(connector_id, 0) != start_generation:
                return "cancelled"
            existing = _sync_threads.get(connector_id)
            if existing and existing.is_alive():
                return "already_syncing"
            _sync_state[connector_id] = {
                "state": "syncing",
                "error": None,
                "baseline_items": baseline_items,
            }
            _sync_cancel_events[connector_id] = cancel_event
            _sync_threads[connector_id] = t
            t.start()
        return "started"

    @router.get("")
    async def list_connectors():
        _ensure_connectors_registered()
        out = []
        for cid in ConnectorRegistry.keys():
            try:
                inst = _get_or_create(cid)
                out.append(_connector_summary(cid, inst))
            except Exception as exc:
                logger.warning("skip connector %s: %s", cid, exc)
        return out

    @router.get("/{connector_id}")
    async def connector_detail(connector_id: str):
        _ensure_connectors_registered()
        if not ConnectorRegistry.contains(connector_id):
            raise HTTPException(status_code=404, detail=f"Connector '{connector_id}' not found")
        inst = _get_or_create(connector_id)
        return _connector_summary(connector_id, inst)

    @router.post("/{connector_id}/connect")
    @_serialized_async
    async def connect_connector(connector_id: str, req: ConnectRequest):
        _ensure_connectors_registered()
        if not ConnectorRegistry.contains(connector_id):
            raise HTTPException(status_code=404, detail=f"Connector '{connector_id}' not found")
        _reject_pending_disconnect(connector_id)
        instance = _get_or_create(connector_id)

        try:
            auth_type = getattr(instance, "auth_type", "unknown")

            if auth_type == "filesystem":
                if req.path:
                    instance._vault_path = req.path
                    from pathlib import Path

                    instance._connected = Path(req.path).is_dir()

            elif auth_type == "oauth":
                directive = _maybe_oauth_client_pair(connector_id, req)
                if directive is not None:
                    return directive
                if (
                    req.email
                    and req.password
                    and hasattr(instance, "connect_with_credentials")
                ):
                    from starlette.concurrency import run_in_threadpool

                    connection_options: Dict[str, Any] = {}
                    if connector_id == "imap":
                        connection_options = {
                            "imap_host": req.host or "",
                            "imap_port": req.port,
                            "imap_security": req.security or "",
                        }
                    await run_in_threadpool(
                        instance.connect_with_credentials,
                        req.email,
                        req.password,
                        **connection_options,
                    )
                elif req.code:
                    from starlette.concurrency import run_in_threadpool

                    await run_in_threadpool(instance.handle_callback, req.code)
                elif req.token:
                    if hasattr(instance, "_token"):
                        instance._token = req.token
                    elif hasattr(instance, "set_token"):
                        from starlette.concurrency import run_in_threadpool

                        await run_in_threadpool(instance.set_token, req.token)
                    else:
                        from starlette.concurrency import run_in_threadpool

                        await run_in_threadpool(instance.handle_callback, req.token)

            elif connector_id in {"github_notifications", "github", "oura"}:
                if not req.token:
                    raise HTTPException(status_code=400, detail="A token is required")
                instance.set_token(req.token)

            elif connector_id == "metatrader5":
                path = (req.path or req.token or "").strip()
                instance.set_token(path)

            elif connector_id == "weather":
                if not req.token:
                    raise HTTPException(
                        status_code=400, detail="An OpenWeather API key is required"
                    )
                location = (req.config or {}).get("location")
                if not isinstance(location, str) or not location.strip():
                    raise HTTPException(
                        status_code=400, detail="A weather location is required"
                    )
                instance.configure(api_key=req.token, location=location)

            elif connector_id == "news_rss":
                feeds = (req.config or {}).get("feeds")
                if not isinstance(feeds, list):
                    raise HTTPException(
                        status_code=400, detail="At least one RSS feed URL is required"
                    )
                instance.configure(feeds)

            else:
                if req.token and hasattr(instance, "set_token"):
                    instance.set_token(req.token)
                elif req.token and hasattr(instance, "_token"):
                    instance._token = req.token
                elif req.token and hasattr(instance, "handle_callback"):
                    instance.handle_callback(req.token)
                if req.email and hasattr(instance, "_email"):
                    instance._email = req.email
                if req.password and hasattr(instance, "_password"):
                    instance._password = req.password
                if req.path and hasattr(instance, "set_token"):
                    instance.set_token(req.path)

        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        sync_status: Optional[str] = None
        if instance.is_connected():
            sync_status = _start_sync(connector_id, instance)

        return {
            "connector_id": connector_id,
            "connected": instance.is_connected(),
            "status": "connected" if instance.is_connected() else "pending",
            "sync_status": sync_status,
        }

    @router.post("/{connector_id}/disconnect")
    @_serialized_async
    async def disconnect_connector(connector_id: str):
        _ensure_connectors_registered()
        if not ConnectorRegistry.contains(connector_id):
            raise HTTPException(status_code=404, detail=f"Connector '{connector_id}' not found")
        instance = _get_or_create(connector_id)
        with _sync_lock:
            _sync_generations[connector_id] = _sync_generations.get(connector_id, 0) + 1
            cancel_event = _sync_cancel_events.get(connector_id)
            if cancel_event is not None:
                cancel_event.set()
        try:
            instance.disconnect()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        _instances.pop(connector_id, None)
        return {"connector_id": connector_id, "connected": False, "status": "disconnected"}

    @router.post("/{connector_id}/sync")
    @_serialized_async
    async def sync_connector(connector_id: str):
        _ensure_connectors_registered()
        if not ConnectorRegistry.contains(connector_id):
            raise HTTPException(status_code=404, detail=f"Connector '{connector_id}' not found")
        instance = _get_or_create(connector_id)
        if not instance.is_connected():
            raise HTTPException(status_code=400, detail="Connector is not connected")
        status = _start_sync(connector_id, instance)
        return {"connector_id": connector_id, "sync_status": status}

    @router.get("/{connector_id}/sync")
    async def sync_status(connector_id: str):
        _ensure_connectors_registered()
        if not ConnectorRegistry.contains(connector_id):
            raise HTTPException(status_code=404, detail=f"Connector '{connector_id}' not found")
        with _sync_lock:
            st = dict(_sync_state.get(connector_id) or {})
            thread = _sync_threads.get(connector_id)
            alive = bool(thread and thread.is_alive())
        if alive:
            st.setdefault("state", "syncing")
        return {
            "connector_id": connector_id,
            "state": st.get("state", "idle"),
            "error": st.get("error"),
            "baseline_items": st.get("baseline_items"),
        }

    return router


__all__ = ["ConnectRequest", "create_connectors_router"]
