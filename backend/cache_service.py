# backend/cache_service.py
"""
Multi-tier Cache Memory Service for DevSecOps AI Engine.
- L1: Thread-safe In-Memory LRU + TTL Cache with byte accounting and hit/miss telemetry.
- L2: Optional Redis / Upstash distributed cache when a non-placeholder REDIS_URL is reachable.
"""
import json
import os
import sys
import threading
import time
from collections import OrderedDict
from typing import Any, Dict, List, Optional


class HybridCacheMemory:
    def __init__(self, max_entries: int = 512, default_ttl: int = 900):
        self.max_entries = max_entries
        self.default_ttl = default_ttl
        self._lock = threading.RLock()
        self._store: OrderedDict[str, Dict[str, Any]] = OrderedDict()
        self._hits = 0
        self._misses = 0
        self._evictions = 0
        self._l2_hits = 0
        self._writes = 0
        self._redis = None
        self._redis_status = "disabled"
        self._init_redis()

    def _init_redis(self):
        redis_url = os.getenv("REDIS_URL", "").strip()
        if not redis_url or "your_password" in redis_url or "your-upstash-url" in redis_url:
            self._redis_status = "l1_memory_only"
            return
        try:
            import redis
            client = redis.from_url(redis_url, decode_responses=True, socket_timeout=2, socket_connect_timeout=2)
            client.ping()
            self._redis = client
            self._redis_status = "connected_l2_redis"
        except Exception:
            self._redis = None
            self._redis_status = "l1_memory_fallback"

    def _estimate_bytes(self, value: Any) -> int:
        try:
            return len(json.dumps(value, default=str).encode("utf-8"))
        except Exception:
            return sys.getsizeof(value)

    def _purge_expired_locked(self):
        now = time.time()
        expired_keys = [k for k, v in self._store.items() if v["expires_at"] <= now]
        for key in expired_keys:
            self._store.pop(key, None)

    def get(self, key: str, namespace: str = "general") -> Optional[Any]:
        full_key = f"{namespace}:{key}"
        now = time.time()
        with self._lock:
            entry = self._store.get(full_key)
            if entry is not None:
                if entry["expires_at"] > now:
                    self._store.move_to_end(full_key)
                    entry["hits"] += 1
                    entry["last_accessed"] = now
                    self._hits += 1
                    return entry["value"]
                else:
                    self._store.pop(full_key, None)

        if self._redis is not None:
            try:
                raw = self._redis.get(full_key)
                if raw is not None:
                    val = json.loads(raw)
                    self.set(key, val, namespace=namespace, ttl=self.default_ttl)
                    with self._lock:
                        self._l2_hits += 1
                        self._hits += 1
                    return val
            except Exception:
                pass

        with self._lock:
            self._misses += 1
        return None

    def set(self, key: str, value: Any, namespace: str = "general", ttl: Optional[int] = None):
        full_key = f"{namespace}:{key}"
        ttl_sec = ttl if ttl is not None else self.default_ttl
        now = time.time()
        size_bytes = self._estimate_bytes(value)

        with self._lock:
            self._purge_expired_locked()
            if full_key in self._store:
                self._store.move_to_end(full_key)
            elif len(self._store) >= self.max_entries:
                self._store.popitem(last=False)
                self._evictions += 1

            self._store[full_key] = {
                "key": full_key,
                "namespace": namespace,
                "value": value,
                "size_bytes": size_bytes,
                "created_at": now,
                "last_accessed": now,
                "expires_at": now + ttl_sec,
                "ttl": ttl_sec,
                "hits": 0,
            }
            self._writes += 1

        if self._redis is not None:
            try:
                self._redis.setex(full_key, ttl_sec, json.dumps(value, default=str))
            except Exception:
                pass

    def invalidate_prefix(self, prefix: str):
        with self._lock:
            to_delete = [k for k in self._store if k.startswith(prefix)]
            for key in to_delete:
                self._store.pop(key, None)
            return len(to_delete)

    def clear(self, namespace: Optional[str] = None, user_id: Optional[int] = None) -> int:
        with self._lock:
            if namespace is None and user_id is None:
                count = len(self._store)
                self._store.clear()
                return count
            removed = 0
            for k in list(self._store.keys()):
                ns_match = namespace is None or k.startswith(f"{namespace}:")
                user_match = user_id is None or f":u{user_id}:" in k or k.endswith(f":u{user_id}")
                if ns_match and user_match:
                    self._store.pop(k, None)
                    removed += 1
            return removed

    def stats(self, user_id: Optional[int] = None) -> Dict[str, Any]:
        with self._lock:
            self._purge_expired_locked()
            now = time.time()
            entries: List[Dict[str, Any]] = []
            total_bytes = 0
            namespaces: Dict[str, int] = {}

            for k, item in reversed(list(self._store.items())):
                # Only expose shared scan/patch entries or entries scoped to the requesting user
                is_user_scoped = ":u" in k
                if user_id is not None and is_user_scoped and f":u{user_id}:" not in k and not k.endswith(f":u{user_id}"):
                    continue
                total_bytes += item["size_bytes"]
                ns = item["namespace"]
                namespaces[ns] = namespaces.get(ns, 0) + 1
                entries.append({
                    "key": k,
                    "namespace": ns,
                    "size_bytes": item["size_bytes"],
                    "hits": item["hits"],
                    "ttl_remaining": max(0, int(item["expires_at"] - now)),
                })

            total_lookups = self._hits + self._misses
            hit_rate = round((self._hits / total_lookups) * 100, 1) if total_lookups > 0 else 0.0

            return {
                "tier_mode": self._redis_status,
                "l1_entries": len(entries),
                "max_entries": self.max_entries,
                "memory_bytes": total_bytes,
                "hits": self._hits,
                "misses": self._misses,
                "l2_hits": self._l2_hits,
                "writes": self._writes,
                "evictions": self._evictions,
                "hit_rate_pct": hit_rate,
                "namespaces": namespaces,
                "recent_keys": entries[:20],
            }


cache_memory = HybridCacheMemory(max_entries=512, default_ttl=900)
