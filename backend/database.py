# backend/database.py
import os
from pathlib import Path
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base
from sqlalchemy.pool import StaticPool
from dotenv import load_dotenv

ENV_PATH = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=ENV_PATH)

ENVIRONMENT = os.getenv("ENVIRONMENT", "development").strip().lower()
IS_VERCEL = bool(os.getenv("VERCEL") or os.getenv("VERCEL_ENV"))

# Use an in-memory SQLAlchemy query engine (no local .db files on disk)
# backed by Firebase Firestore persistence via backend/firebase_db.py.
ACTIVE_DB_PROVIDER = "firebase_firestore"


def _create_db_engine():
    return create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )


engine = _create_db_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_storage_backend_info():
    from firebase_db import get_firebase_db_status

    fb_status = get_firebase_db_status()
    return {
        "environment": "production" if IS_VERCEL else ENVIRONMENT,
        "db_provider": "firebase_firestore" if fb_status.get("enabled") else "in_memory_ephemeral",
        "firebase_project_id": fb_status.get("project_id"),
        "cloud_db_configured": bool(fb_status.get("enabled")),
        "cloud_db_source": "FIREBASE_SERVICE_ACCOUNT" if fb_status.get("enabled") else None,
        "cloud_db_error": fb_status.get("error"),
        "local_db_file": None,
        "is_vercel": IS_VERCEL,
    }
