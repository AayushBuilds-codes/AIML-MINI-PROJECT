# backend/database.py
"""In-memory SQLAlchemy query engine synchronized with Firebase Firestore + per-account artifact storage."""
from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import secrets
import threading
import time
from typing import Any, Dict, List, Optional, Set, Type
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
IS_CLOUD_RUN = bool(os.getenv("K_SERVICE") or os.getenv("FUNCTION_TARGET"))
DISABLE_FIRESTORE_SYNC = os.getenv("DISABLE_FIRESTORE_SYNC", "").strip().lower() in ("1", "true", "yes")
ACTIVE_DB_PROVIDER = "firebase_firestore"
FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore"
REV_CHECK_TTL_SECONDS = 15.0
QUOTA_BACKOFF_SECONDS = 120.0

engine = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

_http = requests.Session()
_sync_lock = threading.RLock()
_credentials: Optional[service_account.Credentials] = None
_firebase_status: Dict[str, Any] = {
    "enabled": False,
    "project_id": os.getenv("FIREBASE_PROJECT_ID", "").strip() or "miniproject22-27521",
    "error": None,
    "synced_collections": 0,
}
_listeners_registered = False
_hydrating = False
_local_revision: Optional[str] = None
_last_rev_check: float = 0.0
_backoff_until: float = 0.0


def get_db():
    sync_with_firestore()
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
    if DISABLE_FIRESTORE_SYNC:
        return None
    with _sync_lock:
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


def _trip_quota_backoff(exc_or_status: Any) -> None:
    global _backoff_until
    _backoff_until = time.time() + QUOTA_BACKOFF_SECONDS
    _firebase_status["error"] = f"Firestore rate/quota limit (using active session cache): {str(exc_or_status)[:140]}"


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


def _fetch_remote_meta(headers: Dict[str, str]) -> Optional[tuple[str, str]]:
    try:
        resp = _http.get(f"{_base_docs_url()}/devsecops_meta/revision", headers=headers, timeout=8)
        if resp.status_code == 404:
            return "", ""
        if resp.status_code == 429:
            _trip_quota_backoff("429 Quota exceeded")
            return None
        resp.raise_for_status()
        fields = resp.json().get("fields") or {}
        rev = str(_from_fs_value(fields.get("rev", {})) or "")
        tables = str(_from_fs_value(fields.get("tables", {})) or "")
        return rev, tables
    except Exception as exc:
        if "429" in str(exc):
            _trip_quota_backoff(exc)
        return None


def _list_collection_rows(col_name: str, headers: Dict[str, str]) -> List[Dict[str, Dict[str, Any]]]:
    rows: List[Dict[str, Dict[str, Any]]] = []
    page_token: Optional[str] = None
    url = f"{_base_docs_url()}/{col_name}"
    while True:
        params: Dict[str, Any] = {"pageSize": 300}
        if page_token:
            params["pageToken"] = page_token
        resp = _http.get(url, headers=headers, params=params, timeout=20)
        if resp.status_code == 404:
            return []
        if resp.status_code == 429:
            _trip_quota_backoff(f"429 on {col_name}")
            resp.raise_for_status()
        resp.raise_for_status()
        payload = resp.json()
        for doc in payload.get("documents", []):
            rows.append(doc.get("fields", {}))
        page_token = payload.get("nextPageToken")
        if not page_token:
            break
    return rows


def _commit_firestore_writes(writes: List[Dict[str, Any]], headers: Dict[str, str]) -> None:
    commit_url = f"{_base_docs_url()}:commit"
    chunk_size = 399
    for idx in range(0, len(writes), chunk_size):
        chunk = writes[idx : idx + chunk_size]
        last_exc: Optional[Exception] = None
        for attempt in range(2):
            try:
                resp = _http.post(commit_url, headers=headers, json={"writes": chunk}, timeout=15)
                if resp.status_code == 429:
                    _trip_quota_backoff("429 on commit")
                    resp.raise_for_status()
                if resp.status_code in (500, 502, 503, 504) and attempt < 1:
                    time.sleep(0.25)
                    continue
                resp.raise_for_status()
                last_exc = None
                break
            except Exception as exc:
                last_exc = exc
                if "429" in str(exc):
                    break
                if attempt < 1:
                    time.sleep(0.25)
                    continue
        if last_exc is not None:
            raise last_exc


