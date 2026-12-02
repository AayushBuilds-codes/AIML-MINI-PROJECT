# backend/engine_utils.py
"""Consolidated LLM client, language detection, rate-limiter, TF-IDF clustering, and ML scoring."""
from __future__ import annotations

from collections import Counter
import math
import mimetypes
import os
from pathlib import PurePosixPath
import re
import time
from typing import Any, Dict, List, Optional, Set

from dotenv import load_dotenv
from sqlalchemy.orm import Session

load_dotenv()

# --- 1. Gemini LLM Client ---
_GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
_llm_client = None

try:
    from google import genai
    if _GEMINI_API_KEY:
        _llm_client = genai.Client(api_key=_GEMINI_API_KEY)
except Exception:
    _llm_client = None


def is_llm_configured() -> bool:
    return bool(_GEMINI_API_KEY)


def generate_text(prompt: str, strip_fences: bool = False) -> Optional[str]:
    if _llm_client is None:
        return None
    for model_name in ("gemini-2.5-flash", "gemini-2.0-flash"):
        try:
            resp = _llm_client.models.generate_content(model=model_name, contents=prompt)
            text = (resp.text or "").strip()
            if not text:
                continue
            if strip_fences and text.startswith("```"):
                text = text.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
            return text
        except Exception:
            continue
    return None


# --- 2. Language Detection ---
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


def get_mime_type(filename: str) -> str:
    mime_type, _ = mimetypes.guess_type(filename)
    return mime_type or "text/plain"


# --- 3. Ephemeral Auth Rate Limiter (Cache Memory Disabled) ---
class HybridCacheMemory:
    def __init__(self, default_ttl: int = 900):
        self.default_ttl = default_ttl
        self._ephemeral: Dict[str, tuple[float, Any]] = {}

    def get(self, key: str, namespace: str = "default") -> Optional[Any]:
        if namespace != "auth_rl":
            return None
        item = self._ephemeral.get(f"{namespace}:{key}")
        if not item:
            return None
        exp, val = item
        if exp and exp < time.time():
            self._ephemeral.pop(f"{namespace}:{key}", None)
            return None
        return val

    def set(self, key: str, value: Any, namespace: str = "default", ttl: Optional[int] = None) -> None:
        if namespace != "auth_rl":
            return
        exp = time.time() + (ttl if ttl is not None else self.default_ttl)
        self._ephemeral[f"{namespace}:{key}"] = (exp, value)

    def invalidate_prefix(self, prefix: str) -> int:
        return 0

    def clear(self, namespace: Optional[str] = None, user_id: Optional[int] = None) -> int:
        if namespace is None:
            count = len(self._ephemeral)
            self._ephemeral.clear()
            return count
        keys = [k for k in self._ephemeral if k.startswith(f"{namespace}:")]
        for k in keys:
            self._ephemeral.pop(k, None)
        return len(keys)

    def stats(self, user_id: Optional[int] = None) -> Dict[str, Any]:
        return {
            "tier_mode": "DISABLED_PER_ACCOUNT_FIRESTORE",
            "l1_entries": 0,
            "max_entries": 0,
            "memory_bytes": 0,
            "hits": 0,
            "misses": 0,
            "hit_rate_pct": 0.0,
            "l2_connected": False,
            "namespaces": {},
            "keys": [],
        }


cache_memory = HybridCacheMemory()


# --- 4. Pure-Python TF-IDF Clustering & ML Priority Scoring ---
_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "into", "your", "you", "can", "use", "using", "not", "but", "all", "any",
    "how", "what", "when", "where", "which", "who", "why", "will", "have", "has",
}

CWE_EXPLOITABILITY_BOOST = {
    "CWE-89": 3.5, "CWE-78": 4.0, "CWE-94": 3.5, "CWE-798": 3.0,
    "CWE-22": 2.5, "CWE-79": 2.5, "CWE-502": 3.0, "CWE-327": 1.5, "CWE-295": 1.5,
}
SEVERITY_WEIGHTS = {"LOW": 2.0, "MEDIUM": 5.0, "HIGH": 10.0, "CRITICAL": 15.0}
CONFIDENCE_MULT = {"LOW": 0.85, "MEDIUM": 1.0, "HIGH": 1.15}


def _tokenize(text: str) -> List[str]:
    return [t for t in re.findall(r"[a-z0-9_]+", text.lower()) if len(t) > 1 and t not in _STOPWORDS]


