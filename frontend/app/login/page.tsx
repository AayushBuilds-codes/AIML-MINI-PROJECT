"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Shield,
  Lock,
  Mail,
  User as UserIcon,
  ArrowRight,
  KeyRound,
  CheckCircle2,
  Eye,
  EyeOff,
  Copy,
  Check,
  AlertCircle,
  Cloud,
  ArrowLeft,
} from "lucide-react";
import { api, getStoredToken } from "@/lib/api";
import type { AuthConfig } from "@/lib/types";
import { useToast } from "@/components/ToastProvider";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export default function LoginPage() {
  const router = useRouter();
  const { pushToast } = useToast();
  const googleButtonRef = useRef<HTMLDivElement | null>(null);

  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Forgot password state
  const [recoveryStep, setRecoveryStep] = useState<"email" | "verify">("email");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Post-register one-time recovery key card
  const [issuedRecoveryKey, setIssuedRecoveryKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [showCloudHint, setShowCloudHint] = useState(false);
  const [showClientIdModal, setShowClientIdModal] = useState(false);

  useEffect(() => {
    if (getStoredToken()) {
      api
        .me()
        .then(() => router.replace("/"))
        .catch(() => {});
    }
    api
      .getAuthConfig()
      .then((cfg) => setAuthConfig(cfg))
      .catch(() => {});
  }, [router]);

  const effectiveGoogleClientId =
    authConfig?.google_client_id || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";

  useEffect(() => {
    if (!effectiveGoogleClientId || !googleButtonRef.current || mode === "forgot" || issuedRecoveryKey) {
      return;
    }

    const initGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleButtonRef.current) return;
      window.google.accounts.id.initialize({
        client_id: effectiveGoogleClientId,
        callback: async (resp) => {
          if (!resp.credential) return;
          setSubmitting(true);
          setFormError(null);
          try {
            const data = await api.loginGoogle({ id_token: resp.credential });
            pushToast(data.created ? "Google account linked" : "Signed in with Google", data.user.email, "success");
            router.replace("/");
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Could not verify Google token.";
            setFormError(msg);
          } finally {
            setSubmitting(false);
          }
        },
      });
      googleButtonRef.current.innerHTML = "";
      window.google.accounts.id.renderButton(googleButtonRef.current, {
        theme: "filled_black",
        size: "large",
        shape: "rectangular",
        width: 356,
        text: mode === "register" ? "signup_with" : "continue_with",
      });
    };

    if (window.google?.accounts?.id) {
      initGoogleButton();
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = initGoogleButton;
    document.head.appendChild(script);
  }, [effectiveGoogleClientId, mode, issuedRecoveryKey, pushToast, router]);

  const switchMode = (next: "login" | "register" | "forgot") => {
    setMode(next);
    setFormError(null);
    setShowPassword(false);
    setShowConfirmPassword(false);
    setRecoveryStep("email");
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (mode === "register") {
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setFormError("Password must be at least 8 characters and include a letter and a number.");
        return;
      }
      if (password !== confirmPassword) {
        setFormError("Passwords do not match.");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === "register") {
        const res = await api.register(name, email, password);
        pushToast("Account created", res.user.email, "success");
        if (res.recovery_key) {
          setIssuedRecoveryKey(res.recovery_key);
        } else {
          router.replace("/");
        }
      } else {
        const res = await api.login(email, password);
        pushToast("Signed in", res.user.email, "success");
        router.replace("/");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Authentication failed.";
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotStep = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      if (recoveryStep === "email") {
        const res = await api.forgotPassword(email);
        pushToast("Recovery initiated", res.message, "info");
        setRecoveryStep("verify");
      } else {
        if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
          setFormError("New password must be at least 8 characters with a letter and a number.");
          setSubmitting(false);
          return;
        }
        const res = await api.resetPassword(email, recoveryCode, newPassword);
        pushToast("Password updated", res.message, "success");
        setPassword("");
        setRecoveryCode("");
        setNewPassword("");
        switchMode("login");
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not complete recovery.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await api.loginDemo();
      pushToast("Sandbox workspace ready", res.user.email, "success");
      router.replace("/");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Backend unreachable.");
    } finally {
      setSubmitting(false);
    }
  };

  const copyRecoveryKey = async () => {
    if (!issuedRecoveryKey) return;
    await navigator.clipboard.writeText(issuedRecoveryKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 1800);
  };

  const passwordStrength =
    password.length === 0
      ? 0
      : (password.length >= 8 ? 1 : 0) +
        (/[A-Z]/.test(password) ? 1 : 0) +
        (/[0-9]/.test(password) ? 1 : 0) +
        (/[^A-Za-z0-9]/.test(password) ? 1 : 0);

  const isCloudDb = authConfig?.storage_info?.db_provider === "cloud_postgres";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[440px] flex-col justify-center px-4 py-10">
      {/* Header */}
      <div className="mb-6 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-teal-400/30 bg-teal-500/10">
            <Shield className="h-4.5 w-4.5 text-teal-300" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-white group-hover:text-teal-200 transition">
              Aura Security Platform
            </h1>
            <p className="font-mono text-[11px] text-slate-400">Encrypted Auth & Cloud Vault</p>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setShowCloudHint((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] transition ${
            isCloudDb
              ? "border-teal-500/35 bg-teal-500/10 text-teal-300"
              : "border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/15"
          }`}
        >
          <Cloud className="h-3 w-3" />
          {isCloudDb ? "Cloud Postgres" : "Cloud DB Setup"}
        </button>
      </div>

      {showCloudHint && !isCloudDb && (
        <div className="mb-4 rounded-xl border border-amber-500/30 bg-slate-950/90 p-3 text-[11px] leading-relaxed text-slate-300">
          <p className="font-semibold text-amber-300">Connect Cloud Database for Persistent Accounts</p>
          <p className="mt-1 text-slate-400">
            Add <code className="font-mono text-slate-200">DATABASE_URL</code> (or connect Supabase / Neon via Vercel Storage to inject{" "}
            <code className="font-mono text-slate-200">POSTGRES_URL</code>) in Vercel Project Settings → Environment Variables, then redeploy.
            {authConfig?.storage_info?.cloud_db_error && (
              <span className="mt-1 block font-mono text-[10px] text-rose-300">
                Last error: {authConfig.storage_info.cloud_db_error}
              </span>
            )}
          </p>
        </div>
      )}

      {/* One-time Recovery Key Backup Screen */}
      {issuedRecoveryKey ? (
        <div className="surface-panel space-y-4 rounded-xl p-6 shadow-2xl">
          <div className="flex items-center gap-2 text-teal-300">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-sm font-semibold text-white">Save Your Backup Recovery Key</h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            Keep this one-time key somewhere safe. If you ever forget your password, you can use it to securely reset your account without losing your Cloud Vault scans.
          </p>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-teal-400/35 bg-slate-950 px-3.5 py-3 font-mono text-sm font-bold tracking-wider text-teal-200">
            <span>{issuedRecoveryKey}</span>
            <button
              type="button"
              onClick={copyRecoveryKey}
              className="inline-flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            >
              {copiedKey ? <Check className="h-3.5 w-3.5 text-teal-300" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey ? "Copied" : "Copy"}
            </button>
          </div>
          <button
            type="button"
            onClick={() => router.replace("/")}
            className="aura-btn-primary flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white"
          >
            Continue to Security Workbench
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="surface-panel rounded-xl p-6 shadow-2xl">
          {/* Tabs (hidden during Forgot Password) */}
          {mode !== "forgot" ? (
            <div className="mb-5 flex border-b border-slate-800">
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={`-mb-px flex-1 border-b-2 pb-2.5 text-xs font-semibold transition ${
                  mode === "login"
                    ? "border-teal-400 text-white"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => switchMode("register")}
                className={`-mb-px flex-1 border-b-2 pb-2.5 text-xs font-semibold transition ${
                  mode === "register"
                    ? "border-teal-400 text-white"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                Create account
              </button>
            </div>
          ) : (
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
              <button
                type="button"
                onClick={() => switchMode("login")}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Sign in
              </button>
              <span className="font-mono text-[11px] text-teal-300">Account Recovery</span>
            </div>
          )}

          {formError && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{formError}</span>
            </div>
          )}

          {/* Google OAuth */}
          {mode !== "forgot" && (
            <>
              {effectiveGoogleClientId ? (
                <div className="mb-4 flex flex-col items-center">
                  <div ref={googleButtonRef} className="flex justify-center" />
                </div>
              ) : (
                <div className="mb-4 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowClientIdModal((v) => !v)}
                    className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-700 bg-slate-900/90 px-4 py-2.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                      <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                    </svg>
                    {mode === "register" ? "Sign up with Google" : "Continue with Google"}
                    <KeyRound className="ml-auto h-3.5 w-3.5 text-slate-400" />
                  </button>
                  {showClientIdModal && (
                    <div className="rounded-lg border border-slate-700/80 bg-slate-950 p-3 text-[11px] leading-relaxed text-slate-300">
                      <p className="font-medium text-teal-300">Google OAuth Client ID Setup</p>
                      <p className="mt-1 text-slate-400">
                        Add <code className="font-mono text-slate-200">GOOGLE_CLIENT_ID</code> and{" "}
                        <code className="font-mono text-slate-200">NEXT_PUBLIC_GOOGLE_CLIENT_ID</code> in Vercel Environment Variables (or configure inside Settings).
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="relative mb-4 flex items-center">
                <div className="flex-grow border-t border-slate-800" />
                <span className="mx-3 font-mono text-[10px] uppercase tracking-wider text-slate-500">
                  or email
                </span>
                <div className="flex-grow border-t border-slate-800" />
              </div>
            </>
          )}

          {/* FORGOT PASSWORD FORM */}
          {mode === "forgot" ? (
            <form onSubmit={handleForgotStep} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Account email</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@organization.com"
                    className="w-full rounded-lg border border-slate-700/80 bg-slate-950/90 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder-slate-600 focus:border-teal-400/70 focus:outline-none"
                  />
                </div>
              </div>

              {recoveryStep === "verify" && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      Backup Recovery Key or 6-Digit Email Code
                    </label>
                    <input
                      type="text"
                      required
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      placeholder="AURA-XXXX-XXXX-XXXX or 123456"
                      className="w-full rounded-lg border border-slate-700/80 bg-slate-950/90 px-3 py-2 font-mono text-xs uppercase text-slate-100 placeholder-slate-600 focus:border-teal-400/70 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">New Password</label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                      <input
                        type={showNewPassword ? "text" : "password"}
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 8 chars, letter + number"
                        className="w-full rounded-lg border border-slate-700/80 bg-slate-950/90 py-2 pr-9 pl-9 text-xs text-slate-100 placeholder-slate-600 focus:border-teal-400/70 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        aria-label={showNewPassword ? "Hide password" : "Show password"}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                      >
                        {showNewPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="aura-btn-primary flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {submitting
                  ? "Processing..."
                  : recoveryStep === "email"
                  ? "Continue Recovery"
                  : "Reset Password"}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>

              {recoveryStep === "email" && (
                <button
                  type="button"
                  onClick={() => setRecoveryStep("verify")}
                  className="w-full text-center text-[11px] text-teal-300 hover:underline"
                >
                  Already have your Recovery Key? Enter it now →
                </button>
              )}
            </form>
          ) : (
            /* SIGN IN / CREATE ACCOUNT FORM */
            <form onSubmit={handleAuthSubmit} className="space-y-3.5">
              {mode === "register" && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Full Name</label>
                  <div className="relative">
                    <UserIcon className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Rivera"
                      className="w-full rounded-lg border border-slate-700/80 bg-slate-950/90 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder-slate-600 focus:border-teal-400/70 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Email address</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@organization.com"
                    className="w-full rounded-lg border border-slate-700/80 bg-slate-950/90 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder-slate-600 focus:border-teal-400/70 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-300">Password</label>
                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() => switchMode("forgot")}
                      className="text-[11px] font-medium text-teal-300 hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={mode === "register" ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === "register" ? "Min 8 chars, letter + number" : "Enter password"}
                    className="w-full rounded-lg border border-slate-700/80 bg-slate-950/90 py-2 pr-9 pl-9 text-xs text-slate-100 placeholder-slate-600 focus:border-teal-400/70 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {mode === "register" && password.length > 0 && (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    {[1, 2, 3, 4].map((lvl) => (
                      <div
                        key={lvl}
                        className={`h-1 flex-1 rounded-full ${
                          passwordStrength >= lvl
                            ? lvl >= 3
                              ? "bg-teal-400"
                              : "bg-sky-400"
                            : "bg-slate-800"
                        }`}
                      />
                    ))}
                    <span className="font-mono text-[10px] text-slate-400">
                      {passwordStrength <= 1 ? "Weak" : passwordStrength === 2 ? "Fair" : passwordStrength === 3 ? "Strong" : "Hardened"}
                    </span>
                  </div>
                )}
              </div>

              {mode === "register" && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Confirm Password</label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type={showConfirmPassword ? "text" : "password"}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full rounded-lg border border-slate-700/80 bg-slate-950/90 py-2 pr-9 pl-9 text-xs text-slate-100 placeholder-slate-600 focus:border-teal-400/70 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      {showConfirmPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="aura-btn-primary mt-1 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {submitting ? "Authenticating..." : mode === "login" ? "Sign in" : "Create account"}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          {mode !== "forgot" && (
            <div className="mt-4 border-t border-slate-800 pt-3.5">
              <button
                type="button"
                onClick={handleDemoLogin}
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700/80 bg-slate-900/60 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-teal-400/40 hover:text-white disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-400" />
                Continue in Sandbox Workspace
              </button>
            </div>
          )}
        </div>
      )}

      <p className="mt-5 text-center font-mono text-[11px] text-slate-500">
        PBKDF2-SHA256 · Rate-limited auth · Per-account Cloud Vault
      </p>
    </main>
  );
}
