# backend/llm_client.py
"""Shared Google Gemini LLM client with model fallback."""
import os
from typing import Optional
from dotenv import load_dotenv

load_dotenv()

_GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
_client = None

try:
    from google import genai
    if _GEMINI_API_KEY:
        _client = genai.Client(api_key=_GEMINI_API_KEY)
except Exception:
    _client = None


def is_llm_configured() -> bool:
    return bool(_GEMINI_API_KEY)


def generate_text(prompt: str, strip_fences: bool = False) -> Optional[str]:
    """Generate text via Gemini with graceful fallback; returns None when unavailable."""
    if _client is None:
        return None
    for model_name in ("gemini-2.5-flash", "gemini-2.0-flash"):
        try:
            resp = _client.models.generate_content(model=model_name, contents=prompt)
            text = (resp.text or "").strip()
            if not text:
                continue
            if strip_fences and text.startswith("```"):
                text = text.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
            return text
        except Exception:
            continue
    return None
