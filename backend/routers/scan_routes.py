# backend/routers/scan_routes.py
import hashlib
import json
import os
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import PlainTextResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

import assistant_service
import auth_service
import models
import patch_service
import models as schemas
from database import (
    get_account_cloud_stats,
    get_db,
    get_scan_source_text,
    get_storage_backend_info,
    read_cloud_artifact_text,
    store_cloud_artifact,
)
from engine_utils import (
    cache_memory,
    calculate_security_score,
    detect_language,
    get_mime_type,
    is_llm_configured,
    run_intelligence_pipeline,
)
from scanner_service import scan_bytes

router = APIRouter(tags=["scans"])

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
SAMPLE_DIR = Path(__file__).resolve().parent.parent / "uploads"

ALLOWED_CODE_EXTENSIONS = {
    ".py", ".pyw", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx",
    ".java", ".c", ".h", ".cpp", ".cc", ".cxx", ".hpp", ".cs",
    ".go", ".rb", ".php", ".rs", ".sql", ".html", ".htm", ".css",
    ".vue", ".svelte", ".sh", ".bash", ".ps1", ".json", ".yaml",
    ".yml", ".xml", ".md",
}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def _iso_utc(dt: Optional[datetime]) -> Optional[str]:
    if not dt:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


def _resolve_active_scan(db: Session, user: models.User, scan_id: Optional[int] = None) -> Optional[models.ScanSession]:
    q = db.query(models.ScanSession).filter(models.ScanSession.user_id == user.user_id)
    if scan_id is not None:
        return q.filter(models.ScanSession.scan_id == scan_id).first()
    return q.order_by(models.ScanSession.updated_at.desc(), models.ScanSession.scan_id.desc()).first()


def _apply_patch_and_sync(db: Session, scan: models.ScanSession, alert: models.Alert, patch: models.PatchCandidate):
    current_text = get_scan_source_text(db, scan.user_id, scan.scan_id, "fixed_source")
    if current_text is None:
        raise HTTPException(status_code=404, detail="Source artifact not found in Firebase.")

    diff_lines = (patch.diff or "").splitlines()
    new_lines = [line[2:] for line in diff_lines if line.startswith("+ ")]
    orig_lines = [line[2:] for line in diff_lines if line.startswith("- ")]
    if not new_lines:
        raise HTTPException(status_code=422, detail="Patch has no replacement code.")

    line_no = alert.line or 1
    lines = current_text.splitlines()
    # Adjust line target if earlier approved patches shifted line offsets slightly
    if orig_lines and lines:
        expected = orig_lines[0].strip()
        if expected and (line_no < 1 or line_no > len(lines) or lines[line_no - 1].strip() != expected):
            for offset in range(1, 20):
                for probe in (line_no - offset, line_no + offset):
                    if 1 <= probe <= len(lines) and lines[probe - 1].strip() == expected:
                        line_no = probe
                        break
                else:
                    continue
                break

    if (scan.language or "").lower() == "python":
        sql_vars = set()
        if "CWE-89" in (alert.cwe or "").upper():
            import re as _re
            m_var = _re.match(r"^\s*([A-Za-z_][A-Za-z0-9_.]*)\s*=\s*\(", "\n".join(new_lines))
            if m_var:
                sql_vars.add(m_var.group(1))
        fixed_text, err = patch_service._apply_lines_and_verify_python(
            current_text, {line_no: new_lines}, sql_tuple_vars=sql_vars
        )
        if err:
            raise HTTPException(status_code=422, detail=f"Patch failed full-file Python AST verification: {err}")
    else:
        raw_lines = current_text.splitlines(keepends=True)
        line_index = max(0, line_no - 1)
        if line_index >= len(raw_lines):
            raise HTTPException(status_code=422, detail="Original source line no longer exists.")
        file_line = raw_lines[line_index]
        indent = file_line[: len(file_line) - len(file_line.lstrip())]
        newline = "\r\n" if "\r\n" in file_line else "\n"
        raw_lines[line_index : line_index + 1] = [
            (line if line.startswith((" ", "\t")) else (indent + line if line.strip() else "")) + newline
            for line in new_lines
        ]
        fixed_text = "".join(raw_lines)

    store_cloud_artifact(
        db,
        scan.user_id,
        scan.scan_id,
        "fixed_source",
        f"fixed_{scan.filename}",
        fixed_text,
        replace_scan_type=True,
    )


