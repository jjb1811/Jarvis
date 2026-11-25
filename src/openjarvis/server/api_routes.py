"""Extended API routes — profile + speech (STT/TTS) + managed agents."""

from __future__ import annotations

import asyncio
import logging
from typing import Optional

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Speech / TTS
# ---------------------------------------------------------------------------

speech_router = APIRouter(prefix="/v1/speech", tags=["speech"])

_MAX_TTS_CHARS = 5000


class SpeechSynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1)
    voice_id: Optional[str] = None
    speed: Optional[float] = None


@speech_router.post("/transcribe")
async def transcribe_speech(request: Request):
    """Transcribe uploaded audio to text."""
    backend = getattr(request.app.state, "speech_backend", None)
    if backend is None:
        raise HTTPException(status_code=501, detail="Speech backend not configured")

    form = await request.form()
    audio_file = form.get("file")
    if audio_file is None:
        raise HTTPException(status_code=400, detail="Missing 'file' field")

    audio_bytes = await audio_file.read()
    language = form.get("language")
    filename = getattr(audio_file, "filename", "audio.wav")
    ext = filename.rsplit(".", 1)[-1] if "." in filename else "wav"

    try:
        result = await asyncio.to_thread(
            backend.transcribe,
            audio_bytes,
            format=ext,
            language=language or None,
        )
    except Exception as exc:
        logger.exception("Speech transcription failed")
        raise HTTPException(
            status_code=500,
            detail=f"Speech transcription failed: {exc}",
        ) from exc

    return {
        "text": result.text,
        "language": result.language,
        "confidence": result.confidence,
        "duration_seconds": result.duration_seconds,
    }


@speech_router.get("/health")
async def speech_health(request: Request):
    """Check if a speech-to-text backend is available."""
    backend = getattr(request.app.state, "speech_backend", None)
    if backend is None:
        return {"available": False, "reason": "No speech backend configured"}
    try:
        available = backend.health()
        reason = None
    except Exception as exc:
        logger.exception("Speech health check failed")
        available = False
        reason = str(exc)

    if not available and reason is None:
        last_error = getattr(backend, "last_error", None)
        if callable(last_error):
            reason = last_error()

    return {
        "available": available,
        "backend": getattr(backend, "backend_id", ""),
        **({"reason": reason} if reason else {}),
    }


async def _resolve_tts_backend(request: Request):
    """Return a healthy TTS backend, resolved once and cached on app state."""
    app = request.app
    if getattr(app.state, "tts_resolved", False):
        return getattr(app.state, "tts_backend", None)

    task = getattr(app.state, "tts_resolution_task", None)
    if task is None:

        def discover():
            try:
                from openjarvis.speech._tts_discovery import (
                    get_tts_backend,
                    voice_preferences,
                )
            except ImportError:
                return None

            config = getattr(app.state, "config", None)
            if config is None:
                try:
                    from openjarvis.core.config import load_config

                    config = load_config()
                except Exception:
                    return get_tts_backend("")

            preferred, _, _ = voice_preferences(config)
            return get_tts_backend(preferred)

        task = asyncio.create_task(asyncio.to_thread(discover))
        app.state.tts_resolution_task = task

    try:
        backend = await asyncio.shield(task)
    finally:
        if task.done() and getattr(app.state, "tts_resolution_task", None) is task:
            app.state.tts_resolution_task = None

    if backend is not None:
        app.state.tts_backend = backend
        app.state.tts_resolved = True
    return backend


def _tts_voice_and_speed(request: Request, backend) -> tuple[str, float]:
    try:
        from openjarvis.speech._tts_discovery import default_voice_for, voice_preferences
    except ImportError:
        return "", 1.0

    config = getattr(request.app.state, "config", None)
    if config is None:
        return default_voice_for(getattr(backend, "backend_id", "")), 1.0

    preferred, voice_id, speed = voice_preferences(config)
    active = getattr(backend, "backend_id", "")
    if active and active != preferred:
        voice_id = default_voice_for(active)
    return voice_id, speed


@speech_router.post("/synthesize")
async def synthesize_speech(request: Request, body: SpeechSynthesizeRequest):
    """Synthesize text to speech and return audio as WAV."""
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Missing 'text'")
    if len(text) > _MAX_TTS_CHARS:
        raise HTTPException(
            status_code=413,
            detail=f"Text exceeds {_MAX_TTS_CHARS} characters",
        )

    backend = await _resolve_tts_backend(request)
    if backend is None:
        raise HTTPException(
            status_code=501, detail="No text-to-speech backend available"
        )

    voice_id, speed = _tts_voice_and_speed(request, backend)
    if body.voice_id:
        voice_id = body.voice_id
    if body.speed is not None:
        speed = body.speed

    try:
        result = await asyncio.to_thread(
            backend.synthesize,
            text,
            voice_id=voice_id,
            speed=speed,
            output_format="wav",
        )
    except Exception as exc:
        logger.exception("Speech synthesis failed")
        raise HTTPException(status_code=500, detail="Speech synthesis failed") from exc

    return Response(
        content=result.audio,
        media_type="audio/wav",
        headers={
            "X-Voice-Id": result.voice_id or voice_id,
            "X-Sample-Rate": str(getattr(result, "sample_rate", 24000)),
        },
    )


@speech_router.get("/tts/health")
async def tts_health(request: Request):
    """Report whether server-side voice output is available."""
    backend = await _resolve_tts_backend(request)
    if backend is None:
        return {"available": False, "reason": "No text-to-speech backend available"}

    voice_id, speed = _tts_voice_and_speed(request, backend)
    return {
        "available": True,
        "backend": getattr(backend, "backend_id", ""),
        "voice_id": voice_id,
        "speed": speed,
    }


def include_all_routes(app: FastAPI) -> None:
    """Include optional / extended routers on the FastAPI app."""
    try:
        from openjarvis.server.profile_routes import router as profile_router

        app.include_router(profile_router)
    except Exception:
        pass

    try:
        app.include_router(speech_router)
    except Exception:
        logger.debug("Speech routes not registered", exc_info=True)

    # Managed agents (Agents page) — requires app.state.agent_manager from serve.py
    mgr = getattr(app.state, "agent_manager", None)
    if mgr is not None:
        try:
            from openjarvis.server.agent_manager_routes import (
                create_agent_manager_router,
            )

            (
                agents_router,
                templates_router,
                global_router,
                tools_router,
                sendblue_router,
            ) = create_agent_manager_router(mgr)
            app.include_router(agents_router)
            app.include_router(templates_router)
            app.include_router(global_router)
            app.include_router(tools_router)
            app.include_router(sendblue_router)

            # Frontend calls /v1/agent-templates; backend templates live at /v1/templates.
            alias = APIRouter(prefix="/v1/agent-templates", tags=["templates"])

            @alias.get("")
            async def list_agent_templates_alias():
                # Prefer AgentManager helper when present; fall back to empty list.
                list_fn = getattr(mgr, "list_templates", None)
                if callable(list_fn):
                    templates = list_fn()
                else:
                    templates = []
                return {"templates": templates}

            app.include_router(alias)
            logger.info("Managed-agent API routes registered")
        except Exception:
            logger.exception("Failed to register managed-agent API routes")

    try:
        from openjarvis.server.approval_routes import router as approval_router

        app.include_router(approval_router)
    except Exception:
        logger.debug("Approval routes not registered", exc_info=True)
