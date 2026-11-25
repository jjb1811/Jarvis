"""Piper TTS backend — local, free, offline neural speech.

Default voice is the community **Jarvis** model (British RP) from
https://huggingface.co/jgkawell/jarvis — a free offline stand-in for a classic
Jarvis assistant tone (not the copyrighted Iron Man recording).

Install::

    uv pip install piper-tts

On first use the high-quality model (~110 MB) is downloaded into
``~/.openjarvis/voices/piper/``.
"""

from __future__ import annotations

import io
import logging
import os
import threading
import urllib.request
import wave
from pathlib import Path
from typing import List, Optional

from openjarvis.core.registry import TTSRegistry
from openjarvis.speech.tts import TTSBackend, TTSResult

logger = logging.getLogger(__name__)

# Community Jarvis voice (Jack Kawell) — not on rhasspy/piper-voices main anymore.
_JARVIS_VOICE_ID = "en_GB-jarvis-high"
_HF_BASE = (
    "https://huggingface.co/jgkawell/jarvis/resolve/main/"
    "en/en_GB/jarvis/high"
)
# Remote filenames on HF differ slightly from our local names.
_MODEL_URL = f"{_HF_BASE}/jarvis-high.onnx"
_CONFIG_URL = f"{_HF_BASE}/jarvis-high.onnx.json"

_DEFAULT_VOICE_DIR = Path.home() / ".openjarvis" / "voices" / "piper"


def _voice_dir() -> Path:
    env = os.environ.get("OPENJARVIS_PIPER_VOICE_DIR", "").strip()
    return Path(env) if env else _DEFAULT_VOICE_DIR


def _download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".partial")
    logger.info("Downloading Piper voice asset: %s -> %s", url, dest)
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "OpenJarvis-PiperSetup/1.0"},
        )
        with urllib.request.urlopen(req, timeout=300) as resp:  # noqa: S310
            with open(tmp, "wb") as out:
                while True:
                    chunk = resp.read(1024 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)
        tmp.replace(dest)
    except Exception:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass
        raise


def ensure_jarvis_model(voice_dir: Optional[Path] = None) -> Path:
    """Ensure the Jarvis high ONNX model exists; download if needed.

    Returns the path to the ``.onnx`` model file.
    """
    root = voice_dir or _voice_dir()
    model = root / f"{_JARVIS_VOICE_ID}.onnx"
    config = root / f"{_JARVIS_VOICE_ID}.onnx.json"
    if not model.is_file() or model.stat().st_size < 1_000_000:
        _download(_MODEL_URL, model)
    if not config.is_file() or config.stat().st_size < 100:
        _download(_CONFIG_URL, config)
    return model


@TTSRegistry.register("piper")
class PiperTTSBackend(TTSBackend):
    """Piper neural TTS with the free community Jarvis voice by default."""

    backend_id = "piper"

    def __init__(
        self,
        *,
        model_path: str = "",
        voice_dir: str = "",
        auto_download: bool = True,
    ) -> None:
        self._model_path = model_path
        self._voice_dir = Path(voice_dir) if voice_dir else _voice_dir()
        self._auto_download = auto_download
        self._voice = None
        self._lock = threading.RLock()
        self._last_error: Optional[str] = None

    def last_error(self) -> Optional[str]:
        return self._last_error

    def _resolve_model_path(self) -> Path:
        if self._model_path:
            p = Path(self._model_path)
            if not p.is_file():
                raise RuntimeError(f"Piper model not found: {p}")
            return p
        if self._auto_download:
            return ensure_jarvis_model(self._voice_dir)
        candidate = self._voice_dir / f"{_JARVIS_VOICE_ID}.onnx"
        if candidate.is_file():
            return candidate
        raise RuntimeError(
            f"Piper Jarvis model missing at {candidate}. "
            "Run: uv run python -c \"from openjarvis.speech.piper_tts import ensure_jarvis_model; print(ensure_jarvis_model())\""
        )

    def _ensure_voice(self):
        with self._lock:
            if self._voice is not None:
                return self._voice
            try:
                from piper import PiperVoice  # type: ignore
            except ImportError as exc:
                self._last_error = "piper-tts not installed"
                raise RuntimeError(
                    "piper-tts package not installed. Install with: uv pip install piper-tts"
                ) from exc

            model = self._resolve_model_path()
            try:
                self._voice = PiperVoice.load(str(model))
            except Exception as exc:
                self._last_error = str(exc)
                raise RuntimeError(f"Failed to load Piper model {model}: {exc}") from exc
            self._last_error = None
            logger.info("Piper TTS loaded: %s", model)
            return self._voice

    def synthesize(
        self,
        text: str,
        *,
        voice_id: str = _JARVIS_VOICE_ID,
        speed: float = 1.0,
        output_format: str = "wav",
    ) -> TTSResult:
        voice = self._ensure_voice()

        length_scale = 1.0 / max(0.5, min(2.0, float(speed) or 1.0))

        buf = io.BytesIO()
        with self._lock:
            with wave.open(buf, "wb") as wav_file:
                synthesize_wav = getattr(voice, "synthesize_wav", None)
                if callable(synthesize_wav):
                    try:
                        from piper import SynthesisConfig  # type: ignore

                        cfg = SynthesisConfig(length_scale=length_scale)
                        synthesize_wav(text, wav_file, syn_config=cfg)
                    except TypeError:
                        synthesize_wav(text, wav_file)
                    except ImportError:
                        synthesize_wav(text, wav_file)
                else:
                    try:
                        voice.synthesize(text, wav_file, length_scale=length_scale)
                    except TypeError:
                        voice.synthesize(text, wav_file)

        audio = buf.getvalue()
        sample_rate = getattr(getattr(voice, "config", None), "sample_rate", 22050) or 22050

        return TTSResult(
            audio=audio,
            format="wav",
            voice_id=voice_id or _JARVIS_VOICE_ID,
            sample_rate=int(sample_rate),
            metadata={"backend": "piper", "model": _JARVIS_VOICE_ID},
        )

    def available_voices(self) -> List[str]:
        return [_JARVIS_VOICE_ID, "jarvis", "en_GB-jarvis"]

    def health(self) -> bool:
        try:
            self._ensure_voice()
            return True
        except Exception as exc:
            self._last_error = str(exc)
            logger.debug("Piper TTS health failed: %s", exc)
            return False


__all__ = ["PiperTTSBackend", "ensure_jarvis_model"]
