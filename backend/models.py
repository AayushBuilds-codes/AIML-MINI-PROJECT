# backend/models.py
from sqlalchemy import Column, Integer, String, Float, Text, ForeignKey, DateTime, Boolean
from sqlalchemy.sql import func
try:
    from database import Base
except ModuleNotFoundError:
    from backend.database import Base


class User(Base):
    __tablename__ = "users"

    user_id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=False)
    avatar_url = Column(String, nullable=True)
    password_hash = Column(String, nullable=True)
    auth_provider = Column(String, default="local", nullable=False)  # local | google | demo
    google_sub = Column(String, unique=True, nullable=True, index=True)
    role = Column(String, default="Security Engineer", nullable=False)
    cloud_tier = Column(String, default="Aura Cloud Vault", nullable=False)
    preferences_json = Column(Text, default='{"auto_offload_cold_data": true, "cache_ttl_seconds": 900, "theme": "aura-borealis"}')
    recovery_key_hash = Column(String, nullable=True)
    reset_otp_hash = Column(String, nullable=True)
    reset_otp_expires_at = Column(DateTime(timezone=True), nullable=True)
    failed_login_attempts = Column(Integer, default=0, nullable=False)
    locked_until = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    last_login_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ScanSession(Base):
    __tablename__ = "scan_sessions"

    scan_id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"), index=True, nullable=False)
    filename = Column(String, nullable=False)
    language = Column(String, default="Unknown")
    file_hash = Column(String, index=True, nullable=False)
    file_path = Column(String, nullable=True)
    line_count = Column(Integer, default=0)
    byte_size = Column(Integer, default=0)
    security_score = Column(Float, default=100.0)
    alerts_count = Column(Integer, default=0)
    fixed_count = Column(Integer, default=0)
    scanner_used = Column(String, default="Hybrid-SAST")
    cache_hit = Column(Boolean, default=False)
    cloud_offloaded = Column(Boolean, default=False)
    cloud_artifact_key = Column(String, nullable=True)
    status = Column(String, default="Active")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class CloudArtifact(Base):
    __tablename__ = "cloud_artifacts"

    artifact_id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"), index=True, nullable=False)
    scan_id = Column(Integer, ForeignKey("scan_sessions.scan_id"), index=True, nullable=True)
    artifact_type = Column(String, nullable=False)  # raw_source | fixed_source | sarif_report | cold_archive
    filename = Column(String, nullable=False)
    storage_provider = Column(String, default="aura_cloud_vault", nullable=False)
    cloud_key = Column(String, unique=True, index=True, nullable=False)
    compressed_bytes = Column(Integer, default=0)
    original_bytes = Column(Integer, default=0)
    checksum = Column(String, nullable=False)
    payload_b64 = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class AuditLog(Base):
    __tablename__ = "audit_logs"

    log_id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"), index=True, nullable=False)
    scan_id = Column(Integer, ForeignKey("scan_sessions.scan_id"), index=True, nullable=True)
    action = Column(String, nullable=False)
    category = Column(String, default="PIPELINE")
    details = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


# 1. Alert Table
class Alert(Base):
    __tablename__ = "alerts"

    alert_id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"), index=True, nullable=True)
    scan_id = Column(Integer, ForeignKey("scan_sessions.scan_id"), index=True, nullable=True)
    scanner = Column(String, index=True)
    rule_id = Column(String)
    cwe = Column(String)
    cve = Column(String, nullable=True)
    file_path = Column(String)
    line = Column(Integer)
    raw_severity = Column(String)
    confidence = Column(String)
    language = Column(String, nullable=True)
    start_line = Column(Integer, nullable=True)
    end_line = Column(Integer, nullable=True)
    description = Column(Text, nullable=True)
    code_snippet = Column(Text, nullable=True)
    timestamp = Column(DateTime(timezone=True), server_default=func.now())


# 2. AlertCluster Table
class AlertCluster(Base):
    __tablename__ = "alert_clusters"

    cluster_id = Column(Integer, primary_key=True, index=True)
    representative_alert_id = Column(Integer, ForeignKey("alerts.alert_id"))
    similarity_score = Column(Float)
    status = Column(String)


# 3. RiskAssessment Table
class RiskAssessment(Base):
    __tablename__ = "risk_assessments"

    alert_id = Column(Integer, ForeignKey("alerts.alert_id"), primary_key=True)
    predicted_cwe = Column(String)
    predicted_severity = Column(String)
    priority_score = Column(Float)
    explanation = Column(Text)
    model_version = Column(String, default="v2.0")


# 4. PatchCandidate Table
class PatchCandidate(Base):
    __tablename__ = "patch_candidates"

    patch_id = Column(Integer, primary_key=True, index=True)
    alert_id = Column(Integer, ForeignKey("alerts.alert_id"))
    diff = Column(Text)
    context_hash = Column(String)
    generation_method = Column(String)
    confidence = Column(String)
    status = Column(String)
    explanation = Column(Text, nullable=True)


# 5. ValidationRun Table
class ValidationRun(Base):
    __tablename__ = "validation_runs"

    run_id = Column(Integer, primary_key=True, index=True)
    patch_id = Column(Integer, ForeignKey("patch_candidates.patch_id"))
    lint_result = Column(String)
    test_result = Column(String)
    scan_result = Column(String)
    policy_result = Column(String)
    environment_hash = Column(String, nullable=True)


# 6. ReviewDecision Table
class ReviewDecision(Base):
    __tablename__ = "review_decisions"

    review_id = Column(Integer, primary_key=True, index=True)
    patch_id = Column(Integer, ForeignKey("patch_candidates.patch_id"))
    reviewer_role = Column(String)
    decision = Column(String)
    comments = Column(Text, nullable=True)
    timestamp = Column(DateTime(timezone=True), server_default=func.now())


# 7. Dynamic Knowledge Base for LLM Website Assistant
class KnowledgeEntry(Base):
    __tablename__ = "knowledge_entries"

    entry_id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"), index=True, nullable=True)
    title = Column(String, nullable=False)
    category = Column(String, default="Website Guide", nullable=False)
    content = Column(Text, nullable=False)
    keywords = Column(String, nullable=True)
    source = Column(String, default="trained", nullable=False)  # seeded | trained | feedback | auto_learned
    hit_count = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


# 8. Assistant Chat History
class AssistantMessage(Base):
    __tablename__ = "assistant_messages"

    msg_id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"), index=True, nullable=True)
    session_key = Column(String, index=True, nullable=False)
    role = Column(String, nullable=False)  # user | assistant
    content = Column(Text, nullable=False)
    sources_json = Column(Text, nullable=True)
    feedback = Column(Integer, nullable=True)  # 1 | -1
    created_at = Column(DateTime(timezone=True), server_default=func.now())


# 9. Dynamically Trained Security Detection & Remediation Rules
class CustomSecurityRule(Base):
    __tablename__ = "custom_security_rules"

    custom_rule_id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"), index=True, nullable=True)
    rule_name = Column(String, nullable=False)
    cwe = Column(String, default="CWE-Custom", nullable=False)
    severity = Column(String, default="HIGH", nullable=False)
    language = Column(String, default="all", nullable=False)
    pattern = Column(Text, nullable=False)
    replacement_code = Column(Text, nullable=False)
    description = Column(Text, nullable=True)
    hit_count = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
