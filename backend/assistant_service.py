# backend/assistant_service.py
"""
Dynamic RAG + LLM Assistant Service for Aura Security Website.
- Seeds comprehensive website & security documentation into `knowledge_entries`.
- Dynamically trains on user-added Q&A pairs, policies, and feedback corrections.
- Retrieves relevant knowledge via scikit-learn TF-IDF cosine similarity + keyword boost.
- Injects live user workspace telemetry (active scan, findings, posture score, cache & cloud stats).
- Generates helpful guidance with Google Gemini (`google-genai`) and grounded RAG fallback.
"""
import json
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

try:
    import models
    from cache_service import cache_memory
    from cloud_storage_service import get_account_cloud_stats
    from llm_client import generate_text
    from text_ml import cosine_sim, tfidf_vectors
except ModuleNotFoundError:
    from backend import models
    from backend.cache_service import cache_memory
    from backend.cloud_storage_service import get_account_cloud_stats
    from backend.llm_client import generate_text
    from backend.text_ml import cosine_sim, tfidf_vectors


DEFAULT_WEBSITE_KNOWLEDGE: List[Dict[str, str]] = [
    {
        "title": "Getting Started with DevSecOps Security Workspace",
        "category": "Getting Started",
        "keywords": "start upload scan editor sample tutorial guide how to use website overview",
        "content": (
            "To scan code in DevSecOps: (1) Sign in with Firebase (Google or Email/Password) on /login, or click 'Try Live Sandbox' for instant access. "
            "(2) Open 'Code scanner' from the sidebar to upload a source file, paste code into the Live Editor, or click 'Load Sample' (or 'Load sample repositories' in Overview). "
            "(3) Triage grouped findings in Overview, Alert queue, or Patch review, generate & validate AI patches, and approve or export hardened code."
        ),
    },
    {
        "title": "Firebase Authentication & Google Sign-In",
        "category": "Authentication",
        "keywords": "firebase google login oauth sign in create account password reset settings",
        "content": (
            "DevSecOps uses Firebase Authentication (Email/Password, Google Sign-In popup, and Firebase password reset emails) backed by verified FastAPI sessions, plus a Sample Workspace mode. "
            "Each signed-in account has isolated scans, cache namespace, and Cloud Vault storage."
        ),
    },
    {
        "title": "Hybrid SAST Scanners & ML Risk Scoring",
        "category": "Security Engine",
        "keywords": "sast bandit semgrep ml risk score priority cwe clustering",
        "content": (
            "Aura runs a Hybrid SAST pipeline combining Bandit (for Python), Semgrep (if installed), and AuraSAST multi-language pattern rules covering CWE-89 (SQL Injection), CWE-798 (Hardcoded Secrets), CWE-78 (Command Injection), CWE-94 (Code Injection/eval), CWE-79 (XSS), CWE-22 (Path Traversal), CWE-327 (Weak Crypto), CWE-502 (Insecure Deserialization), and CWE-295 (Disabled TLS). "
            "An ML Risk & Clustering pipeline uses TF-IDF + Agglomerative Clustering to group duplicate findings and compute a Security Posture Score (0-100)."
        ),
    },
    {
        "title": "AI Auto-Patching & Sandbox Validation",
        "category": "Remediation",
        "keywords": "ai patch fix all edit inline regenerate ast validation",
        "content": (
            "Each finding can be remediated individually ('Generate AI Remediation'), customized inline ('Edit'), regenerated ('Regenerate'), or fixed in batch ('Fix All'). "
            "Patches are generated using Google Gemini AI with deterministic CWE-aware security fallbacks, then verified by the Sandbox Validator (Python AST parsing / syntax validation) before you click 'Apply Fix'."
        ),
    },
    {
        "title": "Hybrid Cache Memory (L0 / L1 / L2)",
        "category": "Performance & Cache",
        "keywords": "cache memory hit rate redis l1 l0 purge clear speed",
        "content": (
            "Aura uses a multi-tier Cache Memory system: L0 Client Browser Cache (in-memory + sessionStorage), L1 Backend LRU+TTL Memory Cache (memoizing SHA-256 scan results, AI patches, and user queues), and optional L2 Upstash Redis when REDIS_URL is configured. "
            "Inspect live hit rates, memory usage, and active keys under the 'Cache & Cloud' tab, or click 'Purge' to clear cached entries."
        ),
    },
    {
        "title": "Per-Account Cloud Vault & Cold Offloading",
        "category": "Cloud Storage",
        "keywords": "cloud vault offload compress zlib storage unnecessary cold data",
        "content": (
            "Heavy or cold artifacts—such as raw uploaded files, hardened source files, and SARIF audit archives—are automatically zlib-compressed and stored per user account in the Cloud Vault (backed by Supabase PostgreSQL/Storage in production or compressed local vault in development). "
            "Clicking 'Offload' archives cold blobs to the Cloud Vault and deletes temporary local files while transparently hydrating them whenever you view diffs or download later."
        ),
    },
    {
        "title": "Keyboard Shortcuts & Command Palette",
        "category": "Navigation",
        "keywords": "shortcut ctrl k command palette navigate export sarif",
        "content": (
            "Press Ctrl+K (or Cmd+K) anywhere in the platform to open the Command Palette. You can jump between Workbench, Scan Registry, Cache & Cloud, Audit & Telemetry, and Settings, load security samples, run Fix All, offload scans, or purge cache."
        ),
    },
    {
        "title": "Dynamic Assistant Training & Feedback",
        "category": "AI Guide",
        "keywords": "train assistant llm teach knowledge base feedback custom",
        "content": (
            "You can dynamically train this AI Assistant anytime using the 'Train AI' tab inside the AI Guide panel. Add custom security guidelines, internal compliance rules, or website Q&As—they are immediately indexed into the database and TF-IDF retriever for instant use in subsequent questions."
        ),
    },
]


