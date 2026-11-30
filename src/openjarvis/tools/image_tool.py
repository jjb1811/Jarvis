"""Image generation tool — free Pollinations by default, optional OpenAI DALL-E."""

from __future__ import annotations

import os
import re
import time
from pathlib import Path
from typing import Any
from urllib.parse import quote

from openjarvis.core.registry import ToolRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools._stubs import BaseTool, ToolSpec

_VALID_SIZES = {"256x256", "512x512", "1024x1024"}
_DEFAULT_OUT_DIR = Path.home() / ".openjarvis" / "generated_images"


def _slug(text: str, max_len: int = 40) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "-", text.strip().lower()).strip("-")
    return (s[:max_len] or "image").rstrip("-")


def _save_bytes(data: bytes, output_path: str | None, prompt: str) -> Path:
    if output_path:
        path = Path(output_path).expanduser()
    else:
        _DEFAULT_OUT_DIR.mkdir(parents=True, exist_ok=True)
        path = _DEFAULT_OUT_DIR / f"{_slug(prompt)}_{int(time.time())}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def _generate_pollinations(prompt: str, size: str) -> tuple[str, bytes | None]:
    """Free text-to-image via Pollinations AI (no API key)."""
    width, height = size.split("x")
    # nologo + private so prompts aren't listed publicly
    url = (
        f"https://image.pollinations.ai/prompt/{quote(prompt)}"
        f"?width={width}&height={height}&nologo=true&private=true&enhance=true"
    )
    try:
        import httpx

        resp = httpx.get(url, follow_redirects=True, timeout=120.0)
        resp.raise_for_status()
        return url, resp.content
    except Exception:
        # Still return the URL — browsers can load it even if we couldn't cache bytes
        return url, None


def _generate_openai(prompt: str, size: str) -> tuple[str, bytes | None]:
    import openai

    client = openai.OpenAI()
    response = client.images.generate(
        model="dall-e-3",
        prompt=prompt,
        size=size,
        n=1,
    )
    url = response.data[0].url
    try:
        import httpx

        resp = httpx.get(url, follow_redirects=True, timeout=60.0)
        resp.raise_for_status()
        return url, resp.content
    except Exception:
        return url, None


@ToolRegistry.register("image_generate")
class ImageGenerateTool(BaseTool):
    """Generate an image from a text description.

    Default provider is **pollinations** (free, no API key).
    Set provider='openai' and OPENAI_API_KEY for DALL-E 3.
    """

    tool_id = "image_generate"
    is_local = False

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="image_generate",
            description=(
                "Generate an image from a text description. "
                "Use this whenever the user asks to draw, create, generate, "
                "or illustrate a picture/image. Returns a markdown image "
                "the chat UI can display. Default provider is free "
                "(pollinations); optional openai/DALL-E if configured."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "prompt": {
                        "type": "string",
                        "description": (
                            "Detailed text description of the image to generate."
                        ),
                    },
                    "size": {
                        "type": "string",
                        "description": (
                            "Image size: '256x256', '512x512', or '1024x1024'. "
                            "Default '1024x1024'."
                        ),
                    },
                    "output_path": {
                        "type": "string",
                        "description": (
                            "Optional file path to save the image. "
                            "Defaults to ~/.openjarvis/generated_images/."
                        ),
                    },
                    "provider": {
                        "type": "string",
                        "description": (
                            "'pollinations' (free, default) or 'openai' (needs OPENAI_API_KEY)."
                        ),
                    },
                },
                "required": ["prompt"],
            },
            category="media",
            required_capabilities=["network:fetch"],
        )

    def execute(self, **params: Any) -> ToolResult:
        prompt = (params.get("prompt") or "").strip()
        if not prompt:
            return ToolResult(
                tool_name="image_generate",
                content="No prompt provided.",
                success=False,
            )

        size = params.get("size") or "1024x1024"
        if size not in _VALID_SIZES:
            return ToolResult(
                tool_name="image_generate",
                content=(
                    f"Invalid size '{size}'. "
                    f"Must be one of: {', '.join(sorted(_VALID_SIZES))}."
                ),
                success=False,
            )

        provider = (params.get("provider") or os.environ.get("JARVIS_IMAGE_PROVIDER") or "pollinations").lower()
        output_path = params.get("output_path")

        try:
            if provider == "openai":
                if not os.environ.get("OPENAI_API_KEY"):
                    return ToolResult(
                        tool_name="image_generate",
                        content=(
                            "OpenAI provider selected but OPENAI_API_KEY is not set. "
                            "Use provider='pollinations' for free generation, or set the key."
                        ),
                        success=False,
                    )
                try:
                    import openai  # noqa: F401
                except ImportError:
                    return ToolResult(
                        tool_name="image_generate",
                        content="openai package not installed. Install with: uv pip install openai",
                        success=False,
                    )
                url, data = _generate_openai(prompt, size)
            elif provider in ("pollinations", "free", "default"):
                url, data = _generate_pollinations(prompt, size)
            else:
                return ToolResult(
                    tool_name="image_generate",
                    content=(
                        f"Unsupported provider '{provider}'. "
                        "Use 'pollinations' (free) or 'openai'."
                    ),
                    success=False,
                )
        except Exception as exc:
            return ToolResult(
                tool_name="image_generate",
                content=f"Image generation error: {exc}",
                success=False,
            )

        saved: str | None = None
        if data:
            try:
                path = _save_bytes(data, output_path, prompt)
                saved = str(path)
            except Exception:
                saved = None

        # Markdown so the chat UI renders the image inline
        lines = [
            f"![Generated image]({url})",
            "",
            f"**Prompt:** {prompt}",
            f"**Provider:** {provider} · **Size:** {size}",
        ]
        if saved:
            lines.append(f"**Saved:** `{saved}`")

        return ToolResult(
            tool_name="image_generate",
            content="\n".join(lines),
            success=True,
            metadata={
                "url": url,
                "size": size,
                "provider": provider,
                "saved_path": saved,
            },
        )


__all__ = ["ImageGenerateTool"]
