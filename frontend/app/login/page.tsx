"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Shield, Lock, Mail, User as UserIcon, ArrowRight, KeyRound, CheckCircle2 } from "lucide-react";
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

  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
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
    if (!effectiveGoogleClientId || !googleButtonRef.current) return;

    const initGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleButtonRef.current) return;
      window.google.accounts.id.initialize({
        client_id: effectiveGoogleClientId,
        callback: async (resp) => {
          if (!resp.credential) return;
          setSubmitting(true);
          try {
            const data = await api.loginGoogle({ id_token: resp.credential });
            pushToast(
              data.created ? "Google account linked" : "Authenticated via Google",
              data.user.email,
              "success"
            );
            router.replace("/");
          } catch (err) {
            pushToast(
              "Google Sign-In failed",
              err instanceof Error ? err.message : "Could not verify Google token.",
              "error"
            );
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
  }, [effectiveGoogleClientId, mode, pushToast, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === "register") {
        const res = await api.register(name, email, password);
        pushToast("Account provisioned", res.user.email, "success");
      } else {
        const res = await api.login(email, password);
        pushToast("Session started", res.user.email, "success");
      }
      router.replace("/");
    } catch (err) {
      pushToast(
        mode === "register" ? "Registration failed" : "Sign-in failed",
        err instanceof Error ? err.message : "Authentication failed.",
        "error"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setSubmitting(true);
    try {
      const res = await api.loginDemo();
      pushToast("Sandbox workspace ready", res.user.email, "success");
      router.replace("/");
    } catch (err) {
      pushToast(
        "Backend unreachable",
        err instanceof Error ? err.message : "Ensure FastAPI is running on port 8000.",
        "error"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const passwordStrength =
    password.length === 0
      ? 0
      : (password.length >= 8 ? 1 : 0) +
        (/[A-Z]/.test(password) ? 1 : 0) +
        (/[0-9]/.test(password) ? 1 : 0) +
        (/[^A-Za-z0-9]/.test(password) ? 1 : 0);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[420px] flex-col justify-center px-4 py-12">
      {/* Compact Brand Header */}
      <div className="mb-7 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-teal-400/30 bg-teal-500/10">
            <Shield className="h-4.5 w-4.5 text-teal-300" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-slate-100">
              Aura Security Workbench
            </h1>
            <p className="font-mono text-[11px] text-slate-400">DevSecOps SAST · Patch · Vault</p>
          </div>
        </div>
        <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-400">
          {authConfig?.storage_info?.db_provider || "local"}
        </span>
      </div>

      {/* Main Auth Panel */}
      <div className="surface-panel rounded-xl p-6 shadow-2xl">
        <div className="mb-5 flex border-b border-slate-800">
          <button
            type="button"
            onClick={() => setMode("login")}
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
            onClick={() => setMode("register")}
            className={`-mb-px flex-1 border-b-2 pb-2.5 text-xs font-semibold transition ${
              mode === "register"
                ? "border-teal-400 text-white"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            Create account
          </button>
        </div>

        {/* Google Identity */}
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
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              {mode === "register" ? "Sign up with Google" : "Continue with Google"}
              <KeyRound className="ml-auto h-3.5 w-3.5 text-slate-400" />
            </button>

            {showClientIdModal && (
              <div className="rounded-lg border border-slate-700/80 bg-slate-950 p-3 text-[11px] leading-relaxed text-slate-300">
                <p className="font-medium text-teal-300">Google OAuth Client ID required</p>
                <p className="mt-1 text-slate-400">
                  Add <code className="font-mono text-slate-200">GOOGLE_CLIENT_ID</code> in{" "}
                  <code className="font-mono text-slate-200">backend/.env</code> or sign in below and configure it live under{" "}
                  <strong className="text-slate-200">Settings → Google OAuth</strong>.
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

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "register" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Name</label>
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
            <label className="mb-1 block text-xs font-medium text-slate-300">Password</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-700/80 bg-slate-950/90 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder-slate-600 focus:border-teal-400/70 focus:outline-none"
              />
            </div>
            {mode === "register" && password.length > 0 && (
              <div className="mt-1.5 flex items-center gap-1">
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
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="aura-btn-primary mt-1 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {submitting
              ? "Authenticating..."
              : mode === "login"
              ? "Sign in"
              : "Create account"}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </form>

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
      </div>

      <p className="mt-5 text-center font-mono text-[11px] text-slate-500">
        Account-isolated SAST cache & compressed Cloud Vault
      </p>
    </main>
  );
}
