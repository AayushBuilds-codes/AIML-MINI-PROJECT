# backend/database.py
"""In-memory SQLAlchemy query engine synced with Firebase Firestore + per-account artifact storage."""
from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Type
import zlib

from dotenv import load_dotenv
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account
import requests
from sqlalchemy import DateTime, create_engine, event, inspect
from sqlalchemy.orm import Session, declarative_base, sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(dotenv_path=BACKEND_DIR / ".env")

ENVIRONMENT = os.getenv("ENVIRONMENT", "development").strip().lower()
IS_VERCEL = bool(os.getenv("VERCEL") or os.getenv("VERCEL_ENV"))
ACTIVE_DB_PROVIDER = "firebase_firestore"
FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore"

engine = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

_credentials: Optional[service_account.Credentials] = None
_firebase_status: Dict[str, Any] = {
    "enabled": False,
    "project_id": os.getenv("FIREBASE_PROJECT_ID", "").strip() or "miniproject22-27521",
    "error": None,
    "synced_collections": 0,
}
_listeners_registered = False
_hydrating = False


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ordered_models() -> List[Type[Any]]:
    import models

    return [
        models.User,
        models.ScanSession,
        models.CloudArtifact,
        models.AuditLog,
        models.AlertCluster,
        models.Alert,
        models.RiskAssessment,
        models.PatchCandidate,
        models.ValidationRun,
        models.ReviewDecision,
        models.KnowledgeEntry,
        models.AssistantMessage,
        models.CustomSecurityRule,
    ]


def _find_service_account() -> Optional[Dict[str, Any]]:
    raw_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    if raw_json:
        try:
            return json.loads(raw_json)
        except Exception as exc:
            _firebase_status["error"] = f"Invalid FIREBASE_SERVICE_ACCOUNT_JSON: {exc}"
            return None

    candidates: List[Path] = []
    for env_key in ("FIREBASE_SERVICE_ACCOUNT_PATH", "GOOGLE_APPLICATION_CREDENTIALS"):
        val = os.getenv(env_key, "").strip()
        if val:
            p = Path(val)
            candidates.append(p if p.is_absolute() else BACKEND_DIR / p)

    candidates.append(BACKEND_DIR / "firebase-service-account.json")
    candidates.extend(sorted(BACKEND_DIR.glob("*firebase-adminsdk*.json")))

    for path in candidates:
        if path.exists() and path.is_file():
            try:
                return json.loads(path.read_text(encoding="utf-8"))
            except Exception as exc:
                _firebase_status["error"] = f"Failed reading {path.name}: {exc}"
                return None
    return None


def _get_auth_headers() -> Optional[Dict[str, str]]:
    global _credentials
    if _credentials is None:
        sa_dict = _find_service_account()
        if not sa_dict:
            return None
        try:
            project_id = (
                sa_dict.get("project_id")
                or os.getenv("FIREBASE_PROJECT_ID", "").strip()
                or "miniproject22-27521"
            )
            _firebase_status["project_id"] = project_id
            _credentials = service_account.Credentials.from_service_account_info(
                sa_dict, scopes=[FIRESTORE_SCOPE]
            )
            _firebase_status["enabled"] = True
            _firebase_status["error"] = None
        except Exception as exc:
            _firebase_status["enabled"] = False
            _firebase_status["error"] = str(exc).split("\n")[0][:200]
            return None

    try:
        if not _credentials.valid:
            _credentials.refresh(GoogleAuthRequest())
        return {"Authorization": f"Bearer {_credentials.token}", "Content-Type": "application/json"}
    except Exception as exc:
        _firebase_status["error"] = f"Firestore token refresh failed: {str(exc)[:160]}"
        return None


def _base_docs_path() -> str:
    return f"projects/{_firebase_status['project_id']}/databases/(default)/documents"


def _base_docs_url() -> str:
    return f"https://firestore.googleapis.com/v1/{_base_docs_path()}"


def _to_fs_value(val: Any) -> Dict[str, Any]:
    if val is None:
        return {"nullValue": None}
    if isinstance(val, bool):
        return {"booleanValue": val}
    if isinstance(val, int):
        return {"integerValue": str(val)}
    if isinstance(val, float):
        return {"doubleValue": val}
    if isinstance(val, datetime):
        if val.tzinfo is None:
            val = val.replace(tzinfo=timezone.utc)
        return {"stringValue": val.isoformat()}
    return {"stringValue": str(val)}


def _from_fs_value(v: Dict[str, Any]) -> Any:
    if "nullValue" in v:
        return None
    if "booleanValue" in v:
        return bool(v["booleanValue"])
    if "integerValue" in v:
        return int(v["integerValue"])
    if "doubleValue" in v:
        return float(v["doubleValue"])
    if "stringValue" in v:
        return v["stringValue"]
    if "timestampValue" in v:
        return v["timestampValue"]
    return None


def _pk_col_name(model_cls: Type[Any]) -> str:
    return inspect(model_cls).primary_key[0].name


