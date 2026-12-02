import os
import sys
from pathlib import Path
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))

import main  # noqa: E402

client = TestClient(main.app)


def test_full_end_to_end_multi_account_cache_and_cloud_vault():
    # 1. Health, Auth Config & Vercel /api Prefix Parity
    health = client.get("/health/db")
    assert health.status_code == 200
    assert health.json()["status"] == "healthy"
    assert client.get("/api/health/db").status_code == 200
    assert client.get("/api/system/check").status_code == 200

    import engine_utils as text_ml
    labels = text_ml.cluster_texts(["sql injection query", "sql injection string", "xss html output"])
    assert len(labels) == 3 and labels[0] == labels[1]

    cfg = client.get("/auth/config")
    assert cfg.status_code == 200
    assert "google_oauth_enabled" in cfg.json()

    # 2. Register Account A & Account B
    email_a = f"alice_{os.getpid()}@auraborealis.dev"
    email_b = f"bob_{os.getpid()}@auraborealis.dev"

    reg_a = client.post("/auth/register", json={"name": "Alice", "email": email_a, "password": "Password123!"})
    assert reg_a.status_code == 200
    token_a = reg_a.json()["token"]
    recovery_key_a = reg_a.json()["recovery_key"]
    assert recovery_key_a.startswith("AURA-")
    headers_a = {"Authorization": f"Bearer {token_a}"}

    # Weak password rejected
    assert client.post("/auth/register", json={"name": "Weak", "email": "weak@test.dev", "password": "short"}).status_code in (400, 422)

    # Forgot + Reset password using Backup Recovery Key
    fp = client.post("/auth/forgot-password", json={"email": email_a})
    assert fp.status_code == 200
    rp = client.post("/auth/reset-password", json={"email": email_a, "recovery_code": recovery_key_a, "new_password": "NewPassword99!"})
    assert rp.status_code == 200
    login_new = client.post("/auth/login", json={"email": email_a, "password": "NewPassword99!"})
    assert login_new.status_code == 200

    reg_b = client.post("/auth/register", json={"name": "Bob", "email": email_b, "password": "Password123!"})
    assert reg_b.status_code == 200
    token_b = reg_b.json()["token"]
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # 3. Account A scans vulnerable snippet
    vuln_code = (
        'import sqlite3\n'
        'API_KEY = "sk_live_test_secret_987654321"\n'
        'def get_u(u):\n'
        '    q = f"SELECT * FROM users WHERE name = \'{u}\'"\n'
        '    return q\n'
    )
    scan_a1 = client.post("/scan/snippet", json={"filename": "app.py", "code": vuln_code}, headers=headers_a)
    assert scan_a1.status_code == 200
    data_a1 = scan_a1.json()
    assert data_a1["alerts_found"] >= 2
    scan_id_a = data_a1["scan_id"]

    # 4. Rescan identical code -> direct per-account DB persistence (no cache memory)
    scan_a2 = client.post("/scan/snippet", json={"filename": "app.py", "code": vuln_code}, headers=headers_a)
    assert scan_a2.status_code == 200
    assert scan_a2.json()["cache_hit"] is False

    # 5. Account Isolation: Account B must NOT see Account A's scans or alerts
    scans_b = client.get("/scans", headers=headers_b)
    assert scans_b.status_code == 200
    assert all(s["scan_id"] != scan_id_a for s in scans_b.json()["scans"])

    activate_forbidden = client.post(f"/scans/{scan_id_a}/activate", headers=headers_b)
    assert activate_forbidden.status_code == 404

    # 6. Queue, Patch Generation, Validation, and Approval for Account A
    q_res = client.get(f"/alerts/queue?scan_id={scan_id_a}", headers=headers_a)
    assert q_res.status_code == 200
    queue = q_res.json()["queue"]
    assert len(queue) >= 2
    first_alert_id = queue[0]["alert_id"]

    gen_res = client.post(f"/patches/generate?alert_id={first_alert_id}", headers=headers_a)
    assert gen_res.status_code == 200
    patch_id = gen_res.json()["patch_id"]

    val_res = client.post(f"/patches/validate?patch_id={patch_id}", headers=headers_a)
    assert val_res.status_code == 200

    # Custom patch test + approval
    custom_res = client.post(
        "/patches/custom",
        json={"alert_id": first_alert_id, "replacement_code": 'API_KEY = os.getenv("API_KEY", "")'},
        headers=headers_a,
    )
    assert custom_res.status_code == 200
    custom_patch_id = custom_res.json()["patch"]["patch_id"]

    dec_res = client.post(f"/reviews/decision?patch_id={custom_patch_id}&decision=approve", headers=headers_a)
    assert dec_res.status_code == 200
    assert dec_res.json()["final_status"] == "Approved_By_Human"

    # 7. Cloud Vault Offload + Transparent Hydration on Compare & Download
    offload = client.post(f"/cloud/offload/{scan_id_a}", headers=headers_a)
    assert offload.status_code == 200
    assert offload.json()["cloud"]["artifact_count"] >= 1

    comp = client.get(f"/files/compare?scan_id={scan_id_a}", headers=headers_a)
    assert comp.status_code == 200
    assert "original_code" in comp.json() and len(comp.json()["original_code"]) > 0

    sarif = client.get(f"/files/export?format=sarif&scan_id={scan_id_a}", headers=headers_a)
    assert sarif.status_code == 200
    assert '"version": "2.1.0"' in sarif.text

    # 8. Cloud stats & account isolation check
    cloud_stats = client.get("/cloud/stats", headers=headers_a)
    assert cloud_stats.status_code == 200
    assert cloud_stats.json()["cloud"]["artifact_count"] >= 1

    # 9. Dynamic RAG + LLM Assistant & Dynamic Training
    train_res = client.post(
        "/assistant/train",
        json={
            "title": "Internal Token Rotation Policy",
            "category": "Security Policy",
            "content": "All Aura service tokens must rotate every 24 hours via Vault.",
            "keywords": "token rotation policy vault 24 hours",
        },
        headers=headers_a,
    )
    assert train_res.status_code == 200
    learned_id = train_res.json()["entry"]["entry_id"]

    chat_res = client.post(
        "/assistant/chat",
        json={"message": "What is our internal token rotation policy?", "current_page": "/"},
        headers=headers_a,
    )
    assert chat_res.status_code == 200
    chat_data = chat_res.json()
    assert len(chat_data["content"]) > 10
    assert any(s["entry_id"] == learned_id for s in chat_data["sources"])

    fb_res = client.post(
        "/assistant/feedback",
        json={"msg_id": chat_data["msg_id"], "rating": 1},
        headers=headers_a,
    )
    assert fb_res.status_code == 200

    # Clean up learned test entry & test scans
    client.delete(f"/assistant/knowledge/{learned_id}", headers=headers_a)
    client.delete(f"/scans/{scan_id_a}", headers=headers_a)
    client.delete(f"/scans/{scan_a2.json()['scan_id']}", headers=headers_a)


