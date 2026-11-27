# backend/auth_service.py
"""
Authentication, Account Isolation, Recovery Keys, and Google OAuth2 Service.
"""
import hashlib
import hmac
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import jwt
import requests
from fastapi import Depends, HTTPException, Request, Response
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from sqlalchemy.orm import Session

try:
    import models
    from database import get_db
except ModuleNotFoundError:
    from backend import models
    from backend.database import get_db


def _resolve_jwt_secret() -> str:
    explicit = os.getenv("JWT_SECRET", "").strip()
    if explicit:
        return explicit
    seed = os.getenv("GEMINI_API_KEY", "").strip() or "aura-borealis-default-seed"
    return hashlib.sha256(f"aura-jwt-v2:{seed}".encode("utf-8")).hexdigest()


JWT_SECRET = _resolve_jwt_secret()
JWT_ALGORITHM = "HS256"
SESSION_COOKIE_NAME = "aura_session"
TOKEN_EXPIRE_HOURS = 72
IS_HTTPS = bool(os.getenv("VERCEL") or os.getenv("VERCEL_ENV"))
_RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def validate_password_strength(password: str):
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters long.")
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        raise HTTPException(status_code=400, detail="Password must contain at least one letter and one number.")


def hash_password(secret: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", secret.encode("utf-8"), salt.encode("utf-8"), 200_000).hex()
    return f"pbkdf2_sha256${salt}${digest}"


def verify_password(secret: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash or "$" not in stored_hash:
        return False
    try:
        _, salt, expected = stored_hash.split("$", 2)
        actual = hashlib.pbkdf2_hmac("sha256", secret.encode("utf-8"), salt.encode("utf-8"), 200_000).hex()
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def generate_recovery_key() -> tuple[str, str]:
    groups = ["".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(4)) for _ in range(3)]
    plain = f"AURA-{'-'.join(groups)}"
    return plain, hash_password(plain.upper())


def hash_otp(otp: str) -> str:
    return hashlib.sha256(f"otp:{otp.strip()}".encode("utf-8")).hexdigest()


def send_recovery_email_if_configured(to_email: str, otp_code: str) -> bool:
    resend_key = os.getenv("RESEND_API_KEY", "").strip()
    if not resend_key:
        return False
    from_addr = os.getenv("RESEND_FROM_EMAIL", "Aura Security <onboarding@resend.dev>").strip()
    try:
        res = requests.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {resend_key}", "Content-Type": "application/json"},
            json={
                "from": from_addr,
                "to": [to_email],
                "subject": "Aura Security — Password Reset Code",
                "text": f"Your 6-digit Aura Security password reset code is: {otp_code}\n\nThis code expires in 15 minutes.",
            },
            timeout=6,
        )
        return res.ok
    except Exception:
        return False


def create_access_token(user: models.User) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.user_id),
        "email": user.email,
        "name": user.name,
        "provider": user.auth_provider,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=TOKEN_EXPIRE_HOURS)).timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except Exception:
        return None


def set_session_cookie(response: Response, token: str):
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=IS_HTTPS,
        max_age=TOKEN_EXPIRE_HOURS * 3600,
        path="/",
    )


def clear_session_cookie(response: Response):
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")


def serialize_user(user: models.User) -> Dict[str, Any]:
    return {
        "user_id": user.user_id,
        "email": user.email,
        "name": user.name,
        "avatar_url": user.avatar_url,
        "auth_provider": user.auth_provider,
        "role": user.role,
        "cloud_tier": user.cloud_tier,
        "has_recovery_key": bool(user.recovery_key_hash),
        "preferences_json": user.preferences_json,
        "created_at": user.created_at.isoformat() if user.created_at else None,
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
    }


def extract_token_from_request(request: Request) -> Optional[str]:
    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_token:
        return cookie_token
    return request.query_params.get("token")


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> Optional[models.User]:
    token = extract_token_from_request(request)
    if not token:
        return None
    payload = decode_access_token(token)
    if not payload or not payload.get("sub"):
        return None
    try:
        user_id = int(payload["sub"])
    except ValueError:
        return None
    return db.query(models.User).filter(models.User.user_id == user_id).first()


def require_current_user(request: Request, db: Session = Depends(get_db)) -> models.User:
    user = get_optional_user(request, db)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
    return user


def verify_google_credentials(
    id_token_str: Optional[str] = None,
    access_token_str: Optional[str] = None,
    code: Optional[str] = None,
    redirect_uri: Optional[str] = None,
) -> Dict[str, Any]:
    client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip() or os.getenv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "").strip()
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()

    if code:
        if not client_id or not client_secret:
            raise HTTPException(status_code=400, detail="GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET required.")
        token_resp = requests.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code, "client_id": client_id, "client_secret": client_secret,
                "redirect_uri": redirect_uri or "postmessage", "grant_type": "authorization_code",
            },
            timeout=10,
        )
        if not token_resp.ok:
            raise HTTPException(status_code=401, detail="Failed to exchange Google authorization code.")
        token_data = token_resp.json()
        id_token_str = token_data.get("id_token") or id_token_str
        access_token_str = token_data.get("access_token") or access_token_str

    if id_token_str:
        try:
            info = google_id_token.verify_oauth2_token(
                id_token_str, google_requests.Request(), audience=client_id or None
            )
            return {
                "sub": info["sub"], "email": info["email"],
                "name": info.get("name") or info["email"].split("@")[0], "picture": info.get("picture"),
            }
        except Exception as exc:
            raise HTTPException(status_code=401, detail=f"Invalid Google ID token: {exc}")

    if access_token_str:
        resp = requests.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            headers={"Authorization": f"Bearer {access_token_str}"}, timeout=10,
        )
        if not resp.ok:
            raise HTTPException(status_code=401, detail="Invalid Google access token.")
        info = resp.json()
        if not info.get("email"):
            raise HTTPException(status_code=401, detail="Google account did not return an email.")
        return {
            "sub": info.get("sub") or info["email"], "email": info["email"],
            "name": info.get("name") or info["email"].split("@")[0], "picture": info.get("picture"),
        }

    raise HTTPException(status_code=400, detail="Missing Google credentials.")
