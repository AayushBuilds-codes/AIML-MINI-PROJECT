# backend/routers/scan_routes.py
import hashlib
import json
import os
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse
from sqlalchemy.orm import Session

import assistant_service
import auth_service
import ml_service
import models
import patch_service
import schemas
from cache_service import cache_memory
from cloud_storage_service import (
    cleanup_local_ephemeral_file,
    read_cloud_artifact_text,
    store_cloud_artifact,
)
from database import get_db
from language_service import detect_language, get_mime_type
from scanner_service import scan_file

router = APIRouter(tags=["scans"])

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
SAMPLE_DIR = Path(__file__).resolve().parent.parent / "uploads"
if os.getenv("VERCEL") or os.getenv("VERCEL_ENV"):
    UPLOAD_DIR = Path("/tmp/aura_uploads")
else:
    UPLOAD_DIR = SAMPLE_DIR
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_CODE_EXTENSIONS = {
    ".py", ".pyw", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx",
    ".java", ".c", ".h", ".cpp", ".cc", ".cxx", ".hpp", ".cs",
    ".go", ".rb", ".php", ".rs", ".sql", ".html", ".htm", ".css",
    ".vue", ".svelte", ".sh", ".bash", ".ps1", ".json", ".yaml",
    ".yml", ".xml", ".md",
}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def _resolve_active_scan(db: Session, user: models.User, scan_id: Optional[int] = None) -> Optional[models.ScanSession]:
    q = db.query(models.ScanSession).filter(models.ScanSession.user_id == user.user_id)
    if scan_id is not None:
        return q.filter(models.ScanSession.scan_id == scan_id).first()
    return q.order_by(models.ScanSession.updated_at.desc(), models.ScanSession.scan_id.desc()).first()


def _get_or_create_scan_files(db: Session, scan: models.ScanSession) -> tuple[str, str]:
    if scan.file_path and os.path.exists(scan.file_path):
        fixed_path = str(UPLOAD_DIR / f"fixed_{os.path.basename(scan.file_path)}")
        if not os.path.exists(fixed_path):
            shutil.copyfile(scan.file_path, fixed_path)
        return scan.file_path, fixed_path

    raw_artifact = (
        db.query(models.CloudArtifact)
        .filter(
            models.CloudArtifact.user_id == scan.user_id,
            models.CloudArtifact.scan_id == scan.scan_id,
            models.CloudArtifact.artifact_type == "raw_source",
        )
        .order_by(models.CloudArtifact.artifact_id.desc())
        .first()
    )
    if not raw_artifact:
        raise HTTPException(status_code=404, detail="Source artifact not found locally or in Cloud Vault.")

    hydrated_name = f"{scan.file_hash[:12]}_{scan.filename}"
    original_path = str(UPLOAD_DIR / hydrated_name)
    fixed_path = str(UPLOAD_DIR / f"fixed_{hydrated_name}")
    Path(original_path).write_text(read_cloud_artifact_text(raw_artifact), encoding="utf-8")

    fixed_artifact = (
        db.query(models.CloudArtifact)
        .filter(
            models.CloudArtifact.user_id == scan.user_id,
            models.CloudArtifact.scan_id == scan.scan_id,
            models.CloudArtifact.artifact_type == "fixed_source",
        )
        .order_by(models.CloudArtifact.artifact_id.desc())
        .first()
    )
    if fixed_artifact:
        Path(fixed_path).write_text(read_cloud_artifact_text(fixed_artifact), encoding="utf-8")
    else:
        shutil.copyfile(original_path, fixed_path)

    scan.file_path = original_path
    for alert in db.query(models.Alert).filter(models.Alert.scan_id == scan.scan_id).all():
        alert.file_path = original_path
    db.commit()
    return original_path, fixed_path


def _apply_patch_and_sync(db: Session, scan: models.ScanSession, alert: models.Alert, patch: models.PatchCandidate):
    _, fixed_file_path = _get_or_create_scan_files(db, scan)
    lines = Path(fixed_file_path).read_text(encoding="utf-8", errors="replace").splitlines(keepends=True)

    new_lines = [line[2:] for line in (patch.diff or "").splitlines() if line.startswith("+ ")]
    if not new_lines:
        raise HTTPException(status_code=422, detail="Patch has no replacement code.")

    line_index = max(0, (alert.line or 1) - 1)
    if line_index >= len(lines):
        raise HTTPException(status_code=422, detail="Original source line no longer exists.")

    file_line = lines[line_index]
    indent = file_line[: len(file_line) - len(file_line.lstrip())]
    newline = "\r\n" if "\r\n" in file_line else "\n"
    replacement = [
        (line if line.startswith((" ", "\t")) else (indent + line if line.strip() else "")) + newline
        for line in new_lines
    ]
    lines[line_index : line_index + 1] = replacement
    fixed_text = "".join(lines)
    Path(fixed_file_path).write_text(fixed_text, encoding="utf-8")
    store_cloud_artifact(db, scan.user_id, scan.scan_id, "fixed_source", f"fixed_{scan.filename}", fixed_text)