def test_firebase_auth_and_signal_sift_workspace(monkeypatch):
    import auth_service

    cfg = client.get("/auth/config")
    assert cfg.status_code == 200
    assert "firebase_project_id" in cfg.json()

    # Invalid Firebase token is rejected
    bad = client.post("/auth/firebase", json={"id_token": "x" * 30})
    assert bad.status_code == 401

    # Mock verified Firebase ID token
    fb_email = f"fb_{os.getpid()}@auraborealis.dev"
    monkeypatch.setattr(
        auth_service.google_id_token,
        "verify_firebase_token",
        lambda token, req, audience=None: {
            "user_id": f"fb-uid-{os.getpid()}",
            "sub": f"fb-uid-{os.getpid()}",
            "email": fb_email,
            "email_verified": True,
            "name": "Firebase Tester",
            "firebase": {"sign_in_provider": "google.com"},
        },
    )

    auth_res = client.post("/auth/firebase", json={"id_token": "mock.firebase.idtoken.payload"})
    assert auth_res.status_code == 200
    body = auth_res.json()
    assert body["user"]["email"] == fb_email
    assert body["user"]["auth_provider"] == "google"
    headers = {"Authorization": f"Bearer {body['token']}"}

    # Seed sample workspace & inspect Signal Sift overview
    seed_res = client.post("/samples/seed-workspace", headers=headers)
    assert seed_res.status_code == 200
    assert seed_res.json()["seeded_count"] >= 1

    ov = client.get("/workspace/overview", headers=headers)
    assert ov.status_code == 200
    ov_data = ov.json()
    assert ov_data["summary"]["repositories_count"] >= 1
    assert len(ov_data["findings"]) >= 1
    assert ov_data["summary"]["patches_ready"] >= 1

    # Clean up seeded scans
    for repo in ov_data["repositories"]:
        client.delete(f"/scans/{repo['scan_id']}", headers=headers)