def _register_sync_listeners(session_factory) -> None:
    global _listeners_registered
    if _listeners_registered:
        return
    _listeners_registered = True
    ordered_set = set(_ordered_models())

    @event.listens_for(session_factory, "after_flush")
    def _track_pending_changes(session: Session, flush_context):
        if _hydrating or session.info.get("_hydrating"):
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
        global _local_revision, _last_rev_check
        if _hydrating or session.info.get("_hydrating"):
            return
        pending = session.info.pop("_fs_pending", None)
        if not pending:
            return
        if time.time() < _backoff_until:
            return
        headers = _get_auth_headers()
        if not headers:
            return

        writes: List[Dict[str, Any]] = []
        touched_tables: Set[str] = set()
        base_path = _base_docs_path()
        for (table_name, pk_val), fields in pending.get("upserts", {}).items():
            touched_tables.add(table_name)
            writes.append({
                "update": {
                    "name": f"{base_path}/devsecops_{table_name}/{pk_val}",
                    "fields": fields,
                }
            })
        for table_name, doc_id in pending.get("deletes", set()):
            touched_tables.add(table_name)
            writes.append({"delete": f"{base_path}/devsecops_{table_name}/{doc_id}"})

        if not writes:
            return

        new_rev = secrets.token_hex(12)
        writes.append({
            "update": {
                "name": f"{base_path}/devsecops_meta/revision",
                "fields": {
                    "rev": _to_fs_value(new_rev),
                    "tables": _to_fs_value(",".join(sorted(touched_tables))),
                    "updated_at": _to_fs_value(datetime.now(timezone.utc)),
                },
            }
        })
        try:
            with _sync_lock:
                _commit_firestore_writes(writes, headers)
                _local_revision = new_rev
                _last_rev_check = time.time()
                _firebase_status["error"] = None
        except Exception as exc:
            # Keep active local SQLite state intact on transient quota/network issues rather than throwing 500
            _firebase_status["error"] = f"Firestore sync paused: {str(exc)[:160]}"

    @event.listens_for(session_factory, "after_rollback")
    def _clear_pending(session: Session):
        session.info.pop("_fs_pending", None)


