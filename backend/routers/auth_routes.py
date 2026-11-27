# backend/routers/auth_routes.py
import json
import os
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session

import auth_service
import models
import schemas
from cloud_storage_service import get_account_cloud_stats
from database import get_db, get_storage_backend_info

router = APIRouter(prefix="/auth", tags=["auth"])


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


@router.get("/config")
def get_auth_config():
    client_id = (
        os.getenv("GOOGLE_CLIENT_ID", "").strip()
        or os.getenv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "").strip()
    )
    return {
        "google_oauth_enabled": bool(client_id),
        "google_client_id": client_id or None,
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

    _upsert_env_vars(Path(__file__).resolve().parent.parent / ".env", updates)
    db.add(models.AuditLog(user_id=user.user_id, action="GOOGLE_OAUTH_CONFIGURED", category="AUTH", details="Updated Google OAuth Client ID."))
    db.commit()
    return {"status": "success", "google_oauth_enabled": True, "google_client_id": updates["GOOGLE_CLIENT_ID"]}


@router.post("/register")
def register_account(payload: schemas.RegisterRequest, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(models.User).filter(models.User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = models.User(
        email=email,
        name=payload.name.strip(),
        password_hash=auth_service.hash_password(payload.password),
        auth_provider="local",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = _issue_session(db, response, user, "ACCOUNT_CREATED", f"Registered local account {email}.")
    return {"status": "success", "token": token, "user": auth_service.serialize_user(user)}


@router.post("/login")
def login_account(payload: schemas.LoginRequest, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(models.User).filter(models.User.email == email).first()
    if not user or not auth_service.verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    token = _issue_session(db, response, user, "USER_LOGIN", f"Signed in via email ({email}).")
    return {"status": "success", "token": token, "user": auth_service.serialize_user(user)}


@router.post("/google")
def login_with_google(payload: schemas.GoogleAuthRequest, response: Response, db: Session = Depends(get_db)):
    info = auth_service.verify_google_credentials(
        id_token_str=payload.id_token,
        access_token_str=payload.access_token,
        code=payload.code,
        redirect_uri=payload.redirect_uri,
    )
    email = info["email"].strip().lower()
    user = db.query(models.User).filter((models.User.google_sub == info["sub"]) | (models.User.email == email)).first()

    created = user is None
    if created:
        user = models.User(
            email=email,
            name=info["name"],
            avatar_url=info.get("picture"),
            auth_provider="google",
            google_sub=info["sub"],
            role="Cloud Security Analyst",
            cloud_tier="Google Cloud Sync",
        )
        db.add(user)
    else:
        user.auth_provider = "google"
        user.google_sub = user.google_sub or info["sub"]
        user.avatar_url = info.get("picture") or user.avatar_url
        user.name = info.get("name") or user.name
        user.last_login_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(user)
    token = _issue_session(
        db, response, user,
        "GOOGLE_ACCOUNT_CREATED" if created else "GOOGLE_LOGIN",
        f"Authenticated via Google OAuth ({email}).",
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
        user.last_login_at = datetime.now(timezone.utc)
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
