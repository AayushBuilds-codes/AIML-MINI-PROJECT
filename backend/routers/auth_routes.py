# backend/routers/auth_routes.py
import hmac
import json
import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session

import auth_service
import models
import models as schemas
from database import get_account_cloud_stats, get_db, get_storage_backend_info
from engine_utils import cache_memory

router = APIRouter(prefix="/auth", tags=["auth"])

MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 5


def _issue_session(db: Session, response: Response, user: models.User, action: str, details: str):
    token = auth_service.create_access_token(user)
    auth_service.set_session_cookie(response, token)
    db.add(models.AuditLog(user_id=user.user_id, action=action, category="AUTH", details=details))
    db.commit()
    return token


def _upsert_env_vars(env_path: Path, updates: dict[str, str]) -> bool:
    try:
        lines = env_path.read_text(encoding="utf-8").splitlines() if env_path.exists() else []
        seen: set[str] = set()
        output: list[str] = []
        for line in lines:
            if "=" in line and not line.lstrip().startswith("#"):
                key = line.split("=", 1)[0].strip()
                if key in updates:
                    output.append(f"{key}={updates[key]}")
                    seen.add(key)
                    continue
            output.append(line)
        for key, val in updates.items():
            if key not in seen:
                output.append(f"{key}={val}")
        env_path.write_text("\n".join(output) + "\n", encoding="utf-8")
        return True
    except OSError:
        return False


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


@router.get("/config")
def get_auth_config():
    client_id = (
        os.getenv("GOOGLE_CLIENT_ID", "").strip()
        or os.getenv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "").strip()
    )
    firebase_config = auth_service.get_firebase_web_config()
    firebase_enabled = bool(firebase_config.get("apiKey") and firebase_config.get("projectId"))
    return {
        "google_oauth_enabled": bool(client_id) or firebase_enabled,
        "google_client_id": client_id or None,
        "firebase_enabled": firebase_enabled,
        "firebase_project_id": auth_service.FIREBASE_PROJECT_ID,
        "firebase_config": firebase_config if firebase_enabled else None,
        "email_otp_enabled": bool(os.getenv("RESEND_API_KEY", "").strip()),
        "storage_info": get_storage_backend_info(),
    }


