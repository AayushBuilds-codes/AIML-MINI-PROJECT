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

_DB_ENV_KEYS = (
    "DATABASE_URL",
    "POSTGRES_URL",
    "POSTGRES_URL_NON_POOLING",
    "POSTGRES_PRISMA_URL",
    "SUPABASE_DB_URL",
    "NEON_DATABASE_URL",
)


def _resolve_cloud_db_url() -> tuple[str, str]:
    for key in _DB_ENV_KEYS:
        val = os.getenv(key, "").strip()
        if not val:
            continue
        if val.startswith("postgres://"):
            val = "postgresql+psycopg2://" + val[len("postgres://"):]
        elif val.startswith("postgresql://"):
            val = "postgresql+psycopg2://" + val[len("postgresql://"):]
        return val, key
    return "", ""


DATABASE_URL, DATABASE_ENV_SOURCE = _resolve_cloud_db_url()
ACTIVE_DB_PROVIDER = "sqlite"
DB_CONNECTION_ERROR = ""


def _create_db_engine():
    global ACTIVE_DB_PROVIDER, DB_CONNECTION_ERROR
    if IS_VERCEL:
        database_path = Path("/tmp/devsecops_enterprise.db")
    else:
        database_path = Path(__file__).resolve().parent / "devsecops_enterprise.db"
    sqlite_url = f"sqlite:///{database_path.as_posix()}"

    if (ENVIRONMENT == "production" or IS_VERCEL) and DATABASE_URL:
        try:
            pg_engine = create_engine(
                DATABASE_URL,
                pool_pre_ping=True,
                pool_recycle=300,
                connect_args={"connect_timeout": 5},
            )
            with pg_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            ACTIVE_DB_PROVIDER = "cloud_postgres"
            DB_CONNECTION_ERROR = ""
            return pg_engine
        except Exception as exc:
            DB_CONNECTION_ERROR = str(exc).split("\n")[0][:180]
            print(f"Cloud Postgres unavailable ({DB_CONNECTION_ERROR}); falling back to SQLite.")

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
        "cloud_db_source": DATABASE_ENV_SOURCE or None,
        "cloud_db_error": DB_CONNECTION_ERROR or None,
        "is_vercel": IS_VERCEL,
    }
