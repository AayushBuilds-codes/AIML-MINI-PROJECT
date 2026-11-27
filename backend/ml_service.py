# backend/ml_service.py
from typing import List, Set
from sqlalchemy.orm import Session
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.cluster import AgglomerativeClustering
import numpy as np

try:
    import models
except ModuleNotFoundError:
    from backend import models


CWE_EXPLOITABILITY_BOOST = {
    "CWE-89": 3.5,   # SQL Injection
    "CWE-78": 4.0,   # OS Command Injection
    "CWE-94": 3.5,   # Code Injection
    "CWE-798": 3.0,  # Hardcoded Credentials
    "CWE-22": 2.5,   # Path Traversal
    "CWE-79": 2.5,   # XSS
    "CWE-502": 3.0,  # Insecure Deserialization
    "CWE-327": 1.5,  # Weak Crypto
    "CWE-295": 1.5,  # TLS Validation
}

SEVERITY_WEIGHTS = {
    "LOW": 2.0,
    "MEDIUM": 5.0,
    "HIGH": 10.0,
    "CRITICAL": 15.0,
}

CONFIDENCE_MULT = {
    "LOW": 0.85,
    "MEDIUM": 1.0,
    "HIGH": 1.15,
}


def run_intelligence_pipeline(db: Session, scan_id: int | None = None):
    """
    Scores new alerts using severity, confidence, and CWE exploitability,
    and performs TF-IDF + Agglomerative Clustering to identify duplicate/related patterns.
    """
    query = (
        db.query(models.Alert)
        .outerjoin(models.RiskAssessment)
        .filter(models.RiskAssessment.alert_id.is_(None))
    )
    if scan_id is not None:
        query = query.filter(models.Alert.scan_id == scan_id)

    alerts: List[models.Alert] = query.all()
    if not alerts:
        return

    # Cluster alerts via TF-IDF + AgglomerativeClustering
    cluster_labels = [i for i in range(len(alerts))]
    if len(alerts) >= 2:
        try:
            corpus = [
                f"{a.rule_id} {a.cwe} {a.description or ''} {a.code_snippet or ''}"
                for a in alerts
            ]
            matrix = TfidfVectorizer(stop_words="english").fit_transform(corpus).toarray()
            clustering = AgglomerativeClustering(
                n_clusters=None,
                distance_threshold=0.75,
                metric="euclidean",
                linkage="ward",
            )
            cluster_labels = clustering.fit_predict(matrix).tolist()
        except Exception:
            cluster_labels = [i for i in range(len(alerts))]

    # Map cluster label -> representative alert & cluster size
    cluster_members = {}
    for idx, label in enumerate(cluster_labels):
        cluster_members.setdefault(label, []).append(alerts[idx].alert_id)

    for idx, alert in enumerate(alerts):
        sev = (alert.raw_severity or "MEDIUM").upper()
        conf = (alert.confidence or "MEDIUM").upper()
        base = SEVERITY_WEIGHTS.get(sev, 4.0)
        mult = CONFIDENCE_MULT.get(conf, 1.0)
        cwe_boost = CWE_EXPLOITABILITY_BOOST.get((alert.cwe or "").upper(), 1.0)

        label = cluster_labels[idx]
        siblings = cluster_members.get(label, [alert.alert_id])
        cluster_rep_id = siblings[0]
        is_duplicate = len(siblings) > 1 and alert.alert_id != cluster_rep_id
        priority_score = round(base * mult + cwe_boost, 2)

        rationale = (
            f"ML Priority {priority_score}/21.5 — {sev} severity ({conf} confidence) "
            f"with {alert.cwe} exploitability weight (+{cwe_boost}). "
            + (
                f"Grouped with Alert #{cluster_rep_id} ({len(siblings)} similar patterns)."
                if len(siblings) > 1
                else "Unique attack vector in this scan."
            )
        )

        risk = models.RiskAssessment(
            alert_id=alert.alert_id,
            predicted_cwe=alert.cwe,
            predicted_severity=sev,
            priority_score=priority_score,
            explanation=rationale,
            model_version="v2.1-tfidf-risk",
        )
        db.add(risk)

        cluster = models.AlertCluster(
            representative_alert_id=cluster_rep_id,
            similarity_score=round(float(0.92 if is_duplicate else 1.0), 2),
            status="Clustered_Sibling" if is_duplicate else "Primary_Vector",
        )
        db.add(cluster)

    db.commit()


def calculate_security_score(alerts: List[models.Alert], approved_alert_ids: Set[int]) -> float:
    """Computes a 0-100 posture score where unresolved severe alerts reduce the score."""
    if not alerts:
        return 100.0
    penalty_map = {"CRITICAL": 22.0, "HIGH": 14.0, "MEDIUM": 7.0, "LOW": 3.0}
    total_penalty = 0.0
    for alert in alerts:
        if alert.alert_id in approved_alert_ids:
            continue
        sev = (alert.raw_severity or "MEDIUM").upper()
        total_penalty += penalty_map.get(sev, 5.0)
    return round(max(5.0, min(100.0, 100.0 - total_penalty)), 1)