def test_dynamic_model_training_and_comparison():
    email = f"trainer_{os.getpid()}@auraborealis.dev"
    reg = client.post(
        "/auth/register",
        json={"name": "Trainer Tester", "email": email, "password": "StrongPassword!123"},
    )
    assert reg.status_code == 200
    headers = {"Authorization": f"Bearer {reg.json()['token']}"}

    # 1. Train custom model rule
    train_res = client.post(
        "/model/train",
        headers=headers,
        json={
            "rule_name": "CUSTOM_DANGEROUS_EXEC",
            "cwe": "CWE-95",
            "severity": "CRITICAL",
            "language": "python",
            "pattern": "dangerous_exec(",
            "replacement_code": "safe_runner(payload)",
            "description": "Custom trained rule replacing dangerous_exec with safe_runner",
        },
    )
    assert train_res.status_code == 200
    rule_id = train_res.json()["rule"]["custom_rule_id"]

    # 2. Scan snippet matching the trained rule
    scan_res = client.post(
        "/scan/snippet",
        headers=headers,
        json={
            "filename": "custom_test.py",
            "code": "def run(payload):\n    return dangerous_exec(payload)\n",
        },
    )
    assert scan_res.status_code == 200
    scan_data = scan_res.json()
    scan_id = scan_data["scan_id"]
    queue_res = client.get(f"/alerts/queue?scan_id={scan_id}", headers=headers)
    assert queue_res.status_code == 200
    matching = [a for a in queue_res.json()["queue"] if a["rule_id"] == "CUSTOM_DANGEROUS_EXEC"]
    assert len(matching) == 1
    alert_id = matching[0]["alert_id"]

    # 3. Generate patch -> uses Trained_Custom_Model
    patch_res = client.post(f"/patches/generate?alert_id={alert_id}", headers=headers)
    assert patch_res.status_code == 200
    patch_data = patch_res.json()
    assert patch_data["generation_method"] == "Trained_Custom_Model"
    assert "safe_runner(payload)" in patch_data["diff"]

    # 4. Validate & approve patch & verify Old vs New comparison
    val_res = client.post(f"/patches/validate?patch_id={patch_data['patch_id']}", headers=headers)
    assert val_res.status_code == 200

    approve_res = client.post(
        f"/reviews/decision?patch_id={patch_data['patch_id']}&decision=approve",
        headers=headers,
    )
    assert approve_res.status_code == 200

    cmp_res = client.get(f"/files/compare?scan_id={scan_id}", headers=headers)
    assert cmp_res.status_code == 200
    cmp = cmp_res.json()
    assert "dangerous_exec(payload)" in cmp["original_code"]
    assert "safe_runner(payload)" in cmp["fixed_code"]

    # 5. Cleanup
    del_rule = client.delete(f"/model/rules/{rule_id}", headers=headers)
    assert del_rule.status_code == 200
    client.delete(f"/scans/{scan_id}", headers=headers)


