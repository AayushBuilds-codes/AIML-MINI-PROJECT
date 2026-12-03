# backend/database.py
"""In-memory SQLAlchemy query engine synchronized with Firebase Realtime Database + per-account artifact storage."""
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
DISABLE_FIREBASE_SYNC = (
    os.getenv("DISABLE_FIRESTORE_SYNC", "").strip().lower() in ("1", "true", "yes")
    or os.getenv("DISABLE_FIREBASE_SYNC", "").strip().lower() in ("1", "true", "yes")
)
RTDB_SCOPES = [
    "https://www.googleapis.com/auth/firebase.database",
    "https://www.googleapis.com/auth/userinfo.email",
]
RTDB_ROOT = "devsecops_v1"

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
_default_project_id = os.getenv("FIREBASE_PROJECT_ID", "").strip() or "miniproject22-27521"
_firebase_status: Dict[str, Any] = {
    "enabled": False,
    "project_id": _default_project_id,
    "rtdb_url": (
        os.getenv("FIREBASE_RTDB_URL", "").strip().rstrip("/")
        or f"https://{_default_project_id}-default-rtdb.firebaseio.com"
    ),
    "error": None,
    "synced_collections": 0,
}
_listeners_registered = False
_hydrating = False
_local_revision: Optional[str] = None


def get_db():
    sync_with_firebase()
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


def _get_access_token() -> Optional[str]:
    global _credentials
    if DISABLE_FIREBASE_SYNC:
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
                _firebase_status["rtdb_url"] = (
                    os.getenv("FIREBASE_RTDB_URL", "").strip().rstrip("/")
                    or f"https://{project_id}-default-rtdb.firebaseio.com"
                )
                _credentials = service_account.Credentials.from_service_account_info(
                    sa_dict, scopes=RTDB_SCOPES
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
            return _credentials.token
        except Exception as exc:
            _firebase_status["error"] = f"Firebase token refresh failed: {str(exc)[:160]}"
            return None


def _rtdb_url(subpath: str) -> str:
    clean = subpath.strip("/")
    return f"{_firebase_status['rtdb_url']}/{RTDB_ROOT}/{clean}.json"


def _pk_col_name(model_cls: Type[Any]) -> str:
    return inspect(model_cls).primary_key[0].name


def _serialize_value(val: Any) -> Any:
    if isinstance(val, datetime):
        if val.tzinfo is None:
            val = val.replace(tzinfo=timezone.utc)
        return val.isoformat()
    return val


def _serialize_instance(instance: Any) -> Dict[str, Any]:
    mapper = inspect(type(instance))
    return {col.name: _serialize_value(getattr(instance, col.name)) for col in mapper.columns}


def _deserialize_row(model_cls: Type[Any], fields: Dict[str, Any]) -> Any:
    mapper = inspect(model_cls)
    kwargs: Dict[str, Any] = {}
    for col in mapper.columns:
        if col.name not in fields:
            continue
        val = fields[col.name]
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


def _extract_rows(payload: Any) -> List[Dict[str, Any]]:
    if isinstance(payload, dict):
        return [v for v in payload.values() if isinstance(v, dict)]
    if isinstance(payload, list):
        return [v for v in payload if isinstance(v, dict)]
    return []


def _fetch_remote_meta(token: str) -> Optional[tuple[str, str]]:
    try:
        resp = _http.get(_rtdb_url("meta/revision"), params={"access_token": token}, timeout=8)
        if resp.status_code == 404:
            return "", ""
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, dict):
            return "", ""
        return str(data.get("rev") or ""), str(data.get("tables") or "")
    except Exception as exc:
        _firebase_status["error"] = f"RTDB revision check failed: {str(exc)[:140]}"
        return None


