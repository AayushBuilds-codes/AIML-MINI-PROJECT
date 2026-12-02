import type {
  AuthConfig,
  UserProfile,
  QueueItem,
  ScanSummary,
  FileComparison,
  CacheStats,
  CloudStats,
  CloudArtifactItem,
  AuditLogItem,
  SampleFile,
  PatchResult,
  SystemCheckResponse,
  AssistantMessageItem,
  KnowledgeEntryItem,
  WorkspaceOverviewResponse,
} from "./types";
import { signOutFirebase } from "./firebase";

export function getApiUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") {
      return "/api";
    }
  }
  return "http://127.0.0.1:8000";
}

export const API_URL = getApiUrl();

const TOKEN_STORAGE_KEY = "aura_auth_token";
const CLIENT_CACHE_PREFIX = "aura_cache_v1:";

/**
 * Client-side Cache Memory (L0 Browser Memory + sessionStorage)
 * Works alongside Backend L1/L2 Cache Memory so switching tabs,
 * re-inspecting scans, and reading sample templates is instantaneous.
 */
class ClientCacheMemory {
  private memory = new Map<string, { value: unknown; expiresAt: number }>();
  public hits = 0;
  public misses = 0;

  get<T>(key: string): T | null {
    const now = Date.now();
    const memEntry = this.memory.get(key);
    if (memEntry) {
      if (memEntry.expiresAt > now) {
        this.hits++;
        return memEntry.value as T;
      }
      this.memory.delete(key);
    }

    if (typeof window !== "undefined") {
      try {
        const raw = window.sessionStorage.getItem(CLIENT_CACHE_PREFIX + key);
        if (raw) {
          const parsed = JSON.parse(raw) as { value: T; expiresAt: number };
          if (parsed.expiresAt > now) {
            this.memory.set(key, parsed);
            this.hits++;
            return parsed.value;
          }
          window.sessionStorage.removeItem(CLIENT_CACHE_PREFIX + key);
        }
      } catch {
        // Ignore storage quota errors
      }
    }

    this.misses++;
    return null;
  }

  set<T>(key: string, value: T, ttlMs = 120_000) {
    const entry = { value, expiresAt: Date.now() + ttlMs };
    this.memory.set(key, entry);
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(CLIENT_CACHE_PREFIX + key, JSON.stringify(entry));
      } catch {
        // Ignore storage quota errors; cold data belongs in Cloud Vault anyway
      }
    }
  }

  invalidatePrefix(prefix: string) {
    for (const k of Array.from(this.memory.keys())) {
      if (k.startsWith(prefix)) this.memory.delete(k);
    }
    if (typeof window !== "undefined") {
      try {
        for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
          const storageKey = window.sessionStorage.key(i);
          if (storageKey?.startsWith(CLIENT_CACHE_PREFIX + prefix)) {
            window.sessionStorage.removeItem(storageKey);
          }
        }
      } catch {
        // ignore
      }
    }
  }

  clearAll() {
    this.memory.clear();
    if (typeof window !== "undefined") {
      try {
        for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
          const storageKey = window.sessionStorage.key(i);
          if (storageKey?.startsWith(CLIENT_CACHE_PREFIX)) {
            window.sessionStorage.removeItem(storageKey);
          }
        }
      } catch {
        // ignore
      }
    }
  }

  getStats() {
    const total = this.hits + this.misses;
    return {
      entries: this.memory.size,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? Math.round((this.hits / total) * 100) : 0,
    };
  }
}

export const clientCache = new ClientCacheMemory();

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function downloadAuthenticatedFile(path: string, fallbackFilename: string): Promise<void> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(`${getApiUrl()}${path}`, {
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] || fallbackFilename;
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${getApiUrl()}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  if (res.status === 401) {
    setStoredToken(null);
    clientCache.clearAll();
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { detail: text };
  }

  if (!res.ok) {
    const msg = typeof data.detail === "string" ? data.detail : `Request failed (${res.status})`;
    throw new Error(msg);
  }

  return data as T;
}

