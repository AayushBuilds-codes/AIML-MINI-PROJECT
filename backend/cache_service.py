# backend/cache_service.py
"""Lightweight in-memory rate-limit & cache-disabled compatibility layer."""
from __future__ import annotations

import time
from typing import Any, Dict, Optional


class HybridCacheMemory:
    def __init__(self, max_entries: int = 512, default_ttl: int = 900):
        self.max_entries = max_entries
        self.default_ttl = default_ttl
        self._ephemeral: Dict[str, tuple[float, Any]] = {}

    def get(self, key: str, namespace: str = "default") -> Optional[Any]:
        if namespace != "auth_rl":
            return None
        item = self._ephemeral.get(f"{namespace}:{key}")
        if not item:
            return None
        exp, val = item
        if exp and exp < time.time():
            self._ephemeral.pop(f"{namespace}:{key}", None)
            return None
        return val

    def set(self, key: str, value: Any, namespace: str = "default", ttl: Optional[int] = None) -> None:
        if namespace != "auth_rl":
            return
        exp = time.time() + (ttl if ttl is not None else self.default_ttl)
        self._ephemeral[f"{namespace}:{key}"] = (exp, value)

    def invalidate_prefix(self, prefix: str) -> int:
        return 0

    def clear(self, namespace: Optional[str] = None, user_id: Optional[int] = None) -> int:
        if namespace is None:
            count = len(self._ephemeral)
            self._ephemeral.clear()
            return count
        keys = [k for k in self._ephemeral if k.startswith(f"{namespace}:")]
        for k in keys:
            self._ephemeral.pop(k, None)
        return len(keys)

    def stats(self, user_id: Optional[int] = None) -> Dict[str, Any]:
        return {
            "tier_mode": "DISABLED_PER_ACCOUNT_FIRESTORE",
            "l1_entries": 0,
            "max_entries": 0,
            "memory_bytes": 0,
            "hits": 0,
            "misses": 0,
            "hit_rate_pct": 0.0,
            "l2_connected": False,
            "namespaces": {},
            "keys": [],
        }


cache_memory = HybridCacheMemory()
