# backend/text_ml.py
"""
Lightweight pure-Python TF-IDF, cosine similarity, and threshold clustering.
Used automatically when scikit-learn/numpy are omitted (e.g., serverless bundles < 250MB).
"""
import math
import re
from collections import Counter
from typing import Dict, List

_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "into", "your", "you", "can", "use", "using", "not", "but", "all", "any",
    "how", "what", "when", "where", "which", "who", "why", "will", "have", "has",
}


def _tokenize(text: str) -> List[str]:
    return [t for t in re.findall(r"[a-z0-9_]+", text.lower()) if len(t) > 1 and t not in _STOPWORDS]


def tfidf_vectors(docs: List[str]) -> List[Dict[str, float]]:
    tokenized = [_tokenize(d) for d in docs]
    n_docs = len(tokenized)
    df: Counter[str] = Counter()
    for tokens in tokenized:
        df.update(set(tokens))

    vectors: List[Dict[str, float]] = []
    for tokens in tokenized:
        if not tokens:
            vectors.append({})
            continue
        tf = Counter(tokens)
        total = float(len(tokens))
        vec: Dict[str, float] = {}
        norm_sq = 0.0
        for term, count in tf.items():
            idf = math.log((1.0 + n_docs) / (1.0 + df[term])) + 1.0
            val = (count / total) * idf
            vec[term] = val
            norm_sq += val * val
        norm = math.sqrt(norm_sq) or 1.0
        for term in vec:
            vec[term] /= norm
        vectors.append(vec)
    return vectors


def cosine_sim(v1: Dict[str, float], v2: Dict[str, float]) -> float:
    if not v1 or not v2:
        return 0.0
    if len(v1) > len(v2):
        v1, v2 = v2, v1
    return sum(val * v2.get(k, 0.0) for k, val in v1.items())


def cluster_texts(docs: List[str], sim_threshold: float = 0.45) -> List[int]:
    """Greedy single-pass cosine clustering returning cluster label per document."""
    vecs = tfidf_vectors(docs)
    labels = [-1] * len(docs)
    centroids: List[Dict[str, float]] = []
    for i, vec in enumerate(vecs):
        best_cid = -1
        best_sim = sim_threshold
        for cid, rep in enumerate(centroids):
            sim = cosine_sim(vec, rep)
            if sim >= best_sim:
                best_sim = sim
                best_cid = cid
        if best_cid == -1:
            best_cid = len(centroids)
            centroids.append(vec)
        labels[i] = best_cid
    return labels