export const api = {
  getAuthConfig: () => apiFetch<AuthConfig>("/auth/config"),

  updateGoogleConfig: (googleClientId: string, googleClientSecret?: string) =>
    apiFetch<{ status: string; google_oauth_enabled: boolean; google_client_id: string }>(
      "/auth/config/google",
      {
        method: "POST",
        body: JSON.stringify({
          google_client_id: googleClientId,
          google_client_secret: googleClientSecret || undefined,
        }),
      }
    ),

  getSystemCheck: () => apiFetch<SystemCheckResponse>("/system/check"),

  assistantChat: (message: string, sessionKey = "public", currentPage = "/") =>
    apiFetch<{
      status: string;
      msg_id: number;
      role: "assistant";
      content: string;
      model_used: string;
      sources: AssistantMessageItem["sources"];
    }>("/assistant/chat", {
      method: "POST",
      body: JSON.stringify({ message, session_key: sessionKey, current_page: currentPage }),
    }),

  assistantHistory: (sessionKey = "public") =>
    apiFetch<{ status: string; messages: AssistantMessageItem[] }>(
      `/assistant/history?session_key=${encodeURIComponent(sessionKey)}`
    ),

  assistantKnowledge: () =>
    apiFetch<{ status: string; entries: KnowledgeEntryItem[] }>("/assistant/knowledge"),

  assistantTrain: (payload: {
    title: string;
    category: string;
    content: string;
    keywords?: string;
    scope?: "account" | "global";
  }) =>
    apiFetch<{ status: string; entry: KnowledgeEntryItem }>("/assistant/train", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  assistantFeedback: (msgId: number, rating: number, correction?: string) =>
    apiFetch<{ status: string; msg_id: number; feedback: number; learned_entry_id?: number | null }>(
      "/assistant/feedback",
      {
        method: "POST",
        body: JSON.stringify({ msg_id: msgId, rating, correction }),
      }
    ),

  assistantDeleteKnowledge: (entryId: number) =>
    apiFetch<{ status: string }>(`/assistant/knowledge/${entryId}`, { method: "DELETE" }),

  register: async (name: string, email: string, password: string) => {
    const res = await apiFetch<{
      status: string;
      token: string;
      recovery_key?: string;
      user: UserProfile;
    }>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    setStoredToken(res.token);
    clientCache.clearAll();
    return res;
  },

  forgotPassword: (email: string) =>
    apiFetch<{ status: string; email_otp_sent: boolean; message: string }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),

  resetPassword: (email: string, recoveryCode: string, newPassword: string) =>
    apiFetch<{ status: string; message: string }>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ email, recovery_code: recoveryCode, new_password: newPassword }),
    }),

  regenerateRecoveryKey: () =>
    apiFetch<{ status: string; recovery_key: string }>("/auth/recovery-key/regenerate", {
      method: "POST",
    }),

  login: async (email: string, password: string) => {
    const res = await apiFetch<{ status: string; token: string; user: UserProfile }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    clientCache.clearAll();
    return res;
  },

  loginGoogle: async (payload: { id_token?: string; access_token?: string; code?: string }) => {
    const res = await apiFetch<{ status: string; created: boolean; token: string; user: UserProfile }>("/auth/google", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setStoredToken(res.token);
    clientCache.clearAll();
    return res;
  },

  loginFirebase: async (idToken: string, name?: string) => {
    const res = await apiFetch<{ status: string; created: boolean; token: string; user: UserProfile }>(
      "/auth/firebase",
      {
        method: "POST",
        body: JSON.stringify({ id_token: idToken, name: name || undefined }),
      }
    );
    setStoredToken(res.token);
    clientCache.clearAll();
    return res;
  },

  loginDemo: async () => {
    const res = await apiFetch<{ status: string; token: string; user: UserProfile }>("/auth/demo", {
      method: "POST",
    });
    setStoredToken(res.token);
    clientCache.clearAll();
    return res;
  },

  logout: async () => {
    try {
      await Promise.allSettled([apiFetch("/auth/logout", { method: "POST" }), signOutFirebase()]);
    } finally {
      setStoredToken(null);
      clientCache.clearAll();
    }
  },

  me: () =>
    apiFetch<{ status: string; user: UserProfile; cloud_stats: CloudStats; scan_count: number }>("/auth/me"),

  updateProfile: (payload: { name?: string; role?: string; preferences?: Record<string, unknown> }) =>
    apiFetch<{ status: string; user: UserProfile }>("/auth/profile", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  getSamples: async () => {
    const cached = clientCache.get<{ status: string; samples: SampleFile[] }>("samples");
    if (cached) return cached;
    const data = await apiFetch<{ status: string; samples: SampleFile[] }>("/samples");
    clientCache.set("samples", data, 300_000);
    return data;
  },

  seedSampleWorkspace: async () => {
    const res = await apiFetch<{ status: string; seeded_count: number }>("/samples/seed-workspace", {
      method: "POST",
    });
    clientCache.invalidatePrefix("queue:");
    clientCache.invalidatePrefix("scans");
    return res;
  },

  getWorkspaceOverview: () => apiFetch<WorkspaceOverviewResponse>("/workspace/overview"),

  uploadScan: async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    const res = await apiFetch<{
      status: string;
      scan_id: number;
      alerts_found: number;
      security_score: number;
      filename: string;
      language: { language: string; language_id: string };
      cache_hit: boolean;
      latency_ms: number;
      cloud_artifact_key: string;
    }>("/scan/upload", { method: "POST", body: formData });
    clientCache.invalidatePrefix("queue:");
    clientCache.invalidatePrefix("scans");
    return res;
  },

  scanSnippet: async (filename: string, code: string) => {
    const res = await apiFetch<{
      status: string;
      scan_id: number;
      alerts_found: number;
      security_score: number;
      filename: string;
      language: { language: string; language_id: string };
      cache_hit: boolean;
      latency_ms: number;
      cloud_artifact_key: string;
    }>("/scan/snippet", {
      method: "POST",
      body: JSON.stringify({ filename, code }),
    });
    clientCache.invalidatePrefix("queue:");
    clientCache.invalidatePrefix("scans");
    return res;
  },

  listScans: async () => {
    const cached = clientCache.get<{ status: string; scans: ScanSummary[] }>("scans");
    if (cached) return { ...cached, client_cache_hit: true };
    const data = await apiFetch<{ status: string; scans: ScanSummary[] }>("/scans");
    clientCache.set("scans", data, 20_000);
    return { ...data, client_cache_hit: false };
  },

  activateScan: async (scanId: number) => {
    const res = await apiFetch<{ status: string; scan_id: number }>(`/scans/${scanId}/activate`, {
      method: "POST",
    });
    clientCache.invalidatePrefix("queue:");
    return res;
  },

  deleteScan: async (scanId: number) => {
    const res = await apiFetch<{ status: string }>(`/scans/${scanId}`, { method: "DELETE" });
    clientCache.invalidatePrefix("queue:");
    clientCache.invalidatePrefix("scans");
    return res;
  },

  getQueue: async (scanId?: number) => {
    const key = `queue:${scanId ?? "active"}`;
    const cached = clientCache.get<{
      status: string;
      scan: ScanSummary | null;
      queue: QueueItem[];
      cache_hit: boolean;
    }>(key);
    if (cached) return { ...cached, client_cache_hit: true };
    const query = scanId ? `?scan_id=${scanId}` : "";
    const data = await apiFetch<{
      status: string;
      scan: ScanSummary | null;
      queue: QueueItem[];
      cache_hit: boolean;
    }>(`/alerts/queue${query}`);
    clientCache.set(key, data, 15_000);
    return { ...data, client_cache_hit: false };
  },

  getComparison: (scanId?: number) => {
    const query = scanId ? `?scan_id=${scanId}` : "";
    return apiFetch<FileComparison>(`/files/compare${query}`);
  },

  generatePatch: async (alertId: number, force = false) => {
    const res = await apiFetch<{
      status: string;
      patch_id: number;
      diff: string;
      patch_status: string;
      generation_method?: string;
      explanation?: string;
    }>(`/patches/generate?alert_id=${alertId}&force=${force}`, { method: "POST" });
    clientCache.invalidatePrefix("queue:");
    return res;
  },

  validatePatch: async (patchId: number) => {
    const res = await apiFetch<{
      status: string;
      patch_id: number;
      lint_result: string;
      final_status: string;
    }>(`/patches/validate?patch_id=${patchId}`, { method: "POST" });
    clientCache.invalidatePrefix("queue:");
    return res;
  },

  applyCustomPatch: async (alertId: number, replacementCode: string, explanation?: string) => {
    const res = await apiFetch<{ status: string; patch: PatchResult }>("/patches/custom", {
      method: "POST",
      body: JSON.stringify({ alert_id: alertId, replacement_code: replacementCode, explanation }),
    });
    clientCache.invalidatePrefix("queue:");
    return res;
  },

  fixAll: async (scanId?: number) => {
    const query = scanId ? `?scan_id=${scanId}` : "";
    const res = await apiFetch<{
      status: string;
      patches: Record<string, PatchResult>;
      security_score: number;
    }>(`/patches/fix-all${query}`, { method: "POST" });
    clientCache.invalidatePrefix("queue:");
    clientCache.invalidatePrefix("scans");
    return res;
  },

  reviewDecision: async (patchId: number, decision: "approve" | "reject") => {
    const res = await apiFetch<{
      status: string;
      patch_id: number;
      final_status: string;
      security_score: number;
    }>(`/reviews/decision?patch_id=${patchId}&decision=${decision}`, { method: "POST" });
    clientCache.invalidatePrefix("queue:");
    clientCache.invalidatePrefix("scans");
    return res;
  },

  getCacheStats: () => apiFetch<{ status: string; cache: CacheStats }>("/cache/stats"),

  clearCache: async (namespace?: string) => {
    clientCache.clearAll();
    const query = namespace ? `?namespace=${encodeURIComponent(namespace)}` : "";
    return apiFetch<{ status: string; removed_entries: number; cache: CacheStats }>(`/cache/clear${query}`, {
      method: "POST",
    });
  },

  getCloudArtifacts: () =>
    apiFetch<{ status: string; stats: CloudStats; artifacts: CloudArtifactItem[] }>("/cloud/artifacts"),

  offloadScan: async (scanId: number) => {
    const res = await apiFetch<{ status: string; scan_id: number; cloud: CloudStats }>(
      `/cloud/offload/${scanId}`,
      { method: "POST" }
    );
    clientCache.invalidatePrefix("queue:");
    clientCache.invalidatePrefix("scans");
    return res;
  },

  deleteCloudArtifact: (artifactId: number) =>
    apiFetch<{ status: string }>(`/cloud/artifacts/${artifactId}`, { method: "DELETE" }),

  getAuditLogs: (limit = 30) => apiFetch<{ status: string; logs: AuditLogItem[] }>(`/audit/logs?limit=${limit}`),

  downloadFixedFile: (scanId?: number, filename = "hardened_source.txt") => {
    const query = scanId ? `?scan_id=${scanId}` : "";
    return downloadAuthenticatedFile(`/files/download${query}`, filename);
  },

  exportSecurityReport: (format: "json" | "sarif" | "markdown", scanId?: number, filename?: string) => {
    const params = new URLSearchParams({ format });
    if (scanId) params.set("scan_id", String(scanId));
    const ext = format === "sarif" ? "sarif.json" : format === "markdown" ? "md" : "json";
    return downloadAuthenticatedFile(`/files/export?${params.toString()}`, filename || `security-report.${ext}`);
  },

  downloadCloudArtifact: (artifactId: number, filename = "artifact.txt") =>
    downloadAuthenticatedFile(`/cloud/artifacts/${artifactId}/download`, filename),
};
