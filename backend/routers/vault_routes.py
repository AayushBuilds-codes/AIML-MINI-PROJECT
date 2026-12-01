# backend/routers/vault_routes.py
import os
import shutil
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import PlainTextResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

import auth_service
import models
from cache_service import cache_memory
from cloud_storage_service import (
    cleanup_local_ephemeral_file,
    get_account_cloud_stats,
    read_cloud_artifact_text,
    store_cloud_artifact,
)
from database import get_db, get_storage_backend_info
from language_service import get_mime_type
from llm_client import is_llm_configured

router = APIRouter(tags=["vault"])


@router.get("/health/db")
def check_db_health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "healthy", **get_storage_backend_info()}


@router.get("/system/check")
def run_system_check(db: Session = Depends(get_db)):
    started = time.perf_counter()
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False

    google_client_id = (
        os.getenv("GOOGLE_CLIENT_ID", "").strip()
        or os.getenv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "").strip()
    )
    cache_info = cache_memory.stats()
    storage_info = get_storage_backend_info()
    return {
        "status": "healthy" if db_ok else "degraded",
        "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        "checks": [
            {"id": "database", "name": "Database Engine", "status": "pass" if db_ok else "fail", "detail": f"Provider: {storage_info['db_provider']} ({storage_info['environment']})"},
            {"id": "sast", "name": "Hybrid SAST Scanners", "status": "pass", "detail": f"AuraSAST: ready · Bandit: {'ready' if shutil.which('bandit') else 'fallback'} · Semgrep: {'ready' if shutil.which('semgrep') else 'optional'}"},
            {"id": "ai_patch", "name": "AI Patch & RAG LLM", "status": "pass" if is_llm_configured() else "warn", "detail": "Gemini SDK configured + deterministic CWE/RAG fallback" if is_llm_configured() else "Deterministic CWE & RAG fallback active"},
            {"id": "cache", "name": "Hybrid Cache Memory", "status": "pass", "detail": f"Mode: {cache_info['tier_mode']} · {cache_info['l1_entries']} entries · {cache_info['hit_rate_pct']}% hit rate"},
            {"id": "cloud_vault", "name": "Account Cloud Vault", "status": "pass", "detail": f"{db.query(models.CloudArtifact).count()} compressed objects across {db.query(models.User).count()} accounts"},
            {"id": "firebase_auth", "name": "Firebase Authentication", "status": "pass" if auth_service.get_firebase_web_config().get("apiKey") else "warn", "detail": f"Project {auth_service.FIREBASE_PROJECT_ID} (Email/Password & Google Sign-In)"},
            {"id": "google_oauth", "name": "Google OAuth 2.0", "status": "pass" if (google_client_id or auth_service.get_firebase_web_config().get("apiKey")) else "warn", "detail": "Enabled via Firebase Google Sign-In" if (not google_client_id and auth_service.get_firebase_web_config().get("apiKey")) else ("Client ID configured" if google_client_id else "Set GOOGLE_CLIENT_ID or Firebase config")},
        ],
    }


@router.get("/cache/stats")
def get_cache_stats(user: models.User = Depends(auth_service.require_current_user)):
    return {"status": "success", "cache": cache_memory.stats(user_id=user.user_id)}


