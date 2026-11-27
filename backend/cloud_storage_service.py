# backend/cloud_storage_service.py
"""
Account-Partitioned Cloud Storage & Offloading Service.
Offloads unnecessary/heavy cold artifacts (raw source files, full fixed files,
SARIF reports, and historical archives) per user account using zlib compression
so local disk & hot cache memory stay lean.
Supports Supabase PostgreSQL storage / Supabase Storage REST if configured,
and falls back cleanly to compressed cloud-vault tables in the active DB.
"""
import base64
import hashlib
import os
import zlib
from typing import Dict, Any, Optional, List
from sqlalchemy.orm import Session

try:
    import models
    from database import ACTIVE_DB_PROVIDER
except ModuleNotFoundError:
    from backend import models
    from backend.database import ACTIVE_DB_PROVIDER


def _compress_payload(raw_bytes: bytes) -> bytes:
    return zlib.compress(raw_bytes, level=6)


def _decompress_payload(compressed_bytes: bytes) -> bytes:
    return zlib.decompress(compressed_bytes)


def _upload_to_supabase_storage_if_configured(cloud_key: str, payload_bytes: bytes) -> Optional[str]:
    """Optional Supabase Storage bucket upload when SUPABASE_URL + SUPABASE_SERVICE_KEY are present."""
    supabase_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    bucket = os.getenv("SUPABASE_BUCKET", "devsecops-artifacts").strip()
    if not supabase_url or not service_key:
        return None
    try:
        import requests
        url = f"{supabase_url}/storage/v1/object/{bucket}/{cloud_key}"
        headers = {
            "Authorization": f"Bearer {service_key}",
            "apikey": service_key,
            "Content-Type": "application/octet-stream",
            "x-upsert": "true",
        }
        res = requests.post(url, headers=headers, data=payload_bytes, timeout=6)
        if res.status_code in (200, 201):
            return "supabase_storage_bucket"
    except Exception:
        pass
    return None


def store_cloud_artifact(
    db: Session,
    user_id: int,
    scan_id: Optional[int],
    artifact_type: str,
    filename: str,
    raw_content: str | bytes,
) -> models.CloudArtifact:
    raw_bytes = raw_content.encode("utf-8") if isinstance(raw_content, str) else raw_content
    checksum = hashlib.sha256(raw_bytes).hexdigest()
    compressed = _compress_payload(raw_bytes)
    payload_b64 = base64.b64encode(compressed).decode("ascii")
    cloud_key = f"accounts/{user_id}/scans/{scan_id or 'global'}/{artifact_type}/{checksum[:16]}_{filename}.zlib"

    # Deduplicate same cloud_key for the account
    existing = (
        db.query(models.CloudArtifact)
        .filter(models.CloudArtifact.user_id == user_id, models.CloudArtifact.cloud_key == cloud_key)
        .first()
    )
    if existing:
        return existing

    provider = _upload_to_supabase_storage_if_configured(cloud_key, compressed)
    if not provider:
        provider = "supabase_postgres_vault" if ACTIVE_DB_PROVIDER == "supabase_postgres" else "aura_cloud_vault"

    artifact = models.CloudArtifact(
        user_id=user_id,
        scan_id=scan_id,
        artifact_type=artifact_type,
        filename=filename,
        storage_provider=provider,
        cloud_key=cloud_key,
        compressed_bytes=len(compressed),
        original_bytes=len(raw_bytes),
        checksum=checksum,
        payload_b64=payload_b64,
    )
    db.add(artifact)
    db.commit()
    db.refresh(artifact)
    return artifact


def read_cloud_artifact_text(artifact: models.CloudArtifact) -> str:
    compressed = base64.b64decode(artifact.payload_b64.encode("ascii"))
    return _decompress_payload(compressed).decode("utf-8", errors="replace")


def get_account_cloud_stats(db: Session, user_id: int) -> Dict[str, Any]:
    artifacts: List[models.CloudArtifact] = (
        db.query(models.CloudArtifact)
        .filter(models.CloudArtifact.user_id == user_id)
        .order_by(models.CloudArtifact.created_at.desc())
        .all()
    )
    total_original = sum(a.original_bytes or 0 for a in artifacts)
    total_compressed = sum(a.compressed_bytes or 0 for a in artifacts)
    savings_pct = round(((total_original - total_compressed) / total_original) * 100, 1) if total_original > 0 else 0.0

    providers = sorted({a.storage_provider for a in artifacts}) or [
        "supabase_postgres_vault" if ACTIVE_DB_PROVIDER == "supabase_postgres" else "aura_cloud_vault"
    ]

    return {
        "user_id": user_id,
        "artifact_count": len(artifacts),
        "total_original_bytes": total_original,
        "total_compressed_bytes": total_compressed,
        "bytes_saved": max(0, total_original - total_compressed),
        "compression_savings_pct": savings_pct,
        "providers": providers,
        "db_backend": ACTIVE_DB_PROVIDER,
    }


def cleanup_local_ephemeral_file(file_path: Optional[str]):
    """Removes unnecessary local temp files once safely synced to Cloud Vault."""
    if not file_path:
        return
    try:
        if os.path.exists(file_path):
            os.remove(file_path)
    except OSError:
        pass
