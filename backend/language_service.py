import mimetypes
import os
from pathlib import PurePosixPath


LANGUAGE_PROFILES = {
    ".py": ("Python", "python"),
    ".pyw": ("Python", "python"),
    ".js": ("JavaScript", "javascript"),
    ".jsx": ("JavaScript", "javascript"),
    ".mjs": ("JavaScript", "javascript"),
    ".cjs": ("JavaScript", "javascript"),
    ".ts": ("TypeScript", "typescript"),
    ".tsx": ("TypeScript", "typescript"),
    ".java": ("Java", "java"),
    ".c": ("C", "c"),
    ".h": ("C", "c"),
    ".cpp": ("C++", "cpp"),
    ".cc": ("C++", "cpp"),
    ".cxx": ("C++", "cpp"),
    ".hpp": ("C++", "cpp"),
    ".cs": ("C#", "csharp"),
    ".go": ("Go", "go"),
    ".rb": ("Ruby", "ruby"),
    ".php": ("PHP", "php"),
    ".rs": ("Rust", "rust"),
    ".sql": ("SQL", "sql"),
    ".html": ("HTML", "html"),
    ".htm": ("HTML", "html"),
    ".css": ("CSS", "css"),
    ".vue": ("Vue", "vue"),
    ".svelte": ("Svelte", "svelte"),
    ".sh": ("Shell", "shell"),
    ".bash": ("Shell", "shell"),
    ".ps1": ("PowerShell", "powershell"),
    ".json": ("JSON", "json"),
    ".yaml": ("YAML", "yaml"),
    ".yml": ("YAML", "yaml"),
    ".xml": ("XML", "xml"),
    ".md": ("Markdown", "markdown"),
}


def detect_language(filename: str, content: bytes = b""):
    extension = PurePosixPath(filename).suffix.lower()
    profile = LANGUAGE_PROFILES.get(extension)
    if profile:
        language, language_id = profile
        return {"language": language, "language_id": language_id, "extension": extension, "confidence": 1.0}

    text = content.decode("utf-8", errors="ignore")[:4096]
    if text.startswith("#!") and "python" in text.lower():
        return {"language": "Python", "language_id": "python", "extension": extension, "confidence": 0.9}
    if text.startswith("#!") and ("bash" in text.lower() or "sh" in text.lower()):
        return {"language": "Shell", "language_id": "shell", "extension": extension, "confidence": 0.9}
    if "<?php" in text:
        return {"language": "PHP", "language_id": "php", "extension": ".php", "confidence": 0.95}
    if "package " in text and ";" in text:
        return {"language": "Java", "language_id": "java", "extension": ".java", "confidence": 0.7}

    mime_type, _ = mimetypes.guess_type(filename)
    return {
        "language": "Unknown",
        "language_id": "generic",
        "extension": extension,
        "confidence": 0.0,
        "mime_type": mime_type or "application/octet-stream",
    }


def get_mime_type(filename: str):
    mime_type, _ = mimetypes.guess_type(filename)
    if mime_type:
        return mime_type
    return "text/plain"