def _refresh_scan_metrics(db: Session, scan: models.ScanSession):
    alerts = db.query(models.Alert).filter(models.Alert.scan_id == scan.scan_id).all()
    approved_ids = set()
    for alert in alerts:
        latest = (
            db.query(models.PatchCandidate)
            .filter(models.PatchCandidate.alert_id == alert.alert_id)
            .order_by(models.PatchCandidate.patch_id.desc())
            .first()
        )
        if latest and latest.status == "Approved_By_Human":
            approved_ids.add(alert.alert_id)

    scan.alerts_count = len(alerts)
    scan.fixed_count = len(approved_ids)
    scan.security_score = ml_service.calculate_security_score(alerts, approved_ids)
    db.commit()
    cache_memory.invalidate_prefix(f"queue:u{scan.user_id}:")


def _ingest_code(db: Session, user: models.User, original_filename: str, content_bytes: bytes) -> dict:
    started = time.perf_counter()
    safe_name = Path(original_filename).name
    extension = Path(safe_name).suffix.lower()
    if extension not in ALLOWED_CODE_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"Unsupported file type '{extension or '(none)'}'.")
    if len(content_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded file exceeds the 5 MB limit.")
    if b"\x00" in content_bytes:
        raise HTTPException(status_code=400, detail="Binary files are not supported.")

    upload_id = uuid4().hex[:12]
    file_path = str(UPLOAD_DIR / f"{upload_id}_{safe_name}")
    fixed_path = str(UPLOAD_DIR / f"fixed_{upload_id}_{safe_name}")
    Path(file_path).write_bytes(content_bytes)
    shutil.copyfile(file_path, fixed_path)

    custom_rules = (
        db.query(models.CustomSecurityRule)
        .filter(
            (models.CustomSecurityRule.user_id == user.user_id)
            | (models.CustomSecurityRule.user_id.is_(None))
        )
        .all()
    )
    language, findings, cache_hit = scan_file(file_path, safe_name, custom_rules=custom_rules)
    scanner_names = sorted({f["scanner"] for f in findings if f["rule_id"] != "SCANNER_UNAVAILABLE"}) or ["AuraSAST"]
    line_count = len(content_bytes.decode("utf-8", errors="replace").splitlines())

    scan = models.ScanSession(
        user_id=user.user_id,
        filename=safe_name,
        language=language.get("language", "Unknown"),
        file_hash=hashlib.sha256(content_bytes).hexdigest(),
        file_path=file_path,
        line_count=line_count,
        byte_size=len(content_bytes),
        alerts_count=len(findings),
        scanner_used=" + ".join(scanner_names),
        cache_hit=cache_hit,
        cloud_offloaded=True,
    )
    db.add(scan)
    db.commit()
    db.refresh(scan)

    raw_artifact = store_cloud_artifact(db, user.user_id, scan.scan_id, "raw_source", safe_name, content_bytes)
    scan.cloud_artifact_key = raw_artifact.cloud_key

    for f in findings:
        if f["rule_id"] == "SCANNER_UNAVAILABLE":
            continue
        db.add(
            models.Alert(
                user_id=user.user_id,
                scan_id=scan.scan_id,
                scanner=f["scanner"],
                rule_id=f["rule_id"],
                cwe=f["cwe"],
                file_path=file_path,
                line=f["line"],
                raw_severity=f["raw_severity"],
                confidence=f["confidence"],
                language=language["language"],
                start_line=f["line"],
                end_line=f["line"],
                description=f.get("description"),
                code_snippet=f.get("code_snippet"),
            )
        )
    db.commit()

    ml_service.run_intelligence_pipeline(db, scan_id=scan.scan_id)
    _refresh_scan_metrics(db, scan)

    latency_ms = round((time.perf_counter() - started) * 1000, 1)
    db.add(models.AuditLog(
        user_id=user.user_id,
        scan_id=scan.scan_id,
        action="SCAN_COMPLETED",
        category="CACHE_HIT" if cache_hit else "SAST",
        details=f"Scanned {safe_name} ({language['language']}, {scan.alerts_count} alerts, {latency_ms}ms).",
    ))
    db.commit()

    return {
        "status": "success",
        "scan_id": scan.scan_id,
        "alerts_found": scan.alerts_count,
        "security_score": scan.security_score,
        "filename": safe_name,
        "language": language,
        "cache_hit": cache_hit,
        "latency_ms": latency_ms,
        "cloud_artifact_key": raw_artifact.cloud_key,
    }


@router.get("/languages/supported")
def supported_languages():
    return {
        "status": "success",
        "languages": sorted({
            "Python", "JavaScript", "TypeScript", "Java", "C", "C++", "C#", "Go",
            "Ruby", "PHP", "Rust", "SQL", "HTML", "CSS", "Vue", "Svelte", "Shell",
            "PowerShell", "JSON", "YAML", "XML", "Markdown",
        }),
        "max_upload_bytes": MAX_UPLOAD_BYTES,
    }


@router.get("/samples")
def list_sample_files():
    samples = []
    for name, title, path in [
        ("vulnerable_app.py", "Python Auth & SQLi Sample", SAMPLE_DIR / "vulnerable_app.py"),
        ("payment-gateway-service.js", "Node.js Payment Gateway Sample", ROOT_DIR / "payment-gateway-service.js"),
        ("sql_statements.py", "SQLAlchemy Injection Corpus", SAMPLE_DIR / "sql_statements.py"),
    ]:
        if path.exists():
            code = path.read_text(encoding="utf-8", errors="replace")
            samples.append({
                "filename": name,
                "title": title,
                "language": detect_language(name, code.encode("utf-8"))["language"],
                "line_count": len(code.splitlines()),
                "code": code,
            })
    return {"status": "success", "samples": samples}


@router.post("/samples/seed-workspace")
def seed_sample_workspace(user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    existing_names = {
        s.filename
        for s in db.query(models.ScanSession).filter(models.ScanSession.user_id == user.user_id).all()
    }
    created_scans = []
    for name, _, path in [
        ("vulnerable_app.py", "Python Auth & SQLi Sample", SAMPLE_DIR / "vulnerable_app.py"),
        ("payment-gateway-service.js", "Node.js Payment Gateway Sample", ROOT_DIR / "payment-gateway-service.js"),
        ("sql_statements.py", "SQLAlchemy Injection Corpus", SAMPLE_DIR / "sql_statements.py"),
    ]:
        if name in existing_names or not path.exists():
            continue
        res = _ingest_code(db, user, name, path.read_bytes())
        created_scans.append(res)
        alerts = (
            db.query(models.Alert)
            .filter(models.Alert.scan_id == res["scan_id"], models.Alert.user_id == user.user_id)
            .order_by(models.Alert.alert_id.asc())
            .limit(2)
            .all()
        )
        for alert in alerts:
            patch = patch_service.generate_patch_for_alert(db, alert.alert_id)
            if patch:
                patch_service.validate_patch_sandbox(db, patch.patch_id)
    cache_memory.invalidate_prefix(f"queue:u{user.user_id}:")
    return {"status": "success", "seeded_count": len(created_scans), "scans": created_scans}


@router.get("/workspace/overview")
def get_workspace_overview(user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scans = (
        db.query(models.ScanSession)
        .filter(models.ScanSession.user_id == user.user_id)
        .order_by(models.ScanSession.updated_at.desc(), models.ScanSession.scan_id.desc())
        .all()
    )
    scan_by_id = {s.scan_id: s for s in scans}
    for s in scans:
        ml_service.run_intelligence_pipeline(db, scan_id=s.scan_id)

    results = (
        db.query(models.Alert, models.RiskAssessment)
        .join(models.RiskAssessment)
        .filter(models.Alert.user_id == user.user_id)
        .order_by(models.RiskAssessment.priority_score.desc(), models.Alert.alert_id.desc())
        .all()
    )

    alert_ids = [a.alert_id for a, _ in results]
    cluster_rows = (
        db.query(models.AlertCluster)
        .filter(models.AlertCluster.representative_alert_id.in_(alert_ids))
        .all()
        if alert_ids
        else []
    )
    siblings_by_rep: dict[int, int] = {}
    for row in cluster_rows:
        if row.status == "Clustered_Sibling":
            siblings_by_rep[row.representative_alert_id] = siblings_by_rep.get(row.representative_alert_id, 0) + 1

    findings = []
    duplicates_grouped = 0
    patches_ready = 0
    waiting_for_review = 0
    approved_count = 0

    for alert, risk in results:
        scan = scan_by_id.get(alert.scan_id)
        if not scan:
            continue
        patch = (
            db.query(models.PatchCandidate)
            .filter(models.PatchCandidate.alert_id == alert.alert_id)
            .order_by(models.PatchCandidate.patch_id.desc())
            .first()
        )
        validation = (
            db.query(models.ValidationRun)
            .filter(models.ValidationRun.patch_id == patch.patch_id)
            .order_by(models.ValidationRun.run_id.desc())
            .first()
            if patch
            else None
        )
        cluster = db.query(models.AlertCluster).filter(models.AlertCluster.representative_alert_id == alert.alert_id).first()
        cluster_status = cluster.status if cluster else "Primary_Vector"
        if cluster_status == "Clustered_Sibling":
            duplicates_grouped += 1
        if patch and patch.status in ("Validated_Ready_For_Review", "Approved_By_Human"):
            patches_ready += 1
        if patch and patch.status == "Approved_By_Human":
            approved_count += 1
        if not patch or patch.status not in ("Approved_By_Human", "Rejected_By_Human"):
            waiting_for_review += 1

        findings.append({
            "alert_id": alert.alert_id,
            "scan_id": alert.scan_id,
            "finding_code": f"SEC-{alert.alert_id:04d}",
            "scanner": alert.scanner,
            "rule_id": alert.rule_id,
            "cwe": alert.cwe,
            "repository": scan.filename,
            "file_path": scan.filename,
            "language": scan.language,
            "line": alert.line,
            "severity": alert.raw_severity,
            "confidence": alert.confidence,
            "description": alert.description,
            "code_snippet": alert.code_snippet,
            "priority_score": risk.priority_score,
            "rationale": risk.explanation,
            "cluster_status": cluster_status,
            "duplicates_count": siblings_by_rep.get(alert.alert_id, 0),
            "created_at": alert.timestamp.isoformat() if alert.timestamp else None,
            "patch": {
                "patch_id": patch.patch_id,
                "diff": patch.diff,
                "status": patch.status,
                "generation_method": patch.generation_method,
                "explanation": patch.explanation,
                "lint_result": validation.lint_result if validation else None,
            } if patch else None,
        })

    total_signals = len(findings)
    prioritized_findings = max(0, total_signals - duplicates_grouped) if total_signals else 0
    return {
        "status": "success",
        "summary": {
            "prioritized_findings": prioritized_findings,
            "total_signals": total_signals,
            "duplicates_grouped": duplicates_grouped,
            "patches_ready": patches_ready,
            "waiting_for_review": waiting_for_review,
            "approved_count": approved_count,
            "repositories_count": len(scans),
        },
        "repositories": [
            {
                "scan_id": s.scan_id,
                "filename": s.filename,
                "language": s.language,
                "alerts_count": s.alerts_count,
                "fixed_count": s.fixed_count,
                "security_score": s.security_score,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in scans
        ],
        "findings": findings,
    }


@router.post("/scan/upload")
async def upload_and_scan_file(
    file: UploadFile = File(...),
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    return _ingest_code(db, user, file.filename or "uploaded_code.txt", await file.read(MAX_UPLOAD_BYTES + 1))


@router.post("/scan/snippet")
def scan_code_snippet(
    payload: schemas.SnippetScanRequest,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    return _ingest_code(db, user, payload.filename, payload.code.encode("utf-8"))


@router.get("/scans")
def list_user_scans(user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scans = db.query(models.ScanSession).filter(models.ScanSession.user_id == user.user_id).order_by(models.ScanSession.created_at.desc()).all()
    return {
        "status": "success",
        "scans": [
            {
                "scan_id": s.scan_id, "filename": s.filename, "language": s.language,
                "file_hash": s.file_hash[:12], "line_count": s.line_count, "byte_size": s.byte_size,
                "security_score": s.security_score, "alerts_count": s.alerts_count, "fixed_count": s.fixed_count,
                "scanner_used": s.scanner_used, "cache_hit": s.cache_hit, "cloud_offloaded": s.cloud_offloaded,
                "cloud_artifact_key": s.cloud_artifact_key, "status": s.status,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in scans
        ],
    }


@router.post("/scans/{scan_id}/activate")
def activate_scan(scan_id: int, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="Scan session not found.")
    scan.updated_at = datetime.now(timezone.utc)
    db.commit()
    _get_or_create_scan_files(db, scan)
    return {"status": "success", "scan_id": scan.scan_id}


@router.delete("/scans/{scan_id}")
def delete_scan(scan_id: int, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="Scan session not found.")

    alert_ids = [a.alert_id for a in db.query(models.Alert).filter(models.Alert.scan_id == scan_id).all()]
    if alert_ids:
        patch_ids = [p.patch_id for p in db.query(models.PatchCandidate).filter(models.PatchCandidate.alert_id.in_(alert_ids)).all()]
        if patch_ids:
            db.query(models.ReviewDecision).filter(models.ReviewDecision.patch_id.in_(patch_ids)).delete(synchronize_session=False)
            db.query(models.ValidationRun).filter(models.ValidationRun.patch_id.in_(patch_ids)).delete(synchronize_session=False)
            db.query(models.PatchCandidate).filter(models.PatchCandidate.patch_id.in_(patch_ids)).delete(synchronize_session=False)
        db.query(models.RiskAssessment).filter(models.RiskAssessment.alert_id.in_(alert_ids)).delete(synchronize_session=False)
        db.query(models.AlertCluster).filter(models.AlertCluster.representative_alert_id.in_(alert_ids)).delete(synchronize_session=False)
        db.query(models.Alert).filter(models.Alert.alert_id.in_(alert_ids)).delete(synchronize_session=False)

    db.query(models.CloudArtifact).filter(models.CloudArtifact.scan_id == scan_id).delete(synchronize_session=False)
    db.query(models.AuditLog).filter(models.AuditLog.scan_id == scan_id).delete(synchronize_session=False)
    cleanup_local_ephemeral_file(scan.file_path)
    if scan.file_path:
        cleanup_local_ephemeral_file(str(UPLOAD_DIR / f"fixed_{os.path.basename(scan.file_path)}"))
    db.delete(scan)
    db.commit()
    cache_memory.invalidate_prefix(f"queue:u{user.user_id}:")
    return {"status": "deleted", "scan_id": scan_id}


@router.delete("/alerts/reset")
def reset_active_scan(scan_id: Optional[int] = None, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    return delete_scan(scan.scan_id, user=user, db=db) if scan else {"status": "cleared"}


@router.get("/alerts/queue")
def get_alert_queue(scan_id: Optional[int] = None, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    if not scan:
        return {"status": "success", "scan": None, "queue": [], "cache_hit": False}

    ml_service.run_intelligence_pipeline(db, scan_id=scan.scan_id)
    results = (
        db.query(models.Alert, models.RiskAssessment)
        .join(models.RiskAssessment)
        .filter(models.Alert.scan_id == scan.scan_id, models.Alert.user_id == user.user_id)
        .order_by(models.RiskAssessment.priority_score.desc(), models.Alert.line.asc())
        .all()
    )

    queue = []
    for alert, risk in results:
        patch = db.query(models.PatchCandidate).filter(models.PatchCandidate.alert_id == alert.alert_id).order_by(models.PatchCandidate.patch_id.desc()).first()
        validation = db.query(models.ValidationRun).filter(models.ValidationRun.patch_id == patch.patch_id).order_by(models.ValidationRun.run_id.desc()).first() if patch else None
        cluster = db.query(models.AlertCluster).filter(models.AlertCluster.representative_alert_id == alert.alert_id).first()
        queue.append({
            "alert_id": alert.alert_id, "scan_id": alert.scan_id, "scanner": alert.scanner,
            "rule_id": alert.rule_id, "cwe": alert.cwe, "file_path": scan.filename, "line": alert.line,
            "severity": alert.raw_severity, "confidence": alert.confidence, "description": alert.description,
            "code_snippet": alert.code_snippet, "priority_score": risk.priority_score,
            "rationale": risk.explanation, "cluster_status": cluster.status if cluster else "Unique",
            "patch": {
                "patch_id": patch.patch_id, "diff": patch.diff, "status": patch.status,
                "generation_method": patch.generation_method, "explanation": patch.explanation,
                "lint_result": validation.lint_result if validation else None,
            } if patch else None,
        })

    payload = {
        "status": "success",
        "scan": {
            "scan_id": scan.scan_id, "filename": scan.filename, "language": scan.language,
            "line_count": scan.line_count, "byte_size": scan.byte_size, "security_score": scan.security_score,
            "alerts_count": scan.alerts_count, "fixed_count": scan.fixed_count, "scanner_used": scan.scanner_used,
            "cache_hit": scan.cache_hit, "cloud_offloaded": scan.cloud_offloaded, "cloud_artifact_key": scan.cloud_artifact_key,
        },
        "queue": queue,
    }
    return {**payload, "cache_hit": False}


@router.post("/patches/generate")
def api_generate_patch(alert_id: int, force: bool = False, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    alert = db.query(models.Alert).filter(models.Alert.alert_id == alert_id, models.Alert.user_id == user.user_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found.")
    scan = db.query(models.ScanSession).filter(models.ScanSession.scan_id == alert.scan_id).first()
    if scan:
        _get_or_create_scan_files(db, scan)

    patch = patch_service.generate_patch_for_alert(db, alert_id, force_refresh=force)
    if not patch:
        raise HTTPException(status_code=404, detail="Could not generate patch.")
    cache_memory.invalidate_prefix(f"queue:u{user.user_id}:")
    db.add(models.AuditLog(user_id=user.user_id, scan_id=alert.scan_id, action="PATCH_GENERATED", category="AI_PATCH", details=f"Generated {patch.generation_method} patch for Alert #{alert_id}."))
    db.commit()
    return {"status": "success", "patch_id": patch.patch_id, "diff": patch.diff, "patch_status": patch.status, "generation_method": patch.generation_method, "explanation": patch.explanation}


@router.post("/patches/validate")
def api_validate_patch(patch_id: int, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    patch = db.query(models.PatchCandidate).filter(models.PatchCandidate.patch_id == patch_id).first()
    if not patch:
        raise HTTPException(status_code=404, detail="Patch not found.")
    if not db.query(models.Alert).filter(models.Alert.alert_id == patch.alert_id, models.Alert.user_id == user.user_id).first():
        raise HTTPException(status_code=403, detail="Unauthorized.")
    val, updated = patch_service.validate_patch_sandbox(db, patch_id)
    cache_memory.invalidate_prefix(f"queue:u{user.user_id}:")
    return {"status": "success", "patch_id": updated.patch_id, "lint_result": val.lint_result, "final_status": updated.status}


@router.post("/patches/custom")
def api_custom_patch(payload: schemas.CustomPatchRequest, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    alert = db.query(models.Alert).filter(models.Alert.alert_id == payload.alert_id, models.Alert.user_id == user.user_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found.")
    orig = patch_service._read_alert_line(alert)
    diff = f"- {orig}\n" + "\n".join(f"+ {line}" for line in payload.replacement_code.splitlines())
    patch = models.PatchCandidate(
        alert_id=alert.alert_id, diff=diff,
        context_hash=hashlib.sha256(f"{alert.file_path}:{alert.line}:custom".encode()).hexdigest(),
        generation_method="Analyst_Custom_Edit", confidence="HIGH", status="Pending_Validation",
        explanation=payload.explanation or "Custom analyst patch.",
    )
    db.add(patch)
    db.commit()
    db.refresh(patch)
    val, updated = patch_service.validate_patch_sandbox(db, patch.patch_id)
    cache_memory.invalidate_prefix(f"queue:u{user.user_id}:")
    return {
        "status": "success",
        "patch": {
            "patch_id": updated.patch_id, "diff": updated.diff, "lint_result": val.lint_result,
            "status": updated.status, "generation_method": updated.generation_method, "explanation": updated.explanation,
        },
    }


@router.post("/patches/fix-all")
def api_fix_all_alerts(scan_id: Optional[int] = None, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="No active scan found.")
    _get_or_create_scan_files(db, scan)

    patches_map = {}
    batch = patch_service.generate_and_validate_all_alerts(db, scan_id=scan.scan_id, user_id=user.user_id)
    for alert, patch, validation in batch:
        if patch.status == "Validated_Ready_For_Review":
            _apply_patch_and_sync(db, scan, alert, patch)
            patch.status = "Approved_By_Human"
            db.add(models.ReviewDecision(patch_id=patch.patch_id, reviewer_role=user.role, decision="APPROVE_ALL"))
        patches_map[str(alert.alert_id)] = {
            "patch_id": patch.patch_id, "diff": patch.diff, "lint_result": validation.lint_result,
            "status": patch.status, "generation_method": patch.generation_method, "explanation": patch.explanation,
        }
    db.commit()
    _refresh_scan_metrics(db, scan)
    db.add(models.AuditLog(user_id=user.user_id, scan_id=scan.scan_id, action="FIX_ALL_APPLIED", category="AI_PATCH", details=f"Remediated {len(batch)} alerts."))
    db.commit()
    return {"status": "success", "patches": patches_map, "security_score": scan.security_score}


@router.post("/reviews/decision")
def api_review_decision(patch_id: int, decision: str, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    norm = decision.strip().lower()
    if norm not in {"approve", "reject"}:
        raise HTTPException(status_code=400, detail="Decision must be 'approve' or 'reject'.")
    patch = db.query(models.PatchCandidate).filter(models.PatchCandidate.patch_id == patch_id).first()
    if not patch:
        raise HTTPException(status_code=404, detail="Patch not found.")
    alert = db.query(models.Alert).filter(models.Alert.alert_id == patch.alert_id, models.Alert.user_id == user.user_id).first()
    if not alert:
        raise HTTPException(status_code=403, detail="Unauthorized.")
    scan = db.query(models.ScanSession).filter(models.ScanSession.scan_id == alert.scan_id).first()
    if not scan:
        raise HTTPException(status_code=404, detail="Scan session not found.")

    if norm == "approve":
        if patch.status == "Validation_Failed":
            raise HTTPException(status_code=422, detail="Patch failed validation.")
        if patch.status not in {"Validated_Ready_For_Review", "Approved_By_Human"}:
            raise HTTPException(status_code=409, detail="Validate patch first.")
        _apply_patch_and_sync(db, scan, alert, patch)
        patch.status = "Approved_By_Human"
    else:
        patch.status = "Rejected_By_Human"

    db.add(models.ReviewDecision(patch_id=patch.patch_id, reviewer_role=user.role, decision=norm.upper()))
    db.commit()
    _refresh_scan_metrics(db, scan)
    return {"status": "success", "patch_id": patch.patch_id, "final_status": patch.status, "security_score": scan.security_score}


@router.get("/files/compare")
def compare_files(scan_id: Optional[int] = None, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    if not scan:
        return {"filename": "", "original_code": "", "fixed_code": "", "language": "Source code"}
    orig_path, fixed_path = _get_or_create_scan_files(db, scan)
    return {
        "scan_id": scan.scan_id,
        "filename": scan.filename,
        "original_code": Path(orig_path).read_text(encoding="utf-8", errors="replace"),
        "fixed_code": Path(fixed_path).read_text(encoding="utf-8", errors="replace"),
        "language": scan.language or "Unknown",
    }


@router.get("/files/download")
def download_latest_fixed_file(scan_id: Optional[int] = None, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="No scanned file found.")
    _, fixed_file_path = _get_or_create_scan_files(db, scan)
    return FileResponse(path=fixed_file_path, filename=f"fixed_{scan.filename}", media_type=get_mime_type(scan.filename))


@router.get("/files/export")
def export_security_report(format: str = Query("json", pattern="^(json|sarif|markdown)$"), scan_id: Optional[int] = None, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="No active scan found.")
    alerts = db.query(models.Alert).filter(models.Alert.scan_id == scan.scan_id).order_by(models.Alert.line.asc()).all()

    if format == "sarif":
        sarif = {
            "$schema": "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
            "version": "2.1.0",
            "runs": [{
                "tool": {"driver": {"name": "Aura DevSecOps AI Engine", "version": "2.0.0"}},
                "results": [{
                    "ruleId": a.rule_id,
                    "level": "error" if a.raw_severity in ("CRITICAL", "HIGH") else "warning",
                    "message": {"text": a.description or a.rule_id},
                    "locations": [{"physicalLocation": {"artifactLocation": {"uri": scan.filename}, "region": {"startLine": a.line}}}],
                } for a in alerts],
            }],
        }
        body = json.dumps(sarif, indent=2)
        store_cloud_artifact(db, user.user_id, scan.scan_id, "sarif_report", f"{scan.filename}.sarif.json", body)
        return PlainTextResponse(body, media_type="application/json")

    if format == "markdown":
        lines = [f"# Aura Security Audit — `{scan.filename}`", "", f"- Score: **{scan.security_score}/100**", f"- Findings: **{scan.fixed_count}/{scan.alerts_count} fixed**", ""]
        lines.extend(f"- **Line {a.line}** `{a.rule_id}` ({a.cwe} · {a.raw_severity}): {a.description or ''}" for a in alerts)
        return PlainTextResponse("\n".join(lines), media_type="text/markdown")

    return {
        "engine": "Aura DevSecOps AI Engine", "scan_id": scan.scan_id, "filename": scan.filename,
        "language": scan.language, "security_score": scan.security_score,
        "alerts": [{"alert_id": a.alert_id, "rule_id": a.rule_id, "cwe": a.cwe, "severity": a.raw_severity, "line": a.line, "description": a.description} for a in alerts],
    }


@router.get("/model/rules")
def list_trained_model_rules(
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    rules = (
        db.query(models.CustomSecurityRule)
        .filter(
            (models.CustomSecurityRule.user_id == user.user_id)
            | (models.CustomSecurityRule.user_id.is_(None))
        )
        .order_by(models.CustomSecurityRule.custom_rule_id.desc())
        .all()
    )
    return {
        "status": "success",
        "rules": [
            {
                "custom_rule_id": r.custom_rule_id,
                "rule_name": r.rule_name,
                "cwe": r.cwe,
                "severity": r.severity,
                "language": r.language,
                "pattern": r.pattern,
                "replacement_code": r.replacement_code,
                "description": r.description,
                "hit_count": r.hit_count or 0,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rules
        ],
    }


@router.post("/model/train")
def train_dynamic_model_rule(
    payload: schemas.ModelTrainRuleRequest,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    clean_name = payload.rule_name.strip().upper().replace(" ", "_")
    rule = (
        db.query(models.CustomSecurityRule)
        .filter(
            models.CustomSecurityRule.user_id == user.user_id,
            models.CustomSecurityRule.rule_name == clean_name,
        )
        .first()
    )
    if rule:
        rule.cwe = payload.cwe.strip().upper()
        rule.severity = payload.severity.strip().upper()
        rule.language = payload.language.strip().lower()
        rule.pattern = payload.pattern
        rule.replacement_code = payload.replacement_code
        rule.description = payload.description or f"User-trained rule {clean_name}"
    else:
        rule = models.CustomSecurityRule(
            user_id=user.user_id,
            rule_name=clean_name,
            cwe=payload.cwe.strip().upper(),
            severity=payload.severity.strip().upper(),
            language=payload.language.strip().lower(),
            pattern=payload.pattern,
            replacement_code=payload.replacement_code,
            description=payload.description or f"User-trained rule {clean_name}",
        )
        db.add(rule)

    db.commit()
    db.refresh(rule)

    try:
        assistant_service.train_knowledge(
            db,
            topic=f"Trained Rule: {rule.rule_name} ({rule.cwe})",
            content=(
                f"Pattern: {rule.pattern}\n"
                f"Language: {rule.language} | Severity: {rule.severity}\n"
                f"Secure replacement:\n{rule.replacement_code}\n"
                f"{rule.description or ''}"
            ),
            tags=f"trained-rule,{rule.cwe},{rule.language}",
            user_id=user.user_id,
        )
    except Exception:
        pass

    db.add(
        models.AuditLog(
            user_id=user.user_id,
            action="MODEL_RULE_TRAINED",
            category="MODEL_TRAINING",
            details=f"Trained dynamic rule {rule.rule_name} ({rule.cwe}) for {rule.language}.",
        )
    )
    db.commit()

    return {
        "status": "success",
        "rule": {
            "custom_rule_id": rule.custom_rule_id,
            "rule_name": rule.rule_name,
            "cwe": rule.cwe,
            "severity": rule.severity,
            "language": rule.language,
            "pattern": rule.pattern,
            "replacement_code": rule.replacement_code,
            "description": rule.description,
            "hit_count": rule.hit_count or 0,
            "created_at": rule.created_at.isoformat() if rule.created_at else None,
        },
    }


@router.delete("/model/rules/{custom_rule_id}")
def delete_trained_model_rule(
    custom_rule_id: int,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    rule = (
        db.query(models.CustomSecurityRule)
        .filter(
            models.CustomSecurityRule.custom_rule_id == custom_rule_id,
            models.CustomSecurityRule.user_id == user.user_id,
        )
        .first()
    )
    if not rule:
        raise HTTPException(status_code=404, detail="Trained rule not found.")
    rule_name = rule.rule_name
    db.delete(rule)
    db.add(
        models.AuditLog(
            user_id=user.user_id,
            action="MODEL_RULE_DELETED",
            category="MODEL_TRAINING",
            details=f"Deleted trained rule {rule_name}.",
        )
    )
    db.commit()
    return {"status": "success", "deleted_id": custom_rule_id}