def _refresh_scan_metrics(db: Session, scan: models.ScanSession, commit: bool = True):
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
    scan.security_score = calculate_security_score(alerts, approved_ids)
    if commit:
        db.commit()
    else:
        db.flush()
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

    custom_rules = (
        db.query(models.CustomSecurityRule)
        .filter(
            (models.CustomSecurityRule.user_id == user.user_id)
            | (models.CustomSecurityRule.user_id.is_(None))
        )
        .all()
    )
    language, findings, cache_hit = scan_bytes(content_bytes, safe_name, custom_rules=custom_rules)
    scanner_names = sorted({f["scanner"] for f in findings if f["rule_id"] != "SCANNER_UNAVAILABLE"}) or ["AuraSAST"]
    line_count = len(content_bytes.decode("utf-8", errors="replace").splitlines())

    scan = models.ScanSession(
        user_id=user.user_id,
        filename=safe_name,
        language=language.get("language", "Unknown"),
        file_hash=hashlib.sha256(content_bytes).hexdigest(),
        file_path=f"firebase://{user.user_id}/{safe_name}",
        line_count=line_count,
        byte_size=len(content_bytes),
        alerts_count=len(findings),
        scanner_used=" + ".join(scanner_names),
        cache_hit=cache_hit,
        cloud_offloaded=True,
    )
    db.add(scan)
    db.flush()

    firebase_ref = f"firebase://{user.user_id}/{scan.scan_id}/{safe_name}"
    scan.file_path = firebase_ref
    raw_artifact = store_cloud_artifact(db, user.user_id, scan.scan_id, "raw_source", safe_name, content_bytes, commit=False)
    store_cloud_artifact(db, user.user_id, scan.scan_id, "fixed_source", f"fixed_{safe_name}", content_bytes, commit=False)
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
                file_path=firebase_ref,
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
    db.flush()

    run_intelligence_pipeline(db, scan_id=scan.scan_id, commit=False)
    _refresh_scan_metrics(db, scan, commit=False)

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
    if scans:
        missing_risk = (
            db.query(models.Alert.scan_id)
            .outerjoin(models.RiskAssessment)
            .filter(models.Alert.user_id == user.user_id, models.RiskAssessment.alert_id.is_(None))
            .distinct()
            .all()
        )
        for (missing_scan_id,) in missing_risk:
            if missing_scan_id in scan_by_id:
                run_intelligence_pipeline(db, scan_id=missing_scan_id)

    results = (
        db.query(models.Alert, models.RiskAssessment)
        .join(models.RiskAssessment)
        .filter(models.Alert.user_id == user.user_id)
        .order_by(models.RiskAssessment.priority_score.desc(), models.Alert.alert_id.desc())
        .all()
    )

    alert_ids = [a.alert_id for a, _ in results if a.scan_id in scan_by_id]
    cluster_rows = (
        db.query(models.AlertCluster)
        .filter(models.AlertCluster.representative_alert_id.in_(alert_ids))
        .order_by(models.AlertCluster.cluster_id.asc())
        .all()
        if alert_ids
        else []
    )
    siblings_by_rep: dict[int, int] = {}
    for row in cluster_rows:
        if row.status == "Clustered_Sibling":
            siblings_by_rep[row.representative_alert_id] = siblings_by_rep.get(row.representative_alert_id, 0) + 1

    # Bulk-load latest PatchCandidate & ValidationRun to avoid N+1 query overhead
    latest_patch_by_alert: dict[int, models.PatchCandidate] = {}
    if alert_ids:
        all_patches = (
            db.query(models.PatchCandidate)
            .filter(models.PatchCandidate.alert_id.in_(alert_ids))
            .order_by(models.PatchCandidate.patch_id.asc())
            .all()
        )
        for p in all_patches:
            latest_patch_by_alert[p.alert_id] = p

    patch_ids = [p.patch_id for p in latest_patch_by_alert.values()]
    latest_val_by_patch: dict[int, models.ValidationRun] = {}
    if patch_ids:
        all_vals = (
            db.query(models.ValidationRun)
            .filter(models.ValidationRun.patch_id.in_(patch_ids))
            .order_by(models.ValidationRun.run_id.asc())
            .all()
        )
        for v in all_vals:
            latest_val_by_patch[v.patch_id] = v

    findings = []
    patches_ready = 0
    waiting_for_review = 0
    approved_count = 0

    for alert, risk in results:
        scan = scan_by_id.get(alert.scan_id)
        if not scan:
            continue
        patch = latest_patch_by_alert.get(alert.alert_id)
        validation = latest_val_by_patch.get(patch.patch_id) if patch else None
        dup_count = siblings_by_rep.get(alert.alert_id, 0)
        cluster_status = "Primary_Vector" if dup_count > 0 or alert.alert_id in siblings_by_rep else "Primary_Vector"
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
            "duplicates_count": dup_count,
            "created_at": _iso_utc(alert.timestamp),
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
    duplicates_grouped = sum(siblings_by_rep.values())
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
                "created_at": _iso_utc(s.created_at),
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
                "created_at": _iso_utc(s.created_at),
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
    return {"status": "success", "scan_id": scan.scan_id}