def _patch_rtdb(patch_body: Dict[str, Any], token: str) -> None:
    url = f"{_firebase_status['rtdb_url']}/{RTDB_ROOT}.json"
    last_exc: Optional[Exception] = None
    for attempt in range(3):
        try:
            resp = _http.patch(url, params={"access_token": token}, json=patch_body, timeout=15)
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                time.sleep(0.2 * (attempt + 1))
                continue
            resp.raise_for_status()
            return
        except Exception as exc:
            last_exc = exc
            if attempt < 2:
                time.sleep(0.2 * (attempt + 1))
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
        pending = session.info.setdefault("_fb_pending", {"upserts": {}, "deletes": set()})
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
    def _flush_to_firebase(session: Session):
        global _local_revision
        if _hydrating or session.info.get("_hydrating"):
            return
        pending = session.info.pop("_fb_pending", None)
        if not pending:
            return
        token = _get_access_token()
        if not token:
            return

        patch_body: Dict[str, Any] = {}
        touched_tables: Set[str] = set()
        for (table_name, pk_val), fields in pending.get("upserts", {}).items():
            touched_tables.add(table_name)
            patch_body[f"tables/{table_name}/id_{pk_val}"] = fields
        for table_name, doc_id in pending.get("deletes", set()):
            touched_tables.add(table_name)
            patch_body[f"tables/{table_name}/id_{doc_id}"] = None

        if not patch_body:
            return

        new_rev = secrets.token_hex(12)
        patch_body["meta/revision"] = {
            "rev": new_rev,
            "tables": ",".join(sorted(touched_tables)),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        try:
            with _sync_lock:
                _patch_rtdb(patch_body, token)
                _local_revision = new_rev
                _firebase_status["error"] = None
        except Exception as exc:
            _local_revision = None
            _firebase_status["error"] = f"Firebase RTDB write error: {str(exc)[:160]}"
            raise RuntimeError(f"Firebase persistence error: {exc}") from exc

    @event.listens_for(session_factory, "after_rollback")
    def _clear_pending(session: Session):
        session.info.pop("_fb_pending", None)


def _hydrate_models_locked(
    session_factory,
    token: str,
    target_models: List[Type[Any]],
    remote_rev: Optional[str],
    full_reset: bool,
) -> None:
    global _hydrating, _local_revision
    import models

    ordered = _ordered_models()
    fetched: Dict[Type[Any], List[Dict[str, Any]]] = {}

    if full_reset:
        # One single HTTP GET loads every table atomically from Firebase RTDB
        resp = _http.get(_rtdb_url("tables"), params={"access_token": token}, timeout=20)
        if resp.status_code == 404:
            all_tables: Dict[str, Any] = {}
        else:
            resp.raise_for_status()
            raw = resp.json()
            all_tables = raw if isinstance(raw, dict) else {}
        for m in ordered:
            fetched[m] = _extract_rows(all_tables.get(m.__tablename__))
    else:
        def _fetch_one(m: Type[Any]):
            r = _http.get(_rtdb_url(f"tables/{m.__tablename__}"), params={"access_token": token}, timeout=15)
            if r.status_code == 404:
                return m, []
            r.raise_for_status()
            return m, _extract_rows(r.json())

        with ThreadPoolExecutor(max_workers=4) as pool:
            for m, rows in pool.map(_fetch_one, target_models):
                fetched[m] = rows

    _hydrating = True
    db: Session = session_factory()
    db.info["_hydrating"] = True
    loaded = 0
    try:
        if full_reset:
            user_ids = {f.get("user_id") for f in fetched.get(models.User, []) if f.get("user_id") is not None}
            valid_scan_ids = {
                f.get("scan_id")
                for f in fetched.get(models.ScanSession, [])
                if f.get("scan_id") is not None and f.get("user_id") in user_ids
            }
            valid_alert_ids = {
                f.get("alert_id")
                for f in fetched.get(models.Alert, [])
                if f.get("alert_id") is not None
                and (f.get("scan_id") is None or f.get("scan_id") in valid_scan_ids)
            }
            valid_patch_ids = {
                f.get("patch_id")
                for f in fetched.get(models.PatchCandidate, [])
                if f.get("patch_id") is not None and f.get("alert_id") in valid_alert_ids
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
                        if fields.get("scan_id") not in valid_scan_ids:
                            continue
                    elif model_cls is models.CloudArtifact and valid_scan_ids is not None:
                        sc_id = fields.get("scan_id")
                        if sc_id is not None and sc_id not in valid_scan_ids:
                            continue
                    elif model_cls is models.Alert and valid_alert_ids is not None:
                        if fields.get("alert_id") not in valid_alert_ids:
                            continue
                    elif model_cls in (models.RiskAssessment, models.AlertCluster) and valid_alert_ids is not None:
                        rep_key = "representative_alert_id" if model_cls is models.AlertCluster else "alert_id"
                        if fields.get(rep_key) not in valid_alert_ids:
                            continue
                    elif model_cls is models.PatchCandidate and valid_patch_ids is not None:
                        if fields.get("patch_id") not in valid_patch_ids:
                            continue
                    elif model_cls in (models.ValidationRun, models.ReviewDecision) and valid_patch_ids is not None:
                        if fields.get("patch_id") not in valid_patch_ids:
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


def sync_with_firebase(session_factory=SessionLocal, force: bool = False) -> Dict[str, Any]:
    _register_sync_listeners(session_factory)
    if DISABLE_FIREBASE_SYNC:
        return dict(_firebase_status)

    token = _get_access_token()
    if not token:
        return dict(_firebase_status)

    meta = _fetch_remote_meta(token)
    if meta is None:
        return dict(_firebase_status)
    remote_rev, tables_csv = meta

    if not force and _local_revision is not None and remote_rev == _local_revision:
        return dict(_firebase_status)

    with _sync_lock:
        if not force and _local_revision is not None and remote_rev == _local_revision:
            return dict(_firebase_status)
        ordered = _ordered_models()
        is_cold = _local_revision is None or force or not tables_csv
        if is_cold:
            target_models = ordered
        else:
            wanted = {t.strip() for t in tables_csv.split(",") if t.strip()}
            target_models = [m for m in ordered if m.__tablename__ in wanted] or ordered
        try:
            _hydrate_models_locked(
                session_factory,
                token,
                target_models=target_models,
                remote_rev=remote_rev,
                full_reset=is_cold or len(target_models) == len(ordered),
            )
        except Exception as exc:
            _firebase_status["error"] = f"Firebase sync error: {str(exc)[:160]}"
    return dict(_firebase_status)


def sync_with_firestore(session_factory=SessionLocal, force: bool = False) -> Dict[str, Any]:
    return sync_with_firebase(session_factory, force=force)


def init_and_hydrate(session_factory=SessionLocal) -> Dict[str, Any]:
    return sync_with_firebase(session_factory, force=True)


def get_storage_backend_info() -> Dict[str, Any]:
    return {
        "environment": "production" if (IS_VERCEL or IS_CLOUD_RUN) else ENVIRONMENT,
        "db_provider": "firebase_realtime_db" if _firebase_status.get("enabled") else "in_memory_ephemeral",
        "firebase_project_id": _firebase_status.get("project_id"),
        "cloud_db_configured": bool(_firebase_status.get("enabled")),
        "cloud_db_source": "FIREBASE_REALTIME_DATABASE" if _firebase_status.get("enabled") else None,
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
            existing_type.storage_provider = "firebase_realtime_db"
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
        storage_provider="firebase_realtime_db",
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
        "providers": ["firebase_realtime_db"],
        "db_backend": "firebase_realtime_db" if _firebase_status.get("enabled") else "in_memory_ephemeral",
    }
