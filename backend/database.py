# backend/database.py
import os
from pathlib import Path
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, declarative_base
from dotenv import load_dotenv

ENV_PATH = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=ENV_PATH)

ENVIRONMENT = os.getenv("ENVIRONMENT", "development").strip().lower()
IS_VERCEL = bool(os.getenv("VERCEL") or os.getenv("VERCEL_ENV"))
DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
ACTIVE_DB_PROVIDER = "sqlite"


def _create_db_engine():
    global ACTIVE_DB_PROVIDER
    if IS_VERCEL:
        database_path = Path("/tmp/devsecops_enterprise.db")
    else:
        database_path = Path(__file__).resolve().parent / "devsecops_enterprise.db"
    sqlite_url = f"sqlite:///{database_path.as_posix()}"

    if (ENVIRONMENT == "production" or IS_VERCEL) and DATABASE_URL:
        try:
            pg_engine = create_engine(DATABASE_URL, pool_pre_ping=True, connect_args={"connect_timeout": 5})
            with pg_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            ACTIVE_DB_PROVIDER = "supabase_postgres"
            return pg_engine
        except Exception as exc:
            print(f"Supabase Postgres unavailable ({exc}); falling back to SQLite.")

    ACTIVE_DB_PROVIDER = "sqlite"
    return create_engine(sqlite_url, connect_args={"check_same_thread": False})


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
    return {
        "environment": "production" if IS_VERCEL else ENVIRONMENT,
        "db_provider": ACTIVE_DB_PROVIDER,
        "cloud_db_configured": bool(DATABASE_URL),
    }
