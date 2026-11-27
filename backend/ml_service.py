# backend/ml_service.py
from typing import List, Set
from sqlalchemy.orm import Session

try:
    import models
    from text_ml import cluster_texts
except ModuleNotFoundError:
    from backend import models
    from backend.text_ml import cluster_texts

CWE_EXPLOITABILITY_BOOST = {
    "CWE-89": 3.5, "CWE-78": 4.0, "CWE-94": 3.5, "CWE-798": 3.0,
    "CWE-22": 2.5, "CWE-79": 2.5, "CWE-502": 3.0, "CWE-327": 1.5, "CWE-295": 1.5,
}
SEVERITY_WEIGHTS = {"LOW": 2.0, "MEDIUM": 5.0, "HIGH": 10.0, "CRITICAL": 15.0}
CONFIDENCE_MULT = {"LOW": 0.85, "MEDIUM": 1.0, "HIGH": 1.15}


def _compute_cluster_labels(corpus: List[str]) -> List[int]:
    if len(corpus) < 2:
        return list(range(len(corpus)))
    try:
        from sklearn.cluster import AgglomerativeClustering
        from sklearn.feature_extraction.text import TfidfVectorizer
        matrix = TfidfVectorizer(stop_words="english").fit_transform(corpus).toarray()
        return AgglomerativeClustering(
            n_clusters=None, distance_threshold=0.75, metric="euclidean", linkage="ward"
        ).fit_predict(matrix).tolist()
    except Exception:
        return cluster_texts(corpus, sim_threshold=0.45)


def run_intelligence_pipeline(db: Session, scan_id: int | None = None):
    """Scores alerts by severity/confidence/CWE and clusters duplicate patterns."""
    query = db.query(models.Alert).outerjoin(models.RiskAssessment).filter(models.RiskAssessment.alert_id.is_(None))
    if scan_id is not None:
        query = query.filter(models.Alert.scan_id == scan_id)

    alerts: List[models.Alert] = query.all()
    if not alerts:
        return

    corpus = [f"{a.rule_id} {a.cwe} {a.description or ''} {a.code_snippet or ''}" for a in alerts]
    cluster_labels = _compute_cluster_labels(corpus)

    cluster_members: dict[int, list[int]] = {}
    for idx, label in enumerate(cluster_labels):
        cluster_members.setdefault(label, []).append(alerts[idx].alert_id)

    for idx, alert in enumerate(alerts):
        sev = (alert.raw_severity or "MEDIUM").upper()
        conf = (alert.confidence or "MEDIUM").upper()
        cwe_boost = CWE_EXPLOITABILITY_BOOST.get((alert.cwe or "").upper(), 1.0)
        priority_score = round(SEVERITY_WEIGHTS.get(sev, 4.0) * CONFIDENCE_MULT.get(conf, 1.0) + cwe_boost, 2)

        siblings = cluster_members.get(cluster_labels[idx], [alert.alert_id])
        cluster_rep_id = siblings[0]
        is_duplicate = len(siblings) > 1 and alert.alert_id != cluster_rep_id

        rationale = (
            f"ML Priority {priority_score}/21.5 — {sev} severity ({conf} confidence) "
            f"with {alert.cwe} weight (+{cwe_boost}). "
            + (f"Grouped with Alert #{cluster_rep_id} ({len(siblings)} similar patterns)." if len(siblings) > 1 else "Unique vector.")
        )

        db.add(models.RiskAssessment(
            alert_id=alert.alert_id,
            predicted_cwe=alert.cwe,
            predicted_severity=sev,
            priority_score=priority_score,
            explanation=rationale,
            model_version="v2.1-tfidf-risk",
        ))
        db.add(models.AlertCluster(
            representative_alert_id=cluster_rep_id,
            similarity_score=0.92 if is_duplicate else 1.0,
            status="Clustered_Sibling" if is_duplicate else "Primary_Vector",
        ))
    db.commit()


def calculate_security_score(alerts: List[models.Alert], approved_alert_ids: Set[int]) -> float:
    if not alerts:
        return 100.0
    penalty_map = {"CRITICAL": 22.0, "HIGH": 14.0, "MEDIUM": 7.0, "LOW": 3.0}
    total_penalty = sum(
        penalty_map.get((a.raw_severity or "MEDIUM").upper(), 5.0)
        for a in alerts if a.alert_id not in approved_alert_ids
    )
    return round(max(5.0, min(100.0, 100.0 - total_penalty)), 1)
