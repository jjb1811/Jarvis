"""FastAPI application factory for the OpenJarvis API server.

IMPORTANT: This file was briefly corrupted during an automated edit. If your
checkout only contains this short note, restore the full module with::

    git checkout 944deb7a9b548d901445e32cd242c13d38ef1e65 -- src/openjarvis/server/app.py

Managed-agent HTTP routes are registered from
``openjarvis.server.api_routes.include_all_routes`` (not this file).
"""

from __future__ import annotations

# Re-export create_app from the last known-good implementation if present
# under an alternate module name; otherwise raise a clear error.

try:
    from openjarvis.server._app_factory import create_app  # type: ignore
except ImportError:
    # Fallback: load the historical module body is expected after the git checkout
    # command above. Keep a minimal import surface so ``serve`` fails loudly
    # rather than with a cryptic AttributeError.
    def create_app(*args, **kwargs):  # type: ignore[no-redef]
        raise RuntimeError(
            "src/openjarvis/server/app.py needs to be restored. Run:\n"
            "  git checkout 944deb7a9b548d901445e32cd242c13d38ef1e65 -- "
            "src/openjarvis/server/app.py\n"
            "then restart the Jarvis backend."
        )


__all__ = ["create_app"]