def _serialize_instance(instance: Any) -> Dict[str, Dict[str, Any]]:
    mapper = inspect(type(instance))
    return {col.name: _to_fs_value(getattr(instance, col.name)) for col in mapper.columns}


def _deserialize_row(model_cls: Type[Any], fields: Dict[str, Dict[str, Any]]) -> Any:
    mapper = inspect(model_cls)
    kwargs: Dict[str, Any] = {}
    for col in mapper.columns:
        if col.name not in fields:
            continue
        val = _from_fs_value(fields[col.name])
        if val is not None and isinstance(col.type, DateTime) and isinstance(val, str):
            try:
                parsed = datetime.fromisoformat(val.replace("Z", "+00:00"))
                if parsed.tzinfo is not None:
                    parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
                val = parsed
            except Exception:
                pass
        kwargs[col.name] = val
    return model_cls(**kwargs)


def _list_collection_rows(col_name: str, headers: Dict[str, str]) -> List[Dict[str, Dict[str, Any]]]:
    rows: List[Dict[str, Dict[str, Any]]] = []
    page_token: Optional[str] = None
    url = f"{_base_docs_url()}/{col_name}"
    while True:
        params: Dict[str, Any] = {"pageSize": 500}
        if page_token:
            params["pageToken"] = page_token
        resp = requests.get(url, headers=headers, params=params, timeout=10)
        if resp.status_code == 404:
            return []
        resp.raise_for_status()
        payload = resp.json()
        for doc in payload.get("documents", []):
            rows.append(doc.get("fields", {}))
        page_token = payload.get("nextPageToken")
        if not page_token:
            break
    return rows


def _register_sync_listeners(session_factory) -> None:
    global _listeners_registered
    if _listeners_registered:
        return
    _listeners_registered = True
    ordered_set = set(_ordered_models())

    @event.listens_for(session_factory, "after_flush")
    def _track_pending_changes(session: Session, flush_context):
        if _hydrating:
            return
        pending = session.info.setdefault("_fs_pending", {"upserts": {}, "deletes": set()})
        for obj in list(session.new) + list(session.dirty):
            if type(obj) in ordered_set:
                pk_val = getattr(obj, _pk_col_name(type(obj)), None)
                if pk_val is not None:
                    pending["upserts"][(obj.__tablename__, str(pk_val))] = _serialize_instance(obj)
        for obj in list(session.deleted):
            if type(obj) in ordered_set:
                pk_val = getattr(obj, _pk_col_name(type(obj)), None)
                if pk_val is not None:
                    key = (obj.__tablename__, str(pk_val))
                    pending["upserts"].pop(key, None)
                    pending["deletes"].add(key)

    @event.listens_for(session_factory, "after_commit")
    def _flush_to_firestore(session: Session):
        if _hydrating:
            return
        pending = session.info.pop("_fs_pending", None)
        if not pending:
            return
        headers = _get_auth_headers()
        if not headers:
            return

        writes: List[Dict[str, Any]] = []
        base_path = _base_docs_path()
        for (table_name, pk_val), fields in pending.get("upserts", {}).items():
            writes.append({
                "update": {
                    "name": f"{base_path}/devsecops_{table_name}/{pk_val}",
                    "fields": fields,
                }
            })
        for table_name, doc_id in pending.get("deletes", set()):
            writes.append({"delete": f"{base_path}/devsecops_{table_name}/{doc_id}"})

        if not writes:
            return
        try:
            commit_url = f"{_base_docs_url()}:commit"
            for i in range(0, len(writes), 400):
                resp = requests.post(commit_url, headers=headers, json={"writes": writes[i : i + 400]}, timeout=10)
                resp.raise_for_status()
        except Exception as exc:
            _firebase_status["error"] = f"Firestore sync error: {str(exc)[:160]}"

    @event.listens_for(session_factory, "after_rollback")
    def _clear_pending(session: Session):
        session.info.pop("_fs_pending", None)


def init_and_hydrate(session_factory=SessionLocal) -> Dict[str, Any]:
    global _hydrating
    _register_sync_listeners(session_factory)
    headers = _get_auth_headers()
    if not headers:
        return dict(_firebase_status)

    _hydrating = True
    db: Session = session_factory()
    loaded = 0
    try:
        ordered = _ordered_models()
        missing = [m for m in ordered if db.query(m).first() is None]
        if missing:
            def _fetch(model_cls: Type[Any]):
                return model_cls, _list_collection_rows(f"devsecops_{model_cls.__tablename__}", headers)

            with ThreadPoolExecutor(max_workers=6) as pool:
                fetched = dict(pool.map(_fetch, missing))

            for model_cls in missing:
                rows = fetched.get(model_cls, [])
                if rows:
                    for fields in rows:
                        db.merge(_deserialize_row(model_cls, fields))
                    db.commit()
                loaded += 1
        _firebase_status["synced_collections"] = loaded
    except Exception as exc:
        db.rollback()
        _firebase_status["error"] = f"Firestore hydrate error: {str(exc)[:160]}"
    finally:
        db.close()
        _hydrating = False

    return dict(_firebase_status)


