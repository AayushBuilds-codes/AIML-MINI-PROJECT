# backend/firebase_db.py
"""Firebase Firestore persistence layer (hydrates in-memory query store and syncs all writes)."""
from __future__ import annotations

import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Type

from sqlalchemy import DateTime, event, inspect
from sqlalchemy.orm import Session

import models

BACKEND_DIR = Path(__file__).resolve().parent

ORDERED_MODELS: List[Type[Any]] = [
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

_firestore_client = None
_firebase_status: Dict[str, Any] = {
    "enabled": False,
    "project_id": os.getenv("FIREBASE_PROJECT_ID", "").strip() or "miniproject22-27521",
    "error": None,
    "synced_collections": 0,
}
_listeners_registered = False
_hydrating = False


def _find_service_account() -> Optional[Dict[str, Any]]:
    raw_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    if raw_json:
        try:
            return json.loads(raw_json)
        except Exception as exc:
            _firebase_status["error"] = f"Invalid FIREBASE_SERVICE_ACCOUNT_JSON: {exc}"
            return None

    candidate_paths: List[Path] = []
    for env_key in ("FIREBASE_SERVICE_ACCOUNT_PATH", "GOOGLE_APPLICATION_CREDENTIALS"):
        val = os.getenv(env_key, "").strip()
        if val:
            p = Path(val)
            if not p.is_absolute():
                p = BACKEND_DIR / p
            candidate_paths.append(p)

    candidate_paths.append(BACKEND_DIR / "firebase-service-account.json")
    candidate_paths.extend(sorted(BACKEND_DIR.glob("*firebase-adminsdk*.json")))

    for path in candidate_paths:
        if path.exists() and path.is_file():
            try:
                return json.loads(path.read_text(encoding="utf-8"))
            except Exception as exc:
                _firebase_status["error"] = f"Failed reading {path.name}: {exc}"
                return None
    return None


def get_firestore_client():
    global _firestore_client
    if _firestore_client is not None:
        return _firestore_client

    sa_dict = _find_service_account()
    if not sa_dict:
        return None

    try:
        import firebase_admin
        from firebase_admin import credentials, firestore

        project_id = (
            sa_dict.get("project_id")
            or os.getenv("FIREBASE_PROJECT_ID", "").strip()
            or "miniproject22-27521"
        )
        _firebase_status["project_id"] = project_id

        if not firebase_admin._apps:
            cred = credentials.Certificate(sa_dict)
            firebase_admin.initialize_app(cred, {"projectId": project_id})

        _firestore_client = firestore.client()
        _firebase_status["enabled"] = True
        _firebase_status["error"] = None
        return _firestore_client
    except Exception as exc:
        _firebase_status["enabled"] = False
        _firebase_status["error"] = str(exc).split("\n")[0][:200]
        return None


def _pk_col_name(model_cls: Type[Any]) -> str:
    return inspect(model_cls).primary_key[0].name


def _serialize_instance(instance: Any) -> Dict[str, Any]:
    mapper = inspect(type(instance))
    data: Dict[str, Any] = {}
    for col in mapper.columns:
        val = getattr(instance, col.name)
        if isinstance(val, datetime):
            if val.tzinfo is None:
                val = val.replace(tzinfo=timezone.utc)
            data[col.name] = val.isoformat()
        else:
            data[col.name] = val
    return data


def _deserialize_row(model_cls: Type[Any], raw: Dict[str, Any]) -> Any:
    mapper = inspect(model_cls)
    kwargs: Dict[str, Any] = {}
    for col in mapper.columns:
        if col.name not in raw:
            continue
        val = raw[col.name]
        if val is not None and isinstance(col.type, DateTime) and isinstance(val, str):
            try:
                parsed = datetime.fromisoformat(val)
                if parsed.tzinfo is not None:
                    parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
                val = parsed
            except Exception:
                pass
        kwargs[col.name] = val
    return model_cls(**kwargs)


def _register_sync_listeners(session_factory) -> None:
    global _listeners_registered
    if _listeners_registered:
        return
    _listeners_registered = True

    @event.listens_for(session_factory, "before_flush")
    def _track_pending_changes(session: Session, flush_context, instances):
        if _hydrating:
            return
        pending = session.info.setdefault("_fs_pending", {"upserts": [], "deletes": []})
        for obj in list(session.new) + list(session.dirty):
            if type(obj) in ORDERED_MODELS and obj not in pending["upserts"]:
                pending["upserts"].append(obj)
        for obj in list(session.deleted):
            if type(obj) in ORDERED_MODELS:
                pk_name = _pk_col_name(type(obj))
                pk_val = getattr(obj, pk_name, None)
                if pk_val is not None:
                    pending["deletes"].append((obj.__tablename__, str(pk_val)))

    @event.listens_for(session_factory, "after_commit")
    def _flush_to_firestore(session: Session):
        if _hydrating:
            return
        pending = session.info.pop("_fs_pending", None)
        if not pending:
            return
        client = get_firestore_client()
        if client is None:
            return

        try:
            batch = client.batch()
            ops = 0
            for obj in pending.get("upserts", []):
                pk_name = _pk_col_name(type(obj))
                pk_val = getattr(obj, pk_name, None)
                if pk_val is None:
                    continue
                doc_ref = client.collection(f"devsecops_{obj.__tablename__}").document(str(pk_val))
                batch.set(doc_ref, _serialize_instance(obj))
                ops += 1
                if ops >= 400:
                    batch.commit()
                    batch = client.batch()
                    ops = 0

            for table_name, doc_id in pending.get("deletes", []):
                doc_ref = client.collection(f"devsecops_{table_name}").document(doc_id)
                batch.delete(doc_ref)
                ops += 1
                if ops >= 400:
                    batch.commit()
                    batch = client.batch()
                    ops = 0

            if ops > 0:
                batch.commit()
        except Exception as exc:
            _firebase_status["error"] = f"Firestore sync error: {str(exc)[:160]}"

    @event.listens_for(session_factory, "after_rollback")
    def _clear_pending(session: Session):
        session.info.pop("_fs_pending", None)


def init_and_hydrate(session_factory) -> Dict[str, Any]:
    global _hydrating
    _register_sync_listeners(session_factory)
    client = get_firestore_client()
    if client is None:
        return dict(_firebase_status)

    _hydrating = True
    db: Session = session_factory()
    loaded_collections = 0
    try:
        missing_models = [m for m in ORDERED_MODELS if db.query(m).first() is None]
        if missing_models:
            def _fetch(model_cls: Type[Any]):
                col_name = f"devsecops_{model_cls.__tablename__}"
                return model_cls, [doc.to_dict() or {} for doc in client.collection(col_name).stream()]

            with ThreadPoolExecutor(max_workers=6) as pool:
                fetched = dict(pool.map(_fetch, missing_models))

            for model_cls in missing_models:
                rows = fetched.get(model_cls, [])
                if rows:
                    for data in rows:
                        db.merge(_deserialize_row(model_cls, data))
                    db.commit()
                loaded_collections += 1
        _firebase_status["synced_collections"] = loaded_collections
    except Exception as exc:
        db.rollback()
        _firebase_status["error"] = f"Firestore hydrate error: {str(exc)[:160]}"
    finally:
        db.close()
        _hydrating = False

    return dict(_firebase_status)


def get_firebase_db_status() -> Dict[str, Any]:
    return dict(_firebase_status)
