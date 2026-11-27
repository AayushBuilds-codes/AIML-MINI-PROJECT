"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle, XCircle, RefreshCw, KeyRound, Save, ShieldCheck, Copy, Check } from "lucide-react";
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
  const [googleClientId, setGoogleClientId] = useState("");
  const [googleSecret, setGoogleSecret] = useState("");
  const [savingOAuth, setSavingOAuth] = useState(false);

  const [sysCheck, setSysCheck] = useState<SystemCheckResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [newRecoveryKey, setNewRecoveryKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const runCheck = async () => {
    setChecking(true);
    try {
      const [checkRes, cfgRes] = await Promise.all([api.getSystemCheck(), api.getAuthConfig()]);
      setSysCheck(checkRes);
      setAuthConfig(cfgRes);
      if (cfgRes.google_client_id && !googleClientId) {
        setGoogleClientId(cfgRes.google_client_id);
      }
    } catch (err) {
      pushToast("System check error", err instanceof Error ? err.message : "Failed", "error");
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
        if (cfgRes.google_client_id) {
          setGoogleClientId(cfgRes.google_client_id);
        }
      })
      .catch(() => {})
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

  const handleSaveGoogle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleClientId.trim()) return;
    setSavingOAuth(true);
    try {
      const res = await api.updateGoogleConfig(googleClientId.trim(), googleSecret.trim());
      setAuthConfig((prev) =>
        prev
          ? { ...prev, google_oauth_enabled: true, google_client_id: res.google_client_id }
          : null
      );
      setGoogleSecret("");
      await runCheck();
      pushToast("Google OAuth activated", "Client ID saved to backend/.env", "success");
    } catch (err) {
      pushToast("OAuth config error", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setSavingOAuth(false);
    }
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:3000";

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left: Account & Google OAuth */}
      <div className="space-y-5 lg:col-span-6">
        <section className="surface-panel rounded-xl p-5">
          <h2 className="text-sm font-semibold text-white">Analyst Account</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Account ID #{user.user_id} · Provider: <span className="font-mono text-teal-300">{user.auth_provider}</span>
          </p>
          <form onSubmit={handleSaveProfile} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Display Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-teal-400/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Role</label>
              <input
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-teal-400/60 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="aura-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingProfile ? "Saving..." : "Save Profile"}
            </button>
          </form>
        </section>

        <section className="surface-panel rounded-xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-teal-300" />
              Account Recovery & Cloud DB
            </h2>
            <span className="font-mono text-[10px] text-slate-400">
              {authConfig?.storage_info?.db_provider === "cloud_postgres" ? "CLOUD POSTGRES" : "EPHEMERAL / LOCAL"}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            {authConfig?.storage_info?.db_provider === "cloud_postgres"
              ? `Connected via ${authConfig.storage_info.cloud_db_source || "DATABASE_URL"}.`
              : "Set DATABASE_URL or POSTGRES_URL in Vercel Environment Variables for persistent cloud accounts."}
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
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-teal-400/50"
            >
              Generate New Recovery Key
            </button>
          </div>
          {newRecoveryKey && (
            <div className="mt-3 flex items-center justify-between rounded-lg border border-teal-400/35 bg-slate-950 px-3 py-2 font-mono text-xs text-teal-200">
              <span>{newRecoveryKey}</span>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(newRecoveryKey);
                  setCopiedKey(true);
                  setTimeout(() => setCopiedKey(false), 1800);
                }}
                className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-200"
              >
                {copiedKey ? <Check className="h-3 w-3 text-teal-300" /> : <Copy className="h-3 w-3" />}
                {copiedKey ? "Copied" : "Copy"}
              </button>
            </div>
          )}
        </section>

        <section className="surface-panel rounded-xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <KeyRound className="h-4 w-4 text-teal-300" />
              Google OAuth 2.0 Integration
            </h2>
            <span
              className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                authConfig?.google_oauth_enabled
                  ? "bg-teal-500/15 text-teal-300"
                  : "bg-amber-500/15 text-amber-300"
              }`}
            >
              {authConfig?.google_oauth_enabled ? "CONFIGURED" : "NEEDS CLIENT ID"}
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            In Google Cloud Console → Credentials → Web OAuth Client, add{" "}
            <code className="rounded bg-slate-900 px-1 py-0.5 font-mono text-slate-200">{origin}</code>{" "}
            to Authorized JavaScript Origins, then paste your Client ID below to enable one-tap Google login immediately.
          </p>
          <form onSubmit={handleSaveGoogle} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Google OAuth Client ID</label>
              <input
                value={googleClientId}
                onChange={(e) => setGoogleClientId(e.target.value)}
                placeholder="1234567890-xxxxx.apps.googleusercontent.com"
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-teal-400/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Client Secret (optional for auth-code exchange)
              </label>
              <input
                type="password"
                value={googleSecret}
                onChange={(e) => setGoogleSecret(e.target.value)}
                placeholder="GOCSPX-..."
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-teal-400/60 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={savingOAuth || !googleClientId.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-400/40 bg-teal-500/15 px-4 py-2 text-xs font-semibold text-teal-200 hover:bg-teal-500/25 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingOAuth ? "Applying..." : "Save & Enable Google Sign-In"}
            </button>
          </form>
        </section>
      </div>

      {/* Right: Live System Check */}
      <section className="surface-panel rounded-xl p-5 lg:col-span-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Live System Diagnostics</h2>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400">
              {sysCheck ? `Status: ${sysCheck.status.toUpperCase()} · ${sysCheck.latency_ms} ms` : "Checking..."}
            </p>
          </div>
          <button
            onClick={runCheck}
            disabled={checking}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
            Run Check
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {sysCheck?.checks.map((item) => (
            <div
              key={item.id}
              className="flex items-start gap-3 rounded-lg border border-slate-800/80 bg-slate-950/60 p-3"
            >
              {item.status === "pass" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
              ) : item.status === "warn" ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{item.name}</span>
                  <span className="font-mono text-[10px] uppercase text-slate-400">{item.status}</span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-slate-400">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
