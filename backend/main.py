# backend/main.py
"""Aura DevSecOps AI Engine — Clean Modular FastAPI Entrypoint."""
import sys
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from database import Base, SessionLocal, engine, init_and_hydrate  # noqa: E402
import models  # noqa: E402, F401
from routers import auth_routes, scan_routes  # noqa: E402

Base.metadata.create_all(bind=engine)


def _run_schema_migrations():
    backend = engine.url.get_backend_name()
    migrations = {
        "alerts": [
            ("language", "VARCHAR"),
            ("start_line", "INTEGER"),
            ("end_line", "INTEGER"),
            ("user_id", "INTEGER"),
            ("scan_id", "INTEGER"),
            ("description", "TEXT"),
            ("code_snippet", "TEXT"),
        ],
        "patch_candidates": [("explanation", "TEXT")],
        "users": [
            ("recovery_key_hash", "VARCHAR"),
            ("reset_otp_hash", "VARCHAR"),
            ("reset_otp_expires_at", "TIMESTAMP"),
            ("failed_login_attempts", "INTEGER DEFAULT 0"),
            ("locked_until", "TIMESTAMP"),
        ],
    }

    with engine.begin() as connection:
        for table, cols in migrations.items():
            if backend == "sqlite":
                existing = {row[1] for row in connection.execute(text(f"PRAGMA table_info({table})"))}
                for col, col_type in cols:
                    if col not in existing:
                        connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {col_type}"))
            else:
                for col, col_type in cols:
                    connection.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {col_type}"))


_run_schema_migrations()
init_and_hydrate(SessionLocal)

app = FastAPI(title="Aura DevSecOps AI Engine", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=(
        r"^(http://(localhost|127\.0\.0\.1):\d+"
        r"|https://miniproject22-27521\.(web\.app|firebaseapp\.com)"
        r"|https://[a-zA-Z0-9-]+\.(web\.app|firebaseapp\.com|vercel\.app|a\.run\.app))$"
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


for _router in (auth_routes.router, scan_routes.router):
    app.include_router(_router)
    app.include_router(_router, prefix="/api", include_in_schema=False)