@router.delete("/scans/{scan_id}")
def delete_scan(scan_id: int, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="Scan session not found.")

    # Use ORM db.delete() so SQLAlchemy after_flush deletes every child document in Firestore too
    alerts = db.query(models.Alert).filter(models.Alert.scan_id == scan_id).all()
    alert_ids = [a.alert_id for a in alerts]
    if alert_ids:
        patches = db.query(models.PatchCandidate).filter(models.PatchCandidate.alert_id.in_(alert_ids)).all()
        patch_ids = [p.patch_id for p in patches]
        if patch_ids:
            for obj in db.query(models.ReviewDecision).filter(models.ReviewDecision.patch_id.in_(patch_ids)).all():
                db.delete(obj)
            for obj in db.query(models.ValidationRun).filter(models.ValidationRun.patch_id.in_(patch_ids)).all():
                db.delete(obj)
            for obj in patches:
                db.delete(obj)
        for obj in db.query(models.RiskAssessment).filter(models.RiskAssessment.alert_id.in_(alert_ids)).all():
            db.delete(obj)
        for obj in db.query(models.AlertCluster).filter(models.AlertCluster.representative_alert_id.in_(alert_ids)).all():
            db.delete(obj)
        for obj in alerts:
            db.delete(obj)

    for obj in db.query(models.CloudArtifact).filter(models.CloudArtifact.scan_id == scan_id).all():
        db.delete(obj)
    for obj in db.query(models.AuditLog).filter(models.AuditLog.scan_id == scan_id).all():
        db.delete(obj)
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

    missing_risk = (
        db.query(models.Alert.alert_id)
        .outerjoin(models.RiskAssessment)
        .filter(models.Alert.scan_id == scan.scan_id, models.RiskAssessment.alert_id.is_(None))
        .first()
    )
    if missing_risk:
        run_intelligence_pipeline(db, scan_id=scan.scan_id)

    results = (
        db.query(models.Alert, models.RiskAssessment)
        .join(models.RiskAssessment)
        .filter(models.Alert.scan_id == scan.scan_id, models.Alert.user_id == user.user_id)
        .order_by(models.RiskAssessment.priority_score.desc(), models.Alert.line.asc())
        .all()
    )

    alert_ids = [a.alert_id for a, _ in results]
    latest_patch_by_alert: dict[int, models.PatchCandidate] = {}
    if alert_ids:
        for p in (
            db.query(models.PatchCandidate)
            .filter(models.PatchCandidate.alert_id.in_(alert_ids))
            .order_by(models.PatchCandidate.patch_id.asc())
            .all()
        ):
            latest_patch_by_alert[p.alert_id] = p

    patch_ids = [p.patch_id for p in latest_patch_by_alert.values()]
    latest_val_by_patch: dict[int, models.ValidationRun] = {}
    if patch_ids:
        for v in (
            db.query(models.ValidationRun)
            .filter(models.ValidationRun.patch_id.in_(patch_ids))
            .order_by(models.ValidationRun.run_id.asc())
            .all()
        ):
            latest_val_by_patch[v.patch_id] = v

    cluster_by_rep: dict[int, str] = {}
    if alert_ids:
        for c in (
            db.query(models.AlertCluster)
            .filter(models.AlertCluster.representative_alert_id.in_(alert_ids))
            .order_by(models.AlertCluster.cluster_id.asc())
            .all()
        ):
            cluster_by_rep.setdefault(c.representative_alert_id, c.status)

    queue = []
    for alert, risk in results:
        patch = latest_patch_by_alert.get(alert.alert_id)
        validation = latest_val_by_patch.get(patch.patch_id) if patch else None
        queue.append({
            "alert_id": alert.alert_id, "scan_id": alert.scan_id, "scanner": alert.scanner,
            "rule_id": alert.rule_id, "cwe": alert.cwe, "file_path": scan.filename, "line": alert.line,
            "severity": alert.raw_severity, "confidence": alert.confidence, "description": alert.description,
            "code_snippet": alert.code_snippet, "priority_score": risk.priority_score,
            "rationale": risk.explanation, "cluster_status": cluster_by_rep.get(alert.alert_id, "Unique"),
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
    orig = patch_service._read_alert_line(alert, db=db)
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

    patches_map = {}
    batch = patch_service.generate_and_validate_all_alerts(db, scan_id=scan.scan_id, user_id=user.user_id)
    for alert, patch, validation in batch:
        if patch.status == "Validated_Ready_For_Review":
            patch.status = "Approved_By_Human"
            db.add(models.ReviewDecision(patch_id=patch.patch_id, reviewer_role=user.role, decision="APPROVE_ALL"))
        patches_map[str(alert.alert_id)] = {
            "patch_id": patch.patch_id, "diff": patch.diff, "lint_result": validation.lint_result,
            "status": patch.status, "generation_method": patch.generation_method, "explanation": patch.explanation,
        }
    db.add(models.AuditLog(user_id=user.user_id, scan_id=scan.scan_id, action="FIX_ALL_APPLIED", category="AI_PATCH", details=f"Remediated {len(batch)} alerts."))
    _refresh_scan_metrics(db, scan)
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
    orig_text = get_scan_source_text(db, user.user_id, scan.scan_id, "raw_source") or ""
    fixed_text = get_scan_source_text(db, user.user_id, scan.scan_id, "fixed_source") or orig_text
    return {
        "scan_id": scan.scan_id,
        "filename": scan.filename,
        "original_code": orig_text,
        "fixed_code": fixed_text,
        "language": scan.language or "Unknown",
    }


@router.get("/files/download")
def download_latest_fixed_file(scan_id: Optional[int] = None, user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    scan = _resolve_active_scan(db, user, scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="No scanned file found.")
    fixed_text = get_scan_source_text(db, user.user_id, scan.scan_id, "fixed_source")
    if fixed_text is None:
        raise HTTPException(status_code=404, detail="File not found in Firebase.")
    return PlainTextResponse(
        fixed_text,
        media_type=get_mime_type(scan.filename),
        headers={"Content-Disposition": f'attachment; filename="fixed_{scan.filename}"'},
    )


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
    storage_info = get_storage_backend_info()
    return {
        "status": "healthy" if db_ok else "degraded",
        "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        "checks": [
            {"id": "database", "name": "Firebase Database", "status": "pass" if db_ok else "fail", "detail": f"Provider: {storage_info['db_provider']} ({storage_info['environment']})"},
            {"id": "sast", "name": "SAST Scanners", "status": "pass", "detail": f"AuraSAST: ready · Bandit: {'ready' if shutil.which('bandit') else 'fallback'}"},
            {"id": "ai_patch", "name": "AI Patch Engine", "status": "pass" if is_llm_configured() else "warn", "detail": "Gemini SDK + deterministic CWE fallback" if is_llm_configured() else "Deterministic CWE fallback active"},
            {"id": "firebase_auth", "name": "Firebase Auth", "status": "pass" if auth_service.get_firebase_web_config().get("apiKey") else "warn", "detail": f"Project {auth_service.FIREBASE_PROJECT_ID}"},
            {"id": "google_oauth", "name": "Google Sign-In", "status": "pass" if (google_client_id or auth_service.get_firebase_web_config().get("apiKey")) else "warn", "detail": "Enabled via Firebase" if auth_service.get_firebase_web_config().get("apiKey") else "Configure Firebase or GOOGLE_CLIENT_ID"},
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
    scan.cloud_offloaded = True
    scan.status = "Cloud_Archived"
    db.add(models.AuditLog(user_id=user.user_id, scan_id=scan.scan_id, action="CLOUD_OFFLOAD", category="CLOUD", details=f"Synced {scan.filename} to Firebase."))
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
                "created_at": _iso_utc(l.created_at),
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


@router.post("/assistant/chat")
def assistant_chat(
    payload: schemas.AssistantChatRequest,
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    result = assistant_service.chat_with_assistant(
        db=db,
        message=payload.message,
        session_key=payload.session_key or "public",
        current_page=payload.current_page or "/",
        user=user,
    )
    return {"status": "success", **result}


@router.get("/assistant/history")
def assistant_history(
    session_key: str = "public",
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    effective_session = f"u{user.user_id}" if user else session_key
    rows = (
        db.query(models.AssistantMessage)
        .filter(models.AssistantMessage.session_key == effective_session)
        .order_by(models.AssistantMessage.msg_id.asc())
        .limit(60)
        .all()
    )
    return {
        "status": "success",
        "messages": [
            {
                "msg_id": r.msg_id,
                "role": r.role,
                "content": r.content,
                "sources": json.loads(r.sources_json) if r.sources_json else [],
                "feedback": r.feedback,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


@router.get("/assistant/knowledge")
def list_assistant_knowledge(
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    entries = assistant_service.list_knowledge(db, user_id=user.user_id if user else None)
    return {
        "status": "success",
        "entries": [
            {
                "entry_id": e.entry_id,
                "user_id": e.user_id,
                "title": e.title,
                "category": e.category,
                "content": e.content,
                "keywords": e.keywords,
                "source": e.source,
                "hit_count": e.hit_count,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in entries
        ],
    }


@router.post("/assistant/train")
def train_assistant_knowledge(
    payload: schemas.AssistantTrainRequest,
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    target_uid = user.user_id if (user and payload.scope != "global") else None
    entry = assistant_service.train_knowledge(
        db=db,
        title=payload.title,
        content=payload.content,
        category=payload.category or "Custom Knowledge",
        keywords=payload.keywords or "",
        user_id=target_uid,
        source="trained",
    )
    if user:
        db.add(models.AuditLog(user_id=user.user_id, action="ASSISTANT_TRAINED", category="AI_GUIDE", details=f"Trained AI on '{entry.title}'."))
        db.commit()
    return {
        "status": "success",
        "entry": {
            "entry_id": entry.entry_id,
            "title": entry.title,
            "category": entry.category,
            "content": entry.content,
            "source": entry.source,
            "hit_count": entry.hit_count,
        },
    }


@router.post("/assistant/feedback")
def submit_assistant_feedback(
    payload: schemas.AssistantFeedbackRequest,
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    msg = db.query(models.AssistantMessage).filter(models.AssistantMessage.msg_id == payload.msg_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Assistant message not found.")
    msg.feedback = payload.rating
    db.commit()

    learned_id = None
    if payload.correction and payload.correction.strip():
        prev_q = (
            db.query(models.AssistantMessage)
            .filter(
                models.AssistantMessage.session_key == msg.session_key,
                models.AssistantMessage.msg_id < msg.msg_id,
                models.AssistantMessage.role == "user",
            )
            .order_by(models.AssistantMessage.msg_id.desc())
            .first()
        )
        title = prev_q.content[:80] if prev_q else "User Feedback Correction"
        learned = assistant_service.train_knowledge(
            db=db,
            title=title,
            content=payload.correction.strip(),
            category="Feedback Learned",
            keywords=title,
            user_id=user.user_id if user else None,
            source="feedback",
        )
        learned_id = learned.entry_id
    return {"status": "success", "msg_id": msg.msg_id, "feedback": msg.feedback, "learned_entry_id": learned_id}


@router.delete("/assistant/knowledge/{entry_id}")
def delete_assistant_knowledge(
    entry_id: int,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    entry = db.query(models.KnowledgeEntry).filter(models.KnowledgeEntry.entry_id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Knowledge entry not found.")
    if entry.user_id is not None and entry.user_id != user.user_id:
        raise HTTPException(status_code=403, detail="Unauthorized.")
    db.delete(entry)
    db.commit()
    return {"status": "deleted", "entry_id": entry_id}