def test_complex_upload_fix_all_preserves_python_ast_and_semantics():
    import ast
    email = f"stress_{os.getpid()}@auraborealis.dev"
    reg = client.post(
        "/auth/register",
        json={"name": "Stress Tester", "email": email, "password": "StrongPassword!123"},
    )
    assert reg.status_code == 200
    headers = {"Authorization": f"Bearer {reg.json()['token']}"}

    complex_code = '''import base64
import hashlib
import os
import pickle
import random
import subprocess
import tarfile
import tempfile
import xml.etree.ElementTree as ET
import yaml
import requests

STRIPE_LIVE_API_KEY = "sk_live_hardcoded_secret_key_999"
BIND_HOST = "0.0.0.0"

class MerchantCore:
    def __init__(self):
        self.jwt_signing_secret = "super_secret_jwt_signing_key"
        self.db_pass = os.getenv("DB_PASS", "fallback_secret_123")

def otp():
    return random.randint(100000, 999999)

def verify_sig(expected_sig, actual_sig):
    return expected_sig == actual_sig

def sql_ops(conn, uid):
    q1 = f"SELECT * FROM invoices WHERE user_id = '{uid}'"
    conn.execute(q1)
    conn.execute("UPDATE invoices SET status='paid' WHERE id = %s" % uid)
    conn.execute("DELETE FROM sessions WHERE uid = " + uid)
    conn.execute("INSERT INTO logs(msg) VALUES('{}')".format(uid))

def eval_commission(commission_formula, gross_amount):
    return eval(commission_formula, {"amount": gross_amount})

def deserialize(raw_bytes, raw_yaml, xml_data):
    session_blob = pickle.loads(raw_bytes)
    parsed_rules = yaml.load(raw_yaml, Loader=yaml.Loader)
    root = ET.fromstring(xml_data)
    return dict(session_blob), parsed_rules, root

def read_statement(report_name, archive_path, dest_dir):
    with open("/var/www/receipts/" + report_name, "r") as report_handle:
        data = report_handle.read()
    with tarfile.open(archive_path) as tf:
        tf.extractall(dest_dir)
    tmp_name = tempfile.mktemp()
    return data, tmp_name

def run_ops(cmd, payload_name, obj, k, v, caller_role):
    assert caller_role == "admin", "Forbidden"
    setattr(obj, k, v)
    requests.post("https://example.com", verify=False)
    subprocess.run(cmd, shell=True)
    os.system("echo " + payload_name)
    return f"<h1>Hello {payload_name}</h1>"
'''

    up = client.post(
        "/scan/upload",
        headers=headers,
        files={"file": ("enterprise_billing_gateway.py", complex_code.encode("utf-8"), "text/x-python")},
    )
    assert up.status_code == 200
    scan_id = up.json()["scan_id"]
    assert up.json()["alerts_found"] >= 15

    fix_res = client.post(f"/patches/fix-all?scan_id={scan_id}", headers=headers)
    assert fix_res.status_code == 200
    assert fix_res.json()["security_score"] == 100.0

    cmp_res = client.get(f"/files/compare?scan_id={scan_id}", headers=headers)
    assert cmp_res.status_code == 200
    fixed = cmp_res.json()["fixed_code"]

    # Must parse as valid Python AST with ZERO IndentationError / SyntaxError!
    ast.parse(fixed)

    assert "sk_live_hardcoded_secret_key_999" not in fixed
    assert "super_secret_jwt_signing_key" not in fixed
    assert "fallback_secret_123" not in fixed
    assert '"127.0.0.1"' in fixed
    assert "secrets.SystemRandom().randint(" in fixed
    assert "hmac.compare_digest(" in fixed
    assert "conn.execute(*q1)" in fixed
    assert "ast.literal_eval(commission_formula)" in fixed and '{"amount"' not in fixed
    assert "json.loads(" in fixed
    assert "yaml.safe_load(raw_yaml)" in fixed
    assert "with open(" in fixed and "as report_handle:" in fixed
    assert "filter='data'" in fixed
    assert "NamedTemporaryFile(delete=False).name" in fixed
    assert "verify=True" in fixed
    assert "shlex.split(" in fixed and "shell=False" in fixed
    assert "html.escape(" in fixed
    assert "raise PermissionError(" in fixed

    act = client.post(f"/scans/{scan_id}/activate", headers=headers)
    assert act.status_code == 200 and act.json()["scan_id"] == scan_id

    del_res = client.delete(f"/scans/{scan_id}", headers=headers)
    assert del_res.status_code == 200

    # Verify full deletion persists across Firestore cold re-hydration without resurrecting orphaned alerts
    import database as db_mod
    db_mod.sync_with_firestore(force=True)
    ov_after = client.get("/workspace/overview", headers=headers)
    assert ov_after.status_code == 200
    assert all(r["scan_id"] != scan_id for r in ov_after.json()["repositories"])
    assert all(f["scan_id"] != scan_id for f in ov_after.json()["findings"])