def tfidf_vectors(docs: List[str]) -> List[Dict[str, float]]:
    tokenized = [_tokenize(d) for d in docs]
    n_docs = len(tokenized)
    df: Counter[str] = Counter()
    for tokens in tokenized:
        df.update(set(tokens))

    vectors: List[Dict[str, float]] = []
    for tokens in tokenized:
        if not tokens:
            vectors.append({})
            continue
        tf = Counter(tokens)
        total = float(len(tokens))
        vec: Dict[str, float] = {}
        norm_sq = 0.0
        for term, count in tf.items():
            idf = math.log((1.0 + n_docs) / (1.0 + df[term])) + 1.0
            val = (count / total) * idf
            vec[term] = val
            norm_sq += val * val
        norm = math.sqrt(norm_sq) or 1.0
        for term in vec:
            vec[term] /= norm
        vectors.append(vec)
    return vectors


def cosine_sim(v1: Dict[str, float], v2: Dict[str, float]) -> float:
    if not v1 or not v2:
        return 0.0
    if len(v1) > len(v2):
        v1, v2 = v2, v1
    return sum(val * v2.get(k, 0.0) for k, val in v1.items())


def cluster_texts(docs: List[str], sim_threshold: float = 0.45) -> List[int]:
    vecs = tfidf_vectors(docs)
    labels = [-1] * len(docs)
    centroids: List[Dict[str, float]] = []
    for i, vec in enumerate(vecs):
        best_cid = -1
        best_sim = sim_threshold
        for cid, rep in enumerate(centroids):
            sim = cosine_sim(vec, rep)
            if sim >= best_sim:
                best_sim = sim
                best_cid = cid
        if best_cid == -1:
            best_cid = len(centroids)
            centroids.append(vec)
        labels[i] = best_cid
    return labels


def run_intelligence_pipeline(db: Session, scan_id: int | None = None, commit: bool = True):
    import models

    query = db.query(models.Alert).outerjoin(models.RiskAssessment).filter(models.RiskAssessment.alert_id.is_(None))
    if scan_id is not None:
        query = query.filter(models.Alert.scan_id == scan_id)

    alerts: List[models.Alert] = query.all()
    if not alerts:
        return

    corpus = [f"{a.rule_id} {a.cwe} {a.description or ''} {a.code_snippet or ''}" for a in alerts]
    cluster_labels = list(range(len(corpus))) if len(corpus) < 2 else cluster_texts(corpus, sim_threshold=0.45)

    cluster_members: dict[int, list[int]] = {}
    for idx, label in enumerate(cluster_labels):
        cluster_members.setdefault(label, []).append(alerts[idx].alert_id)

    for idx, alert in enumerate(alerts):
        sev = (alert.raw_severity or "MEDIUM").upper()
        conf = (alert.confidence or "MEDIUM").upper()
        cwe_boost = CWE_EXPLOITABILITY_BOOST.get((alert.cwe or "").upper(), 1.0)
        priority_score = round(SEVERITY_WEIGHTS.get(sev, 4.0) * CONFIDENCE_MULT.get(conf, 1.0) + cwe_boost, 2)

        siblings = cluster_members.get(cluster_labels[idx], [alert.alert_id])
        cluster_rep_id = siblings[0]
        is_duplicate = len(siblings) > 1 and alert.alert_id != cluster_rep_id

        rationale = (
            f"ML Priority {priority_score}/21.5 — {sev} severity ({conf} confidence) "
            f"with {alert.cwe} weight (+{cwe_boost}). "
            + (f"Grouped with Alert #{cluster_rep_id} ({len(siblings)} similar patterns)." if len(siblings) > 1 else "Unique vector.")
        )

        db.add(models.RiskAssessment(
            alert_id=alert.alert_id,
            predicted_cwe=alert.cwe,
            predicted_severity=sev,
            priority_score=priority_score,
            explanation=rationale,
            model_version="v2.1-tfidf-risk",
        ))
        db.add(models.AlertCluster(
            representative_alert_id=cluster_rep_id,
            similarity_score=0.92 if is_duplicate else 1.0,
            status="Clustered_Sibling" if is_duplicate else "Primary_Vector",
        ))
    if commit:
        db.commit()


def calculate_security_score(alerts: List[Any], approved_alert_ids: Set[int]) -> float:
    if not alerts:
        return 100.0
    penalty_map = {"CRITICAL": 22.0, "HIGH": 14.0, "MEDIUM": 7.0, "LOW": 3.0}
    total_penalty = sum(
        penalty_map.get((a.raw_severity or "MEDIUM").upper(), 5.0)
        for a in alerts if a.alert_id not in approved_alert_ids
    )
    return round(max(5.0, min(100.0, 100.0 - total_penalty)), 1)