def ensure_default_knowledge(db: Session):
    if db.query(models.KnowledgeEntry).count() > 0:
        return
    for item in DEFAULT_WEBSITE_KNOWLEDGE:
        db.add(
            models.KnowledgeEntry(
                user_id=None,
                title=item["title"],
                category=item["category"],
                content=item["content"],
                keywords=item["keywords"],
                source="seeded",
            )
        )
    db.commit()


def list_knowledge(db: Session, user_id: Optional[int] = None) -> List[models.KnowledgeEntry]:
    ensure_default_knowledge(db)
    q = db.query(models.KnowledgeEntry)
    if user_id is not None:
        q = q.filter(
            (models.KnowledgeEntry.user_id.is_(None)) | (models.KnowledgeEntry.user_id == user_id)
        )
    else:
        q = q.filter(models.KnowledgeEntry.user_id.is_(None))
    return q.order_by(models.KnowledgeEntry.entry_id.desc()).all()


def train_knowledge(
    db: Session,
    title: str,
    content: str,
    category: str = "Custom Knowledge",
    keywords: str = "",
    user_id: Optional[int] = None,
    source: str = "trained",
) -> models.KnowledgeEntry:
    entry = models.KnowledgeEntry(
        user_id=user_id,
        title=title.strip(),
        category=(category or "Custom Knowledge").strip(),
        content=content.strip(),
        keywords=(keywords or "").strip(),
        source=source,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    cache_memory.invalidate_prefix("assistant:")
    return entry


def retrieve_relevant_knowledge(
    db: Session, query: str, user_id: Optional[int] = None, top_k: int = 4
) -> List[Dict[str, Any]]:
    entries = list_knowledge(db, user_id=user_id)
    if not entries:
        return []

    corpus = [f"{e.title} {e.category} {e.keywords or ''} {e.content}" for e in entries]
    try:
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.metrics.pairwise import cosine_similarity
        matrix = TfidfVectorizer(stop_words="english").fit_transform(corpus + [query])
        sims = [float(x) for x in cosine_similarity(matrix[-1], matrix[:-1]).flatten()]
    except Exception:
        vecs = tfidf_vectors(corpus + [query])
        q_vec = vecs[-1]
        sims = [cosine_sim(q_vec, doc_vec) for doc_vec in vecs[:-1]]

    query_tokens = {t.lower() for t in query.split() if len(t) > 2}
    scored = []
    for idx, entry in enumerate(entries):
        base_score = float(sims[idx])
        haystack = f"{entry.title} {entry.keywords or ''} {entry.category}".lower()
        kw_hits = sum(1 for t in query_tokens if t in haystack)
        # Slight boost for user-trained entries and keyword matches
        trained_boost = 0.08 if entry.source in ("trained", "feedback") else 0.0
        total_score = base_score + (kw_hits * 0.06) + trained_boost
        scored.append((total_score, entry))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    results = []
    for score, entry in scored[:top_k]:
        if score > 0.02 or len(results) < 2:
            entry.hit_count = (entry.hit_count or 0) + 1
            results.append({
                "entry_id": entry.entry_id,
                "title": entry.title,
                "category": entry.category,
                "source": entry.source,
                "content": entry.content,
                "score": round(score, 3),
            })
    db.commit()
    return results


def _build_live_workspace_context(
    db: Session, user: Optional[models.User], current_page: str
) -> str:
    if not user:
        return (
            f"User status: Public visitor on page '{current_page}' (not signed in yet). "
            "They can sign in via Google, Email/Password, or try the Sandbox Workspace."
        )

    active_scan = (
        db.query(models.ScanSession)
        .filter(models.ScanSession.user_id == user.user_id)
        .order_by(models.ScanSession.updated_at.desc(), models.ScanSession.scan_id.desc())
        .first()
    )
    cloud = get_account_cloud_stats(db, user.user_id)
    cache = cache_memory.stats(user_id=user.user_id)

    lines = [
        f"Signed-in user: {user.name} ({user.email}, provider={user.auth_provider}, role={user.role}).",
        f"Current page: {current_page}.",
        f"Cache Memory: {cache['hit_rate_pct']}% hit rate, {cache['l1_entries']} active keys, mode={cache['tier_mode']}.",
        f"Cloud Vault: {cloud['artifact_count']} artifacts, {cloud['total_compressed_bytes']} bytes compressed ({cloud['compression_savings_pct']}% saved).",
    ]
    if active_scan:
        alerts = (
            db.query(models.Alert)
            .filter(models.Alert.scan_id == active_scan.scan_id)
            .order_by(models.Alert.line.asc())
            .limit(8)
            .all()
        )
        alert_summary = "; ".join(
            f"Line {a.line}: {a.rule_id} ({a.cwe}, {a.raw_severity})" for a in alerts
        ) or "None"
        lines.append(
            f"Active scan: {active_scan.filename} ({active_scan.language}, {active_scan.line_count} LOC), "
            f"Posture Score: {active_scan.security_score}/100, Fixed: {active_scan.fixed_count}/{active_scan.alerts_count}. "
            f"Findings: {alert_summary}."
        )
    else:
        lines.append("Active scan: None yet. User can upload a file, use Live Editor, or load a sample.")
    return "\n".join(lines)


def _grounded_fallback_reply(
    query: str,
    retrieved: List[Dict[str, Any]],
    live_context: str,
    user: Optional[models.User],
) -> str:
    q = query.lower()
    if any(
        w in q
        for w in (
            "active scan",
            "my scan",
            "my file",
            "right now",
            "current scan",
            "score",
            "vulnerability",
            "vulnerabilities",
            "finding",
            "findings",
            "line",
            "cloud",
            "cache",
            "overview",
        )
    ) and user:
        top_doc = retrieved[0]["content"] if retrieved else ""
        return f"Here is your live workspace status:\n\n{live_context}\n\n" + (
            f"**Relevant Guidance ({retrieved[0]['title']}):** {top_doc}" if top_doc else ""
        )
    if retrieved:
        primary = retrieved[0]
        extra = f"\n\n**Related ({retrieved[1]['title']}):** {retrieved[1]['content']}" if len(retrieved) > 1 and retrieved[1]["score"] > 0.08 else ""
        return f"**{primary['title']}**\n\n{primary['content']}{extra}"
    return (
        "I'm the Aura AI Guide. Ask me how to scan code, fix vulnerabilities, enable Google Login, "
        "inspect Cache Memory, or offload cold data to Cloud Vault—or teach me new answers in **Train AI**."
    )


def chat_with_assistant(
    db: Session,
    message: str,
    session_key: str,
    current_page: str = "/",
    user: Optional[models.User] = None,
) -> Dict[str, Any]:
    user_id = user.user_id if user else None
    effective_session = f"u{user_id}" if user_id else (session_key or "public")

    db.add(models.AssistantMessage(user_id=user_id, session_key=effective_session, role="user", content=message.strip()))
    db.commit()

    retrieved = retrieve_relevant_knowledge(db, message, user_id=user_id, top_k=4)
    live_context = _build_live_workspace_context(db, user, current_page)

    history_rows = (
        db.query(models.AssistantMessage)
        .filter(models.AssistantMessage.session_key == effective_session)
        .order_by(models.AssistantMessage.msg_id.desc())
        .limit(7)
        .all()
    )
    history_rows.reverse()
    history_text = "\n".join(f"{m.role.upper()}: {m.content[:350]}" for m in history_rows[:-1])
    kb_context = "\n\n".join(f"[{i+1}] ({d['category']} · {d['source']}) {d['title']}: {d['content']}" for i, d in enumerate(retrieved))

    prompt = (
        "You are Aura Guide, the helpful AI assistant for the Aura Security Platform website.\n"
        "Answer clearly and concisely using ONLY the live workspace telemetry and retrieved knowledge base below.\n\n"
        f"=== LIVE TELEMETRY ===\n{live_context}\n\n"
        f"=== KNOWLEDGE BASE ===\n{kb_context}\n\n"
        f"=== CONVERSATION ===\n{history_text or 'None'}\n\n"
        f"USER: {message.strip()}\n"
    )

    reply_text = generate_text(prompt)
    model_used = "Google Gemini LLM + Dynamic RAG"
    if not reply_text:
        reply_text = _grounded_fallback_reply(message, retrieved, live_context, user)
        model_used = "Aura Dynamic RAG Engine"

    sources_meta = [
        {"entry_id": d["entry_id"], "title": d["title"], "source": d["source"], "category": d["category"]}
        for d in retrieved
    ]

    assistant_msg = models.AssistantMessage(
        user_id=user_id,
        session_key=effective_session,
        role="assistant",
        content=reply_text,
        sources_json=json.dumps(sources_meta),
    )
    db.add(assistant_msg)
    db.commit()
    db.refresh(assistant_msg)

    return {
        "msg_id": assistant_msg.msg_id,
        "role": "assistant",
        "content": reply_text,
        "model_used": model_used,
        "sources": sources_meta,
        "created_at": assistant_msg.created_at.isoformat() if assistant_msg.created_at else None,
    }
