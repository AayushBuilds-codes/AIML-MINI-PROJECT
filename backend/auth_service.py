# backend/auth_service.py
"""
Authentication, Account Isolation, and Google OAuth2 Verification Service.
"""
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any

import jwt
import requests
from fastapi import Depends, HTTPException, Request, Response
from google.oauth2 import id_token as google_id_token
from google.auth.transport import requests as google_requests
from sqlalchemy.orm import Session

try:
    import models
    from database import get_db
except ModuleNotFoundError:
    from backend import models
    from backend.database import get_db


JWT_SECRET = os.getenv("JWT_SECRET") or os.getenv("GEMINI_API_KEY") or "aura-borealis-devsecops-secret-key"
JWT_ALGORITHM = "HS256"
SESSION_COOKIE_NAME = "aura_session"
TOKEN_EXPIRE_HOURS = 72


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 200_000).hex()
    return f"pbkdf2_sha256${salt}${digest}"


def verify_password(password: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash or "$" not in stored_hash:
        return False
    try:
        _, salt, expected = stored_hash.split("$", 2)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 200_000).hex()
        return hmac.compare_digest(actual, expected)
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
        secure=False,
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
    query_token = request.query_params.get("token")
    if query_token:
        return query_token
    return None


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
    """
    Verifies Google Sign-In using:
    1. Google ID Token (from Google Identity Services button)
    2. Google OAuth2 Access Token (from Google OAuth popup / useGoogleLogin)
    3. Google Authorization Code exchange (if GOOGLE_CLIENT_SECRET is configured)
    """
    client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip() or os.getenv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "").strip()
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()

    if code:
        if not client_id or not client_secret:
            raise HTTPException(
                status_code=400,
                detail="GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set on the server for OAuth code exchange.",
            )
        token_resp = requests.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": redirect_uri or "postmessage",
                "grant_type": "authorization_code",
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
            audience = client_id if client_id else None
            info = google_id_token.verify_oauth2_token(
                id_token_str,
                google_requests.Request(),
                audience=audience,
            )
            return {
                "sub": info["sub"],
                "email": info["email"],
                "name": info.get("name") or info["email"].split("@")[0],
                "picture": info.get("picture"),
            }
        except Exception as exc:
            raise HTTPException(status_code=401, detail=f"Invalid Google ID token: {exc}")

    if access_token_str:
        resp = requests.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            headers={"Authorization": f"Bearer {access_token_str}"},
            timeout=10,
        )
        if not resp.ok:
            raise HTTPException(status_code=401, detail="Invalid Google access token.")
        info = resp.json()
        if not info.get("email"):
            raise HTTPException(status_code=401, detail="Google account did not return an email address.")
        return {
            "sub": info.get("sub") or info["email"],
            "email": info["email"],
            "name": info.get("name") or info["email"].split("@")[0],
            "picture": info.get("picture"),
        }

    raise HTTPException(status_code=400, detail="Missing Google credentials.")
