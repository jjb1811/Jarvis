"""HTTP routes for reading/writing the persistent USER.md profile."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

router = APIRouter(prefix="/v1/user-profile", tags=["user-profile"])


class UserProfileBody(BaseModel):
    content: str = Field(default="", max_length=50_000)


def _user_md_path(request: Request) -> Path:
    cfg = getattr(request.app.state, "config", None)
    if cfg is not None:
        mf = getattr(cfg, "memory_files", None)
        if mf is not None:
            path = getattr(mf, "user_path", None) or ""
            if path:
                return Path(path).expanduser()
    try:
        from openjarvis.core.config import get_config_dir

        return get_config_dir() / "USER.md"
    except Exception:
        return Path.home() / ".openjarvis" / "USER.md"


@router.get("")
async def get_user_profile(request: Request) -> dict:
    path = _user_md_path(request)
    if not path.exists():
        return {"content": "", "path": str(path), "exists": False}
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Failed to read profile: {exc}") from exc
    return {"content": text, "path": str(path), "exists": True}


@router.put("")
async def put_user_profile(request: Request, body: UserProfileBody) -> dict:
    path = _user_md_path(request)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body.content, encoding="utf-8")
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Failed to write profile: {exc}") from exc
    return {"content": body.content, "path": str(path), "exists": True, "saved": True}
