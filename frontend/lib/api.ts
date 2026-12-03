import type {
  AuthConfig,
  UserProfile,
  QueueItem,
  ScanSummary,
  FileComparison,
  AuditLogItem,
  SampleFile,
  PatchResult,
  SystemCheckResponse,
  AssistantMessageItem,
  WorkspaceOverviewResponse,
} from "./types";
import { getCurrentFirebaseIdToken, signOutFirebase } from "./firebase";

export function getApiUrl(): string {
  if (typeof window !== "undefined") {
    const desktopApi = (window as { __DEVSECOPS_DESKTOP_API__?: string }).__DEVSECOPS_DESKTOP_API__;
    if (desktopApi && desktopApi.trim()) {
      return desktopApi.trim().replace(/\/$/, "");
    }
  }
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/$/, "");
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    const isLocalBrowser = host === "localhost" || host === "127.0.0.1";
    const isLocalConfigured = Boolean(
      configured && (configured.includes("127.0.0.1") || configured.includes("localhost"))
    );
    if (configured && (!isLocalConfigured || isLocalBrowser)) {
      return configured;
    }
    if (host.endsWith(".web.app") || host.endsWith(".firebaseapp.com")) {
      return "https://aiml-mini-project-ochre.vercel.app/api";
    }
    if (!isLocalBrowser) {
      return "/api";
    }
  }
  return configured || "http://127.0.0.1:8000";
}

const TOKEN_STORAGE_KEY = "aura_auth_token";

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

let refreshSessionPromise: Promise<string | null> | null = null;

async function refreshSessionFromFirebase(): Promise<string | null> {
  if (refreshSessionPromise) return refreshSessionPromise;
  refreshSessionPromise = (async () => {
    try {
      const fb = await getCurrentFirebaseIdToken();
      if (!fb?.idToken) return null;
      const res = await fetch(`${getApiUrl()}/auth/firebase`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id_token: fb.idToken, name: fb.displayName }),
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as { token?: string };
      if (!payload?.token) return null;
      setStoredToken(payload.token);
      return payload.token;
    } catch {
      return null;
    } finally {
      refreshSessionPromise = null;
    }
  })();
  return refreshSessionPromise;
}

async function apiFetch<T>(path: string, init: RequestInit = {}, _retried = false): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(`${getApiUrl()}${path}`, {
      ...init,
      headers,
      credentials: "include",
    });
  } catch {
    throw new Error("Backend server unreachable. Please make sure the API server is running.");
  }

  if (res.status === 401 && !_retried && !path.startsWith("/auth/login") && !path.startsWith("/auth/register") && !path.startsWith("/auth/firebase")) {
    const refreshed = await refreshSessionFromFirebase();
    if (refreshed) {
      const retryHeaders = new Headers(init.headers || {});
      retryHeaders.set("Authorization", `Bearer ${refreshed}`);
      return apiFetch<T>(path, { ...init, headers: retryHeaders }, true);
    }
  }

  if (res.status === 401) {
    setStoredToken(null);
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
    }>("/assistant/chat", {
      method: "POST",
      body: JSON.stringify({ message, session_key: sessionKey, current_page: currentPage }),
    }),

  assistantHistory: (sessionKey = "public") =>
    apiFetch<{ status: string; messages: AssistantMessageItem[] }>(
      `/assistant/history?session_key=${encodeURIComponent(sessionKey)}`
    ),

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
    return res;
  },

  loginGoogle: async (payload: { id_token?: string; access_token?: string; code?: string }) => {
    const res = await apiFetch<{ status: string; created: boolean; token: string; user: UserProfile }>("/auth/google", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setStoredToken(res.token);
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
    return res;
  },

  loginDemo: async () => {
    const res = await apiFetch<{ status: string; token: string; user: UserProfile }>("/auth/demo", {
      method: "POST",
    });
    setStoredToken(res.token);
    return res;
  },

  logout: async () => {
    try {
      await Promise.allSettled([apiFetch("/auth/logout", { method: "POST" }), signOutFirebase()]);
    } finally {
      setStoredToken(null);
    }
  },

  me: () => apiFetch<{ status: string; user: UserProfile; scan_count: number }>("/auth/me"),

  updateProfile: (payload: { name?: string; role?: string; preferences?: Record<string, unknown> }) =>
    apiFetch<{ status: string; user: UserProfile }>("/auth/profile", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  getSamples: () => apiFetch<{ status: string; samples: SampleFile[] }>("/samples"),

  seedSampleWorkspace: () =>
    apiFetch<{ status: string; seeded_count: number }>("/samples/seed-workspace", { method: "POST" }),

  getWorkspaceOverview: () => apiFetch<WorkspaceOverviewResponse>("/workspace/overview"),

  uploadScan: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiFetch<{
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
  },

  scanSnippet: (filename: string, code: string) =>
    apiFetch<{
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
    }),

  listScans: () => apiFetch<{ status: string; scans: ScanSummary[] }>("/scans"),

  activateScan: (scanId: number) =>
    apiFetch<{ status: string; scan_id: number }>(`/scans/${scanId}/activate`, { method: "POST" }),

  deleteScan: (scanId: number) =>
    apiFetch<{ status: string }>(`/scans/${scanId}`, { method: "DELETE" }),

  getQueue: (scanId?: number) => {
    const query = scanId ? `?scan_id=${scanId}` : "";
    return apiFetch<{
      status: string;
      scan: ScanSummary | null;
      queue: QueueItem[];
      cache_hit: boolean;
    }>(`/alerts/queue${query}`);
  },

  getComparison: (scanId?: number) => {
    const query = scanId ? `?scan_id=${scanId}` : "";
    return apiFetch<FileComparison>(`/files/compare${query}`);
  },

  generatePatch: (alertId: number, force = false) =>
    apiFetch<{
      status: string;
      patch_id: number;
      diff: string;
      patch_status: string;
      generation_method?: string;
      explanation?: string;
    }>(`/patches/generate?alert_id=${alertId}&force=${force}`, { method: "POST" }),

  validatePatch: (patchId: number) =>
    apiFetch<{
      status: string;
      patch_id: number;
      lint_result: string;
      final_status: string;
    }>(`/patches/validate?patch_id=${patchId}`, { method: "POST" }),

  applyCustomPatch: (alertId: number, replacementCode: string, explanation?: string) =>
    apiFetch<{ status: string; patch: PatchResult }>("/patches/custom", {
      method: "POST",
      body: JSON.stringify({ alert_id: alertId, replacement_code: replacementCode, explanation }),
    }),

  fixAll: (scanId?: number) => {
    const query = scanId ? `?scan_id=${scanId}` : "";
    return apiFetch<{
      status: string;
      patches: Record<string, PatchResult>;
      security_score: number;
    }>(`/patches/fix-all${query}`, { method: "POST" });
  },

  reviewDecision: (patchId: number, decision: "approve" | "reject") =>
    apiFetch<{
      status: string;
      patch_id: number;
      final_status: string;
      security_score: number;
    }>(`/reviews/decision?patch_id=${patchId}&decision=${decision}`, { method: "POST" }),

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

  getOpenInVsCodeUrl: (scanId?: number | null, filename?: string | null) => {
    const params = new URLSearchParams();
    if (scanId) params.set("scan_id", String(scanId));
    if (filename) params.set("filename", filename);
    const token = getStoredToken();
    if (token) params.set("token", token);
    params.set("api", getApiUrl());
    return `vscode://devsecops-ai.devsecops-vscode/open?${params.toString()}`;
  },
};