def _hydrate_models_locked(
    session_factory,
    headers: Dict[str, str],
    target_models: List[Type[Any]],
    remote_rev: Optional[str],
    full_reset: bool,
) -> None:
    global _hydrating, _local_revision
    import models

    ordered = _ordered_models()
    fetched: Dict[Type[Any], List[Dict[str, Dict[str, Any]]]] = {}

    # Gentle concurrency (2 workers) avoids triggering Spark Firestore burst 429s
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {m: pool.submit(_list_collection_rows, f"devsecops_{m.__tablename__}", headers) for m in target_models}
        for model_cls, fut in futures.items():
            try:
                fetched[model_cls] = fut.result()
            except Exception as exc:
                if "429" in str(exc):
                    _trip_quota_backoff(exc)
                if model_cls is models.User and fetched:
                    raise
                # Partial resilience: keep previously loaded models if one collection hit quota
                return

    _hydrating = True
    db: Session = session_factory()
    db.info["_hydrating"] = True
    loaded = 0
    try:
        if full_reset:
            user_ids = {
                _from_fs_value(f["user_id"])
                for f in fetched.get(models.User, [])
                if "user_id" in f and _from_fs_value(f["user_id"]) is not None
            }
            valid_scan_ids = {
                _from_fs_value(f["scan_id"])
                for f in fetched.get(models.ScanSession, [])
                if "scan_id" in f
                and _from_fs_value(f["scan_id"]) is not None
                and _from_fs_value(f.get("user_id", {})) in user_ids
            }
            valid_alert_ids = {
                _from_fs_value(f["alert_id"])
                for f in fetched.get(models.Alert, [])
                if "alert_id" in f
                and _from_fs_value(f["alert_id"]) is not None
                and (
                    _from_fs_value(f.get("scan_id", {})) is None
                    or _from_fs_value(f.get("scan_id", {})) in valid_scan_ids
                )
            }
            valid_patch_ids = {
                _from_fs_value(f["patch_id"])
                for f in fetched.get(models.PatchCandidate, [])
                if "patch_id" in f
                and _from_fs_value(f["patch_id"]) is not None
                and _from_fs_value(f.get("alert_id", {})) in valid_alert_ids
            }
        else:
            valid_scan_ids = None
            valid_alert_ids = None
            valid_patch_ids = None

        target_set = set(target_models)
        for model_cls in reversed(ordered):
            if model_cls in target_set:
                db.execute(model_cls.__table__.delete())

        for model_cls in ordered:
            if model_cls not in target_set:
                continue
            rows = fetched.get(model_cls, [])
            for fields in rows:
                if full_reset:
                    if model_cls is models.ScanSession and valid_scan_ids is not None:
                        if _from_fs_value(fields.get("scan_id", {})) not in valid_scan_ids:
                            continue
                    elif model_cls is models.CloudArtifact and valid_scan_ids is not None:
                        sc_id = _from_fs_value(fields.get("scan_id", {}))
                        if sc_id is not None and sc_id not in valid_scan_ids:
                            continue
                    elif model_cls is models.Alert and valid_alert_ids is not None:
                        if _from_fs_value(fields.get("alert_id", {})) not in valid_alert_ids:
                            continue
                    elif model_cls in (models.RiskAssessment, models.AlertCluster) and valid_alert_ids is not None:
                        rep_key = "representative_alert_id" if model_cls is models.AlertCluster else "alert_id"
                        if _from_fs_value(fields.get(rep_key, {})) not in valid_alert_ids:
                            continue
                    elif model_cls is models.PatchCandidate and valid_patch_ids is not None:
                        if _from_fs_value(fields.get("patch_id", {})) not in valid_patch_ids:
                            continue
                    elif model_cls in (models.ValidationRun, models.ReviewDecision) and valid_patch_ids is not None:
                        if _from_fs_value(fields.get("patch_id", {})) not in valid_patch_ids:
                            continue

                db.merge(_deserialize_row(model_cls, fields))
            loaded += 1

        db.commit()
        _local_revision = remote_rev if remote_rev is not None else ""
        _firebase_status["synced_collections"] = loaded
        _firebase_status["error"] = None
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
        _hydrating = False


def sync_with_firestore(session_factory=SessionLocal, force: bool = False) -> Dict[str, Any]:
    global _last_rev_check
    _register_sync_listeners(session_factory)
    if DISABLE_FIRESTORE_SYNC:
        return dict(_firebase_status)

    now = time.time()
    if not force and now < _backoff_until:
        return dict(_firebase_status)
    if not force and _local_revision is not None and (now - _last_rev_check) < REV_CHECK_TTL_SECONDS:
        return dict(_firebase_status)

    headers = _get_auth_headers()
    if not headers:
        return dict(_firebase_status)

    meta = _fetch_remote_meta(headers)
    _last_rev_check = time.time()
    if meta is None:
        return dict(_firebase_status)
    remote_rev, tables_csv = meta

    if not force and _local_revision is not None and remote_rev == _local_revision:
        return dict(_firebase_status)

    with _sync_lock:
        if not force and _local_revision is not None and remote_rev == _local_revision:
            return dict(_firebase_status)
        ordered = _ordered_models()
        # Only re-fetch specific changed tables when incrementally syncing; full fetch on cold start or force
        is_cold = _local_revision is None or force or not tables_csv
        if is_cold:
            target_models = ordered
        else:
            wanted = {t.strip() for t in tables_csv.split(",") if t.strip()}
            target_models = [m for m in ordered if m.__tablename__ in wanted] or ordered
        try:
            _hydrate_models_locked(
                session_factory,
                headers,
                target_models=target_models,
                remote_rev=remote_rev,
                full_reset=is_cold or len(target_models) == len(ordered),
            )
        except Exception as exc:
            if "429" in str(exc):
                _trip_quota_backoff(exc)
            else:
                _firebase_status["error"] = f"Firestore hydrate error: {str(exc)[:160]}"
    return dict(_firebase_status)


def init_and_hydrate(session_factory=SessionLocal) -> Dict[str, Any]:
    return sync_with_firestore(session_factory, force=True)


def get_storage_backend_info() -> Dict[str, Any]:
    return {
        "environment": "production" if (IS_VERCEL or IS_CLOUD_RUN) else ENVIRONMENT,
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