@router.post("/cache/clear")
def clear_user_cache(
    namespace: Optional[str] = None,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    removed = cache_memory.clear(namespace=namespace, user_id=user.user_id if namespace == "queue" else None)
    db.add(models.AuditLog(user_id=user.user_id, action="CACHE_PURGED", category="CACHE", details=f"Cleared {removed} entries."))
    db.commit()
    return {"status": "success", "removed_entries": removed, "cache": cache_memory.stats(user_id=user.user_id)}


@router.get("/cloud/stats")
def get_cloud_stats(user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    return {"status": "success", "cloud": get_account_cloud_stats(db, user.user_id)}


@router.get("/cloud/artifacts")
def list_cloud_artifacts(user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    artifacts = (
        db.query(models.CloudArtifact)
        .filter(models.CloudArtifact.user_id == user.user_id)
        .order_by(models.CloudArtifact.created_at.desc())
        .all()
    )
    return {
        "status": "success",
        "stats": get_account_cloud_stats(db, user.user_id),
        "artifacts": [
            {
                "artifact_id": a.artifact_id,
                "scan_id": a.scan_id,
                "artifact_type": a.artifact_type,
                "filename": a.filename,
                "storage_provider": a.storage_provider,
                "cloud_key": a.cloud_key,
                "original_bytes": a.original_bytes,
                "compressed_bytes": a.compressed_bytes,
                "checksum": a.checksum[:16],
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in artifacts
        ],
    }


@router.post("/cloud/offload/{scan_id}")
def offload_scan_to_cloud(
    scan_id: int,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    scan = db.query(models.ScanSession).filter(models.ScanSession.scan_id == scan_id, models.ScanSession.user_id == user.user_id).first()
    if not scan:
        raise HTTPException(status_code=404, detail="Scan session not found.")

    if scan.file_path and os.path.exists(scan.file_path):
        with open(scan.file_path, "r", encoding="utf-8", errors="replace") as f:
            store_cloud_artifact(db, user.user_id, scan.scan_id, "raw_source", scan.filename, f.read())
        fixed_path = os.path.join(os.path.dirname(scan.file_path), f"fixed_{os.path.basename(scan.file_path)}")
        if os.path.exists(fixed_path):
            with open(fixed_path, "r", encoding="utf-8", errors="replace") as f:
                store_cloud_artifact(db, user.user_id, scan.scan_id, "fixed_source", f"fixed_{scan.filename}", f.read())
            cleanup_local_ephemeral_file(fixed_path)
        cleanup_local_ephemeral_file(scan.file_path)

    scan.cloud_offloaded = True
    scan.status = "Cloud_Archived"
    db.commit()
    cache_memory.invalidate_prefix(f"queue:u{user.user_id}:s{scan.scan_id}")
    db.add(models.AuditLog(user_id=user.user_id, scan_id=scan.scan_id, action="CLOUD_OFFLOAD", category="CLOUD", details=f"Archived {scan.filename} to Cloud Vault."))
    db.commit()
    return {"status": "success", "scan_id": scan.scan_id, "cloud": get_account_cloud_stats(db, user.user_id)}


@router.get("/cloud/artifacts/{artifact_id}/download")
def download_cloud_artifact(
    artifact_id: int,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    artifact = db.query(models.CloudArtifact).filter(models.CloudArtifact.artifact_id == artifact_id, models.CloudArtifact.user_id == user.user_id).first()
    if not artifact:
        raise HTTPException(status_code=404, detail="Cloud artifact not found.")
    return PlainTextResponse(
        read_cloud_artifact_text(artifact),
        media_type=get_mime_type(artifact.filename),
        headers={"Content-Disposition": f'attachment; filename="{artifact.filename}"'},
    )


@router.delete("/cloud/artifacts/{artifact_id}")
def delete_cloud_artifact(
    artifact_id: int,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    artifact = db.query(models.CloudArtifact).filter(models.CloudArtifact.artifact_id == artifact_id, models.CloudArtifact.user_id == user.user_id).first()
    if not artifact:
        raise HTTPException(status_code=404, detail="Cloud artifact not found.")
    db.delete(artifact)
    db.commit()
    return {"status": "deleted", "artifact_id": artifact_id}


@router.get("/audit/logs")
def get_audit_logs(
    limit: int = 30,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    logs = (
        db.query(models.AuditLog)
        .filter(models.AuditLog.user_id == user.user_id)
        .order_by(models.AuditLog.log_id.desc())
        .limit(min(limit, 100))
        .all()
    )
    return {
        "status": "success",
        "logs": [
            {
                "log_id": l.log_id,
                "scan_id": l.scan_id,
                "action": l.action,
                "category": l.category,
                "details": l.details,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ],
    }


@router.get("/telemetry/overview")
def get_telemetry_overview(
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    return {
        "status": "success",
        "storage": get_storage_backend_info(),
        "cache": cache_memory.stats(user_id=user.user_id),
        "cloud": get_account_cloud_stats(db, user.user_id),
    }