@router.post("/config/google")
def update_google_oauth_config(
    payload: schemas.GoogleConfigUpdateRequest,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    updates = {"GOOGLE_CLIENT_ID": payload.google_client_id.strip()}
    os.environ["GOOGLE_CLIENT_ID"] = updates["GOOGLE_CLIENT_ID"]
    if payload.google_client_secret:
        updates["GOOGLE_CLIENT_SECRET"] = payload.google_client_secret.strip()
        os.environ["GOOGLE_CLIENT_SECRET"] = updates["GOOGLE_CLIENT_SECRET"]

    persisted = _upsert_env_vars(Path(__file__).resolve().parent.parent / ".env", updates)
    db.add(models.AuditLog(user_id=user.user_id, action="GOOGLE_OAUTH_CONFIGURED", category="AUTH", details="Updated Google OAuth Client ID."))
    db.commit()
    return {
        "status": "success",
        "google_oauth_enabled": True,
        "google_client_id": updates["GOOGLE_CLIENT_ID"],
        "persisted_to_env": persisted,
    }


@router.post("/register")
def register_account(payload: schemas.RegisterRequest, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    auth_service.validate_password_strength(payload.password)

    if db.query(models.User).filter(models.User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    recovery_plain, recovery_hash = auth_service.generate_recovery_key()
    storage_info = get_storage_backend_info()
    user = models.User(
        email=email,
        name=payload.name.strip(),
        password_hash=auth_service.hash_password(payload.password),
        recovery_key_hash=recovery_hash,
        auth_provider="local",
        cloud_tier="Cloud Postgres Vault" if storage_info["db_provider"] == "cloud_postgres" else "Aura Cloud Vault",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = _issue_session(db, response, user, "ACCOUNT_CREATED", f"Registered local account {email}.")
    return {
        "status": "success",
        "token": token,
        "recovery_key": recovery_plain,
        "user": auth_service.serialize_user(user),
    }


@router.post("/login")
def login_account(payload: schemas.LoginRequest, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(models.User).filter(models.User.email == email).first()
    now = _utc_now()

    if user:
        locked_until = _ensure_aware(user.locked_until)
        if locked_until and locked_until > now:
            mins = max(1, int((locked_until - now).total_seconds() // 60) + 1)
            raise HTTPException(status_code=429, detail=f"Too many failed attempts. Try again in {mins} minute(s) or use Forgot Password.")

    if not user or not auth_service.verify_password(payload.password, user.password_hash):
        if user:
            attempts = (user.failed_login_attempts or 0) + 1
            user.failed_login_attempts = attempts
            if attempts >= MAX_FAILED_LOGINS:
                user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
                db.add(models.AuditLog(user_id=user.user_id, action="ACCOUNT_LOCKED", category="AUTH", details=f"Temporary {LOCKOUT_MINUTES}m lock after failed logins."))
            db.commit()
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    db.commit()
    token = _issue_session(db, response, user, "USER_LOGIN", f"Signed in via email ({email}).")
    return {"status": "success", "token": token, "user": auth_service.serialize_user(user)}


@router.post("/forgot-password")
def forgot_password(payload: schemas.ForgotPasswordRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    rate_key = f"fp:{email}"
    hits = cache_memory.get(rate_key, namespace="auth_rl") or 0
    if hits >= 4:
        raise HTTPException(status_code=429, detail="Too many reset requests. Please wait a few minutes.")
    cache_memory.set(rate_key, hits + 1, namespace="auth_rl", ttl=600)

    user = db.query(models.User).filter(models.User.email == email).first()
    email_sent = False
    if user:
        otp = str(secrets.randbelow(900000) + 100000)
        user.reset_otp_hash = auth_service.hash_otp(otp)
        user.reset_otp_expires_at = _utc_now() + timedelta(minutes=15)
        db.commit()
        email_sent = auth_service.send_recovery_email_if_configured(email, otp)

    return {
        "status": "success",
        "email_otp_sent": email_sent,
        "message": (
            "A 6-digit reset code was emailed to you."
            if email_sent
            else "Enter your Backup Recovery Key (AURA-XXXX-XXXX-XXXX) below to set a new password."
        ),
    }


@router.post("/reset-password")
def reset_password(payload: schemas.ResetPasswordRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    auth_service.validate_password_strength(payload.new_password)

    rate_key = f"rp:{email}"
    attempts = cache_memory.get(rate_key, namespace="auth_rl") or 0
    if attempts >= 6:
        raise HTTPException(status_code=429, detail="Too many invalid recovery attempts. Wait 10 minutes.")

    user = db.query(models.User).filter(models.User.email == email).first()
    code_input = payload.recovery_code.strip().upper()
    now = _utc_now()

    valid_recovery = False
    if user:
        if user.recovery_key_hash and auth_service.verify_password(code_input, user.recovery_key_hash):
            valid_recovery = True
        elif user.reset_otp_hash and user.reset_otp_expires_at:
            exp = _ensure_aware(user.reset_otp_expires_at)
            if exp and exp > now and hmac.compare_digest(auth_service.hash_otp(code_input), user.reset_otp_hash):
                valid_recovery = True

    if not valid_recovery or not user:
        cache_memory.set(rate_key, attempts + 1, namespace="auth_rl", ttl=600)
        raise HTTPException(status_code=401, detail="Invalid email or recovery key / reset code.")

    user.password_hash = auth_service.hash_password(payload.new_password)
    user.reset_otp_hash = None
    user.reset_otp_expires_at = None
    user.failed_login_attempts = 0
    user.locked_until = None
    db.add(models.AuditLog(user_id=user.user_id, action="PASSWORD_RESET", category="AUTH", details=f"Password reset completed for {email}."))
    db.commit()
    cache_memory.clear(namespace="auth_rl")
    return {"status": "success", "message": "Password updated securely. You can now sign in."}


@router.post("/recovery-key/regenerate")
def regenerate_recovery_key(
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    plain, hashed = auth_service.generate_recovery_key()
    user.recovery_key_hash = hashed
    db.add(models.AuditLog(user_id=user.user_id, action="RECOVERY_KEY_ROTATED", category="AUTH", details="Rotated backup recovery key."))
    db.commit()
    return {"status": "success", "recovery_key": plain}


@router.post("/google")
def login_with_google(payload: schemas.GoogleAuthRequest, response: Response, db: Session = Depends(get_db)):
    info = auth_service.verify_google_credentials(
        id_token_str=payload.id_token,
        access_token_str=payload.access_token,
        code=payload.code,
        redirect_uri=payload.redirect_uri,
    )
    email = info["email"].strip().lower()
    sub = info["sub"]
    user = db.query(models.User).filter(models.User.google_sub == sub).first()
    if not user:
        user = db.query(models.User).filter(models.User.email == email).first()

    created = user is None
    if created:
        _, recovery_hash = auth_service.generate_recovery_key()
        user = models.User(
            email=email,
            name=info["name"],
            avatar_url=info.get("picture"),
            auth_provider="google",
            google_sub=sub,
            recovery_key_hash=recovery_hash,
            role="Cloud Security Analyst",
            cloud_tier="Google Cloud Sync",
        )
        db.add(user)
    else:
        user.auth_provider = "google"
        if not user.google_sub:
            conflict = db.query(models.User).filter(models.User.google_sub == sub, models.User.user_id != user.user_id).first()
            if not conflict:
                user.google_sub = sub
        user.avatar_url = info.get("picture") or user.avatar_url
        user.name = info.get("name") or user.name
        user.last_login_at = _utc_now()

    db.commit()
    db.refresh(user)
    token = _issue_session(
        db, response, user,
        "GOOGLE_ACCOUNT_CREATED" if created else "GOOGLE_LOGIN",
        f"Authenticated via Google OAuth ({email}).",
    )
    return {"status": "success", "created": created, "token": token, "user": auth_service.serialize_user(user)}


@router.post("/firebase")
def login_with_firebase(payload: schemas.FirebaseAuthRequest, response: Response, db: Session = Depends(get_db)):
    info = auth_service.verify_firebase_id_token(payload.id_token)
    user, created = auth_service.get_or_create_firebase_user(db, info, preferred_name=payload.name)
    token = _issue_session(
        db,
        response,
        user,
        "FIREBASE_ACCOUNT_CREATED" if created else "FIREBASE_LOGIN",
        f"Authenticated via Firebase ({info['sign_in_provider']} · {user.email}).",
    )
    return {"status": "success", "created": created, "token": token, "user": auth_service.serialize_user(user)}


@router.post("/demo")
def login_demo_workspace(response: Response, db: Session = Depends(get_db)):
    demo_email = "analyst@auraborealis.dev"
    user = db.query(models.User).filter(models.User.email == demo_email).first()
    if not user:
        user = models.User(
            email=demo_email,
            name="Aura Demo Analyst",
            auth_provider="demo",
            role="Lead DevSecOps Architect",
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    else:
        user.last_login_at = _utc_now()
        db.commit()

    token = _issue_session(db, response, user, "DEMO_LOGIN", "Entered Sandbox Workspace.")
    return {"status": "success", "token": token, "user": auth_service.serialize_user(user)}


@router.post("/logout")
def logout_account(response: Response):
    auth_service.clear_session_cookie(response)
    return {"status": "logged_out"}


@router.get("/me")
def get_me(user: models.User = Depends(auth_service.require_current_user), db: Session = Depends(get_db)):
    return {
        "status": "success",
        "user": auth_service.serialize_user(user),
        "cloud_stats": get_account_cloud_stats(db, user.user_id),
        "scan_count": db.query(models.ScanSession).filter(models.ScanSession.user_id == user.user_id).count(),
    }


@router.patch("/profile")
def update_profile(
    payload: schemas.ProfileUpdateRequest,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    if payload.name:
        user.name = payload.name.strip()
    if payload.role:
        user.role = payload.role.strip()
    if payload.preferences is not None:
        user.preferences_json = json.dumps(payload.preferences)
    db.commit()
    db.refresh(user)
    return {"status": "success", "user": auth_service.serialize_user(user)}
