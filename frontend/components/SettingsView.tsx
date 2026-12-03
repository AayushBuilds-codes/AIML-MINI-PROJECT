"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  ServerCog,
  Save,
  ShieldCheck,
  Copy,
  Check,
} from "lucide-react";
import type { AuthConfig, SystemCheckResponse, UserProfile } from "@/lib/types";
import { api } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";

type SettingsViewProps = {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
};

export function SettingsView({ user, onUserUpdated }: SettingsViewProps) {
  const { pushToast } = useToast();
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState(user.role);
  const [savingProfile, setSavingProfile] = useState(false);

  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [sysCheck, setSysCheck] = useState<SystemCheckResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [newRecoveryKey, setNewRecoveryKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const runCheck = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const [checkRes, cfgRes] = await Promise.all([api.getSystemCheck(), api.getAuthConfig()]);
      setSysCheck(checkRes);
      setAuthConfig(cfgRes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to load diagnostics.";
      setCheckError(msg);
      pushToast("System check error", msg, "error");
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.getSystemCheck(), api.getAuthConfig()])
      .then(([checkRes, cfgRes]) => {
        if (cancelled) return;
        setSysCheck(checkRes);
        setAuthConfig(cfgRes);
        setCheckError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setCheckError(err instanceof Error ? err.message : "Backend diagnostics unavailable.");
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({ name, role });
      onUserUpdated(res.user);
      pushToast("Profile updated", res.user.name, "success");
    } catch (err) {
      pushToast("Update failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "https://miniproject22-27521.firebaseapp.com";
  const dbProvider = authConfig?.storage_info?.db_provider || "firebase_rtdb";
  const dbConnected = Boolean(authConfig?.storage_info?.cloud_db_configured);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="space-y-5 lg:col-span-6">
        <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
          <h2 className="text-base font-semibold text-[var(--foreground)]">Analyst Account</h2>
          <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
            Account ID #{user.user_id} · Auth provider:{" "}
            <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
              {user.auth_provider}
            </span>
          </p>
          <form onSubmit={handleSaveProfile} className="mt-4 space-y-3">
            <div>
              <label htmlFor="settings-name" className="mb-1 block text-sm font-medium text-[var(--foreground)]">
                Display Name
              </label>
              <input
                id="settings-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)]"
              />
            </div>
            <div>
              <label htmlFor="settings-role" className="mb-1 block text-sm font-medium text-[var(--foreground)]">
                Role
              </label>
              <input
                id="settings-role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)]"
              />
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="aura-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {savingProfile ? "Saving..." : "Save Profile"}
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--foreground)]">
              <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Account Recovery & Persistence
            </h2>
            <span className="rounded bg-[var(--muted)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--foreground)]">
              {dbConnected ? "FIREBASE RTDB" : dbProvider.toUpperCase()}
            </span>
          </div>
          <p className="mt-1.5 text-sm text-[var(--muted-foreground)]">
            {dbConnected
              ? `Connected to Firebase Realtime Database (${authConfig?.storage_info?.cloud_db_source || "FIREBASE_RTDB_URL"}).`
              : "Using local fallback storage until server-side Firebase Realtime Database variables are set."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.regenerateRecoveryKey();
                  setNewRecoveryKey(res.recovery_key);
                  pushToast("Recovery key rotated", "Save your new backup recovery key.", "success");
                } catch (err) {
                  pushToast("Error", err instanceof Error ? err.message : "Failed", "error");
                }
              }}
              className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--muted)]"
            >
              Generate New Recovery Key
            </button>
          </div>
          {newRecoveryKey && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-500/30 bg-[var(--code-bg)] px-3 py-2 font-mono text-xs text-[var(--code-fg)]">
              <span className="break-all">{newRecoveryKey}</span>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(newRecoveryKey);
                  setCopiedKey(true);
                  setTimeout(() => setCopiedKey(false), 1800);
                }}
                className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs text-white"
              >
                {copiedKey ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey ? "Copied" : "Copy"}
              </button>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--foreground)]">
              <ServerCog className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Server-Side Configuration Needed
            </h2>
            <span
              className={`rounded px-2 py-0.5 font-mono text-xs font-semibold ${
                authConfig?.firebase_enabled
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
              }`}
            >
              {authConfig?.firebase_enabled ? "FIREBASE ACTIVE" : "CHECK SERVER ENV"}
            </span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted-foreground)]">
            OAuth and database credentials are managed exclusively on the server and Firebase Console — never entered in
            browser forms. Configure the following before production deployment:
          </p>
          <ul className="mt-3 space-y-2 text-sm text-[var(--foreground)]">
            <li className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                FIREBASE_SERVICE_ACCOUNT_JSON
              </span>{" "}
              &amp;{" "}
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                FIREBASE_RTDB_URL
              </span>
              <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                Required on the backend API host to verify Firebase ID tokens and persist per-user scans in Realtime
                Database.
              </p>
            </li>
            <li className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                Firebase Auth Authorized Domains
              </span>
              <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                Ensure <code className="rounded bg-[var(--muted)] px-1 py-0.5 font-mono">{origin}</code> is whitelisted
                under Firebase Console → Authentication → Settings → Authorized domains for Google sign-in popups.
              </p>
            </li>
            <li className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                GEMINI_API_KEY
              </span>{" "}
              &amp;{" "}
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                JWT_SECRET
              </span>
              <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                Server environment variables for optional Gemini remediation suggestions (rule-based fixes work without
                it) and session token signing.
              </p>
            </li>
          </ul>
        </section>
      </div>

      <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 lg:col-span-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--foreground)]">Live System Diagnostics</h2>
            <p className="mt-0.5 font-mono text-xs text-[var(--muted-foreground)]">
              {sysCheck
                ? `Status: ${sysCheck.status.toUpperCase()} · ${sysCheck.latency_ms} ms`
                : checking
                ? "Running server checks..."
                : "Unavailable"}
            </p>
          </div>
          <button
            type="button"
            onClick={runCheck}
            disabled={checking}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--muted)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
            {checking ? "Checking..." : "Run Check"}
          </button>
        </div>

        {checkError && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
            <span>{checkError}</span>
            <button
              type="button"
              onClick={runCheck}
              className="rounded-md bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500"
            >
              Retry
            </button>
          </div>
        )}

        {checking && !sysCheck ? (
          <div className="mt-4 space-y-2.5" aria-busy="true">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-14 animate-pulse rounded-lg bg-[var(--muted)]" />
            ))}
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {sysCheck?.checks.map((item) => (
              <div
                key={item.id}
                className="flex items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3"
              >
                {item.status === "pass" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : item.status === "warn" ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--foreground)]">{item.name}</span>
                    <span className="font-mono text-xs uppercase text-[var(--muted-foreground)]">{item.status}</span>
                  </div>
                  <p className="mt-0.5 break-words font-mono text-xs text-[var(--muted-foreground)]">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
