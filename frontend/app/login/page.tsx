"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Shield,
  Lock,
  Mail,
  User as UserIcon,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowLeft,
} from "lucide-react";
import { api, getStoredToken } from "@/lib/api";
import {
  formatFirebaseAuthError,
  isFirebaseConfigured,
  registerWithFirebaseEmail,
  sendFirebasePasswordReset,
  setRuntimeFirebaseConfig,
  signInWithFirebaseEmail,
  signInWithFirebaseGoogle,
} from "@/lib/firebase";
import type { AuthConfig } from "@/lib/types";
import { useToast } from "@/components/ToastProvider";
import { ThemeToggle } from "@/components/ThemeProvider";

export default function LoginPage() {
  const router = useRouter();
  const { pushToast } = useToast();

  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [resetSent, setResetSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);

  useEffect(() => {
    if (getStoredToken()) {
      api
        .me()
        .then(() => router.replace("/"))
        .catch(() => {});
    }
    api
      .getAuthConfig()
      .then((cfg) => {
        setAuthConfig(cfg);
        setRuntimeFirebaseConfig(cfg.firebase_config);
      })
      .catch(() => {});
  }, [router]);

  const firebaseReady = isFirebaseConfigured(authConfig?.firebase_config);

  const switchMode = (next: "login" | "register" | "forgot") => {
    setMode(next);
    setFormError(null);
    setResetSent(false);
    setShowPassword(false);
    setShowConfirmPassword(false);
  };

  const handleGoogleSignIn = async () => {
    setFormError(null);
    setSubmitting(true);
    try {
      const fb = await signInWithFirebaseGoogle(authConfig?.firebase_config);
      const data = await api.loginFirebase(fb.idToken, fb.user.displayName || undefined);
      pushToast(
        data.created ? "Account created with Google" : "Signed in with Google",
        data.user.email,
        "success"
      );
      router.replace("/");
    } catch (err) {
      const msg =
        err instanceof Error && "code" in err
          ? formatFirebaseAuthError(err)
          : err instanceof Error
          ? err.message
          : "Google sign-in failed.";
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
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
      if (firebaseReady) {
        if (mode === "register") {
          const fb = await registerWithFirebaseEmail(
            name,
            email,
            password,
            authConfig?.firebase_config
          );
          const res = await api.loginFirebase(fb.idToken, name.trim());
          pushToast("Account created", res.user.email, "success");
          router.replace("/");
        } else {
          try {
            const fb = await signInWithFirebaseEmail(
              email,
              password,
              authConfig?.firebase_config
            );
            const res = await api.loginFirebase(fb.idToken);
            pushToast("Signed in", res.user.email, "success");
            router.replace("/");
          } catch (fbErr) {
            try {
              const res = await api.login(email, password);
              pushToast("Signed in", res.user.email, "success");
              router.replace("/");
            } catch {
              throw fbErr;
            }
          }
        }
      } else {
        if (mode === "register") {
          const res = await api.register(name, email, password);
          pushToast("Account created", res.user.email, "success");
          router.replace("/");
        } else {
          const res = await api.login(email, password);
          pushToast("Signed in", res.user.email, "success");
          router.replace("/");
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error && "code" in err
          ? formatFirebaseAuthError(err)
          : err instanceof Error
          ? err.message
          : "Authentication failed.";
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      if (!firebaseReady) {
        throw new Error("Firebase Authentication is not configured for email password reset.");
      }
      await sendFirebasePasswordReset(email, authConfig?.firebase_config);
      setResetSent(true);
      pushToast("Password reset email sent", `Check ${email} for your reset link.`, "success");
    } catch (err) {
      const msg =
        err instanceof Error && "code" in err
          ? formatFirebaseAuthError(err)
          : err instanceof Error
          ? err.message
          : "Could not send password reset email.";
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await api.loginDemo();
      pushToast("Sample workspace ready", res.user.email, "success");
      router.replace("/");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Backend unreachable.");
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
    <main className="mx-auto flex min-h-screen w-full max-w-[440px] flex-col justify-center px-4 py-10">
      {/* Header */}
      <div className="mb-6 flex items-center justify-between gap-2">
        <Link href="/" className="group flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)] shadow-xs">
            <Shield className="h-4.5 w-4.5 text-[var(--primary)]" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-[var(--foreground)] transition group-hover:text-[var(--primary)]">
              DevSecOps
            </h1>
            <p className="font-mono text-[11px] text-[var(--muted-foreground)]">
              Security workspace
            </p>
          </div>
        </Link>

        <ThemeToggle compact />
      </div>

      <div className="surface-panel rounded-lg p-6">
        {mode !== "forgot" ? (
          <div className="mb-5 flex border-b border-[var(--border)]">
            <button
              type="button"
              onClick={() => switchMode("login")}
              className={`-mb-px flex-1 border-b-2 pb-2.5 text-xs font-semibold transition ${
                mode === "login"
                  ? "border-[var(--primary)] text-[var(--foreground)]"
                  : "border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => switchMode("register")}
              className={`-mb-px flex-1 border-b-2 pb-2.5 text-xs font-semibold transition ${
                mode === "register"
                  ? "border-[var(--primary)] text-[var(--foreground)]"
                  : "border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Create account
            </button>
          </div>
        ) : (
          <div className="mb-4 flex items-center justify-between border-b border-[var(--border)] pb-3">
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Sign in
            </button>
            <span className="font-mono text-[11px] text-[var(--primary)]">Password Reset</span>
          </div>
        )}

        {formError && (
          <div className="mb-4 flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--destructive)]" />
            <span>{formError}</span>
          </div>
        )}

        {mode !== "forgot" && (
          <>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={submitting || !firebaseReady}
              className="mb-4 flex w-full items-center justify-center gap-2.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-4 py-2.5 text-xs font-medium text-[var(--foreground)] shadow-xs transition hover:bg-[var(--hover-bg)] disabled:opacity-50"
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
            </button>

            <div className="relative mb-4 flex items-center">
              <div className="flex-grow border-t border-[var(--border)]" />
              <span className="mx-3 font-mono text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                or email
              </span>
              <div className="flex-grow border-t border-[var(--border)]" />
            </div>
          </>
        )}

        {mode === "forgot" ? (
          <form onSubmit={handlePasswordReset} className="space-y-3.5">
            {resetSent ? (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-200">
                <p className="font-semibold">Reset link sent</p>
                <p className="mt-1">
                  We emailed a Firebase password reset link to <span className="font-mono">{email}</span>.
                </p>
              </div>
            ) : (
              <div>
                <label htmlFor="reset-email" className="mb-1 block text-xs font-medium text-[var(--foreground)]">
                  Account email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
                  <input
                    id="reset-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@organization.com"
                    className="w-full rounded-md border border-[var(--input)] bg-[var(--card)] py-2 pr-3 pl-9 text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || resetSent}
              className="aura-btn-primary flex w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-xs font-semibold disabled:opacity-50"
            >
              {submitting ? "Sending..." : resetSent ? "Email Sent" : "Send Reset Link"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            {mode === "register" && (
              <div>
                <label htmlFor="login-name" className="mb-1 block text-xs font-medium text-[var(--foreground)]">
                  Full Name
                </label>
                <div className="relative">
                  <UserIcon className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
                  <input
                    id="login-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full rounded-md border border-[var(--input)] bg-[var(--card)] py-2 pr-3 pl-9 text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="mb-1 block text-xs font-medium text-[var(--foreground)]">
                Email address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@organization.com"
                  className="w-full rounded-md border border-[var(--input)] bg-[var(--card)] py-2 pr-3 pl-9 text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="login-password" className="text-xs font-medium text-[var(--foreground)]">
                  Password
                </label>
                {mode === "login" && (
                  <button
                    type="button"
                    onClick={() => switchMode("forgot")}
                    className="text-[11px] font-medium text-[var(--primary)] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  required
                  minLength={mode === "register" ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "register" ? "Min 8 chars, letter + number" : "Enter password"}
                  className="w-full rounded-md border border-[var(--input)] bg-[var(--card)] py-2 pr-10 pl-9 text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute top-1/2 right-1.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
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
                            ? "bg-[var(--primary)]"
                            : "bg-amber-500"
                          : "bg-[var(--border)]"
                      }`}
                    />
                  ))}
                  <span className="font-mono text-[10px] text-[var(--muted-foreground)]">
                    {passwordStrength <= 1
                      ? "Weak"
                      : passwordStrength === 2
                      ? "Fair"
                      : passwordStrength === 3
                      ? "Strong"
                      : "Hardened"}
                  </span>
                </div>
              )}
            </div>

            {mode === "register" && (
              <div>
                <label htmlFor="login-confirm-password" className="mb-1 block text-xs font-medium text-[var(--foreground)]">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
                  <input
                    id="login-confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full rounded-md border border-[var(--input)] bg-[var(--card)] py-2 pr-10 pl-9 text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                    className="absolute top-1/2 right-1.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  >
                    {showConfirmPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="aura-btn-primary mt-1 flex w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-xs font-semibold disabled:opacity-50"
            >
              {submitting
                ? "Authenticating..."
                : mode === "login"
                ? "Sign in"
                : "Create account"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        )}

        {mode !== "forgot" && (
          <div className="mt-4 border-t border-[var(--border)] pt-3.5">
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)] disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--primary)]" />
              Continue in Sample Workspace
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