def get_storage_backend_info() -> Dict[str, Any]:
    return {
        "environment": "production" if IS_VERCEL else ENVIRONMENT,
        "db_provider": "firebase_firestore" if _firebase_status.get("enabled") else "in_memory_ephemeral",
        "firebase_project_id": _firebase_status.get("project_id"),
        "cloud_db_configured": bool(_firebase_status.get("enabled")),
        "cloud_db_source": "FIREBASE_SERVICE_ACCOUNT" if _firebase_status.get("enabled") else None,
        "cloud_db_error": _firebase_status.get("error"),
        "local_db_file": None,
        "local_uploads_disabled": True,
        "is_vercel": IS_VERCEL,
    }


# --- Per-Account Firebase Artifact Storage (replaces local uploads/) ---

def store_cloud_artifact(
    db: Session,
    user_id: int,
    scan_id: Optional[int],
    artifact_type: str,
    filename: str,
    raw_content: str | bytes,
    replace_scan_type: bool = False,
    commit: bool = True,
):
    import models

    raw_bytes = raw_content.encode("utf-8") if isinstance(raw_content, str) else raw_content
    checksum = hashlib.sha256(raw_bytes).hexdigest()
    compressed = zlib.compress(raw_bytes, level=6)
    payload_b64 = base64.b64encode(compressed).decode("ascii")
    cloud_key = f"accounts/{user_id}/scans/{scan_id or 'global'}/{artifact_type}/{checksum[:16]}_{filename}.zlib"

    if replace_scan_type and scan_id is not None:
        existing_type = (
            db.query(models.CloudArtifact)
            .filter(
                models.CloudArtifact.user_id == user_id,
                models.CloudArtifact.scan_id == scan_id,
                models.CloudArtifact.artifact_type == artifact_type,
            )
            .order_by(models.CloudArtifact.artifact_id.desc())
            .first()
        )
        if existing_type:
            existing_type.filename = filename
            existing_type.cloud_key = cloud_key
            existing_type.compressed_bytes = len(compressed)
            existing_type.original_bytes = len(raw_bytes)
            existing_type.checksum = checksum
            existing_type.payload_b64 = payload_b64
            existing_type.storage_provider = "firebase_firestore"
            if commit:
                db.commit()
                db.refresh(existing_type)
            else:
                db.flush()
            return existing_type

    existing = (
        db.query(models.CloudArtifact)
        .filter(models.CloudArtifact.user_id == user_id, models.CloudArtifact.cloud_key == cloud_key)
        .first()
    )
    if existing:
        return existing

    artifact = models.CloudArtifact(
        user_id=user_id,
        scan_id=scan_id,
        artifact_type=artifact_type,
        filename=filename,
        storage_provider="firebase_firestore",
        cloud_key=cloud_key,
        compressed_bytes=len(compressed),
        original_bytes=len(raw_bytes),
        checksum=checksum,
        payload_b64=payload_b64,
    )
    db.add(artifact)
    if commit:
        db.commit()
        db.refresh(artifact)
    else:
        db.flush()
    return artifact


def read_cloud_artifact_text(artifact) -> str:
    compressed = base64.b64decode(artifact.payload_b64.encode("ascii"))
    return zlib.decompress(compressed).decode("utf-8", errors="replace")


def get_scan_source_text(
    db: Session,
    user_id: int,
    scan_id: int,
    artifact_type: str = "fixed_source",
) -> Optional[str]:
    import models

    art = (
        db.query(models.CloudArtifact)
        .filter(
            models.CloudArtifact.user_id == user_id,
            models.CloudArtifact.scan_id == scan_id,
            models.CloudArtifact.artifact_type == artifact_type,
        )
        .order_by(models.CloudArtifact.artifact_id.desc())
        .first()
    )
    if not art and artifact_type == "fixed_source":
        art = (
            db.query(models.CloudArtifact)
            .filter(
                models.CloudArtifact.user_id == user_id,
                models.CloudArtifact.scan_id == scan_id,
                models.CloudArtifact.artifact_type == "raw_source",
            )
            .order_by(models.CloudArtifact.artifact_id.desc())
            .first()
        )
    return read_cloud_artifact_text(art) if art else None


def get_account_cloud_stats(db: Session, user_id: int) -> Dict[str, Any]:
    import models

    artifacts = (
        db.query(models.CloudArtifact)
        .filter(models.CloudArtifact.user_id == user_id)
        .order_by(models.CloudArtifact.created_at.desc())
        .all()
    )
    total_original = sum(a.original_bytes or 0 for a in artifacts)
    total_compressed = sum(a.compressed_bytes or 0 for a in artifacts)
    savings_pct = round(((total_original - total_compressed) / total_original) * 100, 1) if total_original > 0 else 0.0
    return {
        "user_id": user_id,
        "artifact_count": len(artifacts),
        "total_original_bytes": total_original,
        "total_compressed_bytes": total_compressed,
        "bytes_saved": max(0, total_original - total_compressed),
        "compression_savings_pct": savings_pct,
        "providers": ["firebase_firestore"],
        "db_backend": "firebase_firestore" if _firebase_status.get("enabled") else "in_memory_ephemeral",
    }
