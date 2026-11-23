"""Extended API routes — registers additional routers including user profile."""

from __future__ import annotations

from fastapi import FastAPI


def include_all_routes(app: FastAPI) -> None:
    """Include optional / extended routers on the FastAPI app.

    Profile routes let the UI read/write ~/.openjarvis/USER.md so Jarvis
    can inject your personal bio into every conversation.
    """
    try:
        from openjarvis.server.profile_routes import router as profile_router

        app.include_router(profile_router)
    except Exception:
        # Profile routes are optional; never block server startup.
        pass

    # Upstream also registers many other routers (memory, traces, agents, ...)
    # via this function. Keep a minimal safe implementation so a placeholder
    # file does not break the server, while still enabling the bio editor.
