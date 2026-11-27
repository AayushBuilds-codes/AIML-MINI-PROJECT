# backend/main.py
"""Aura DevSecOps AI Engine — Clean Modular FastAPI Entrypoint."""
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from database import Base, engine  # noqa: E402
import models  # noqa: E402, F401
from routers import assistant_routes, auth_routes, scan_routes, vault_routes  # noqa: E402

Base.metadata.create_all(bind=engine)


def _run_schema_migrations():
    if engine.url.get_backend_name() != "sqlite":
        return
    with engine.begin() as connection:
        alert_cols = {row[1] for row in connection.execute(text("PRAGMA table_info(alerts)"))}
        for col, ddl in [
            ("language", "ALTER TABLE alerts ADD COLUMN language VARCHAR"),
            ("start_line", "ALTER TABLE alerts ADD COLUMN start_line INTEGER"),
            ("end_line", "ALTER TABLE alerts ADD COLUMN end_line INTEGER"),
            ("user_id", "ALTER TABLE alerts ADD COLUMN user_id INTEGER"),
            ("scan_id", "ALTER TABLE alerts ADD COLUMN scan_id INTEGER"),
            ("description", "ALTER TABLE alerts ADD COLUMN description TEXT"),
            ("code_snippet", "ALTER TABLE alerts ADD COLUMN code_snippet TEXT"),
        ]:
            if col not in alert_cols:
                connection.execute(text(ddl))

        patch_cols = {row[1] for row in connection.execute(text("PRAGMA table_info(patch_candidates)"))}
        if "explanation" not in patch_cols:
            connection.execute(text("ALTER TABLE patch_candidates ADD COLUMN explanation TEXT"))


_run_schema_migrations()

app = FastAPI(title="Aura DevSecOps AI Engine", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for _router in (auth_routes.router, scan_routes.router, vault_routes.router, assistant_routes.router):
    app.include_router(_router)
    app.include_router(_router, prefix="/api", include_in_schema=False)
