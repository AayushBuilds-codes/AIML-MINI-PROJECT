"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Download,
  FileCode2,
  GitPullRequestDraft,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";
import { DevSecOpsLogo, VsCodeIcon } from "@/components/BrandIcons";

type DevSecOpsLandingProps = {
  isAuthenticated?: boolean;
  onOpenWorkspace?: () => void;
  onLaunchSandbox: () => Promise<void>;
  launching: boolean;
};

const INTERACTIVE_SAMPLES = [
  {
    id: "python",
    label: "Python · SQLi & Secret",
    file: "auth_service.py",
    rawSignals: 18,
    dedupedFindings: 2,
    code: [
      { no: 1, text: "import os, sqlite3", cwe: null },
      { no: 2, text: 'API_KEY = "sk_live_hardcoded_secret_987"', cwe: "CWE-798 · Hardcoded Secret" },
      { no: 3, text: "def get_user(username):", cwe: null },
      { no: 4, text: '    q = f"SELECT * FROM users WHERE name=\'{username}\'"', cwe: "CWE-89 · SQL Injection" },
      { no: 5, text: "    return conn.execute(q).fetchall()", cwe: null },
    ],
    diff: [
      '- API_KEY = "sk_live_hardcoded_secret_987"',
      '+ API_KEY = os.getenv("API_KEY", "")',
      '- q = f"SELECT * FROM users WHERE name=\'{username}\'"',
      '+ q = ("SELECT * FROM users WHERE name = ?", (username,))',
    ],
  },
  {
    id: "node",
    label: "Node.js · Command Injection",
    file: "avatar_worker.js",
    rawSignals: 11,
    dedupedFindings: 1,
    code: [
      { no: 1, text: "const { exec } = require('child_process');", cwe: null },
      { no: 2, text: "function resizeAvatar(url) {", cwe: null },
      { no: 3, text: "  const cmd = `wget ${url} -O /tmp/img.jpg`;", cwe: "CWE-78 · OS Command Injection" },
      { no: 4, text: "  return exec(cmd);", cwe: null },
    ],
    diff: [
      "- const cmd = `wget ${url} -O /tmp/img.jpg`;",
      "- return exec(cmd);",
      "+ return execFile('wget', [sanitizedUrl, '-O', '/tmp/img.jpg']);",
    ],
  },
  {
    id: "crypto",
    label: "Auth · Weak Hash & Traversal",
    file: "receipt_api.js",
    rawSignals: 8,
    dedupedFindings: 2,
    code: [
      { no: 1, text: "const crypto = require('crypto');", cwe: null },
      { no: 2, text: "const hash = crypto.createHash('md5').update(pw).digest('hex');", cwe: "CWE-327 · Weak MD5 Hash" },
      { no: 3, text: "const file = `/var/receipts/${req.query.file}`;", cwe: "CWE-22 · Path Traversal" },
    ],
    diff: [
      "- const hash = crypto.createHash('md5').update(pw).digest('hex');",
      "+ const hash = crypto.createHash('sha256').update(pw).digest('hex');",
      "- const file = `/var/receipts/${req.query.file}`;",
      "+ const file = path.resolve('/var/receipts', path.basename(String(req.query.file || '')));",
    ],
  },
];

const FEATURES = [
  {
    icon: <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />,
    title: "Alert deduplication",
    desc: "Merges repeat findings from every scanner into one actionable issue using TF-IDF clustering.",
  },
  {
    icon: <Zap className="h-4 w-4 text-teal-600 dark:text-teal-400" />,
    title: "Reachability & risk scoring",
    desc: "Scores findings by exploitability and CWE severity so high-impact bugs surface first.",
  },
  {
    icon: <GitPullRequestDraft className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />,
    title: "Automated patching",
    desc: "Generates CWE-aware fixes, checks syntax in a sandbox, and prepares diffs for review.",
  },
  {
    icon: <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />,
    title: "Compliance & Cloud Vault",
    desc: "Exports SARIF 2.1.0, Markdown, and JSON reports with isolated per-account storage.",
  },
];

export function DevSecOpsLanding({
  isAuthenticated = false,
  onOpenWorkspace,
  onLaunchSandbox,
  launching,
}: DevSecOpsLandingProps) {
  const [sampleId, setSampleId] = useState("python");
  const [previewMode, setPreviewMode] = useState<"findings" | "patch">("patch");
  const [canInstallApp, setCanInstallApp] = useState(false);
  const activeSample = INTERACTIVE_SAMPLES.find((s) => s.id === sampleId) || INTERACTIVE_SAMPLES[0];

  useEffect(() => {
    const syncInstall = () => setCanInstallApp(Boolean(window.__devsecopsInstallPrompt));
    const timer = setTimeout(syncInstall, 0);
    const onInstalled = () => setCanInstallApp(false);
    window.addEventListener("devsecops:installable", syncInstall);
    window.addEventListener("devsecops:installed", onInstalled);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("devsecops:installable", syncInstall);
      window.removeEventListener("devsecops:installed", onInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    const promptEvt = window.__devsecopsInstallPrompt;
    if (!promptEvt) return;
    await promptEvt.prompt();
    const choice = await promptEvt.userChoice;
    if (choice.outcome === "accepted") {
      window.__devsecopsInstallPrompt = null;
      setCanInstallApp(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)] text-[var(--foreground)]">
      {/* Header */}
      <header
        style={{ background: "var(--header-bg)" }}
        className="sticky top-0 z-30 border-b border-[var(--border)] backdrop-blur-md"
      >
        <div className="mx-auto flex h-[64px] max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <DevSecOpsLogo className="h-8 w-8" />
            <span className="text-base font-semibold tracking-tight text-[var(--foreground)]">
              DevSecOps
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-[var(--muted-foreground)] md:flex">
            <a href="#live-preview" className="transition hover:text-[var(--foreground)]">
              Preview
            </a>
            <a href="#features" className="transition hover:text-[var(--foreground)]">
              Features
            </a>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("aura:open-assistant"))}
              className="inline-flex items-center gap-1.5 text-[var(--primary)] transition hover:opacity-80"
            >
              <Bot className="h-3.5 w-3.5" />
              Guide
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            {canInstallApp && (
              <button
                type="button"
                onClick={() => void handleInstallApp()}
                className="hidden items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)] sm:inline-flex"
              >
                <Download className="h-3.5 w-3.5 text-[var(--primary)]" />
                Install App
              </button>
            )}
            <ThemeToggle compact />
            {isAuthenticated && onOpenWorkspace ? (
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="aura-btn-primary rounded-md px-3.5 py-2 text-sm font-medium"
              >
                Open Workspace
              </button>
            ) : (
              <>
                <Link
                  href="/login"
                  className="rounded-md px-3 py-1.5 text-sm font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)]"
                >
                  Sign in
                </Link>
                <Link
                  href="/login"
                  className="aura-btn-primary rounded-md px-3.5 py-2 text-sm font-medium"
                >
                  Get started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Clean Editorial Hero */}
      <section className="border-b border-[var(--border)] bg-[#171c26] text-stone-100">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:py-20">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold leading-[1.2] tracking-[-0.025em] text-white sm:text-5xl">
              Fewer alerts. Faster fixes.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-stone-300">
              Scan code, deduplicate scanner noise, compare patches side-by-side, and jump into VS Code. Free to use.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              {isAuthenticated && onOpenWorkspace ? (
                <button
                  type="button"
                  onClick={onOpenWorkspace}
                  className="inline-flex items-center gap-2 rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-stone-900 shadow-sm transition hover:bg-stone-100"
                >
                  Open Workspace
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-stone-900 shadow-sm transition hover:bg-stone-100"
                >
                  Get started free
                  <ArrowRight className="h-4 w-4" />
                </Link>
              )}
              <button
                type="button"
                onClick={onLaunchSandbox}
                disabled={launching}
                className="inline-flex items-center gap-2 rounded-md border border-stone-500/50 bg-white/5 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4 text-blue-300" />
                {launching ? "Opening..." : "Try Demo"}
              </button>
              <a
                href="vscode://devsecops-ai.devsecops-vscode/open"
                className="inline-flex items-center gap-2 rounded-md border border-stone-500/40 bg-transparent px-4 py-2.5 text-sm font-medium text-stone-200 transition hover:bg-white/10"
              >
                <VsCodeIcon className="h-4 w-4" />
                VS Code
              </a>
            </div>
          </div>

          <dl className="mt-14 grid grid-cols-1 gap-8 border-t border-white/10 pt-8 sm:grid-cols-3">
            <div>
              <dt className="text-3xl font-semibold tabular-nums text-white">97%</dt>
              <dd className="mt-1 text-sm text-slate-300/80">alert noise removed</dd>
            </div>
            <div>
              <dt className="text-3xl font-semibold tabular-nums text-white">&lt; 3s</dt>
              <dd className="mt-1 text-sm text-slate-300/80">ML triage & patch generation</dd>
            </div>
            <div>
              <dt className="text-3xl font-semibold tabular-nums text-white">20+</dt>
              <dd className="mt-1 text-sm text-slate-300/80">languages & SAST checks</dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Interactive Signal-to-Patch Preview */}
      <section id="live-preview" className="mx-auto w-full max-w-6xl px-4 pt-16 pb-8 sm:px-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--primary)]">
              Interactive Preview
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--foreground)]">
              See noisy findings become clean, reviewed patches
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {INTERACTIVE_SAMPLES.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => setSampleId(sample.id)}
                className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium transition ${
                  sampleId === sample.id
                    ? "bg-[#2f45b2] text-white"
                    : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <div className="surface-panel overflow-hidden rounded-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--muted)] px-4 py-2.5">
            <div className="flex items-center gap-3 font-mono text-xs">
              <span className="flex items-center gap-1.5 font-medium text-[var(--foreground)]">
                <FileCode2 className="h-3.5 w-3.5 text-[var(--primary)]" />
                {activeSample.file}
              </span>
              <span className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] text-[var(--muted-foreground)]">
                {activeSample.rawSignals} raw signals → {activeSample.dedupedFindings} prioritized
              </span>
            </div>

            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--card)] p-0.5">
              <button
                type="button"
                onClick={() => setPreviewMode("findings")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                  previewMode === "findings"
                    ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                Flagged Code
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode("patch")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                  previewMode === "patch"
                    ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                Suggested Patch
              </button>
            </div>
          </div>

          {previewMode === "findings" ? (
            <div className="p-4 font-mono text-xs leading-6">
              {activeSample.code.map((line) => (
                <div key={line.no} className="space-y-1">
                  <div
                    className={`flex items-start rounded px-2 ${
                      line.cwe
                        ? "bg-rose-500/10 text-rose-800 dark:text-rose-200"
                        : "text-[var(--foreground)]"
                    }`}
                  >
                    <span className="mr-3 w-5 select-none text-right text-[var(--muted-foreground)]">
                      {line.no}
                    </span>
                    <span className="whitespace-pre-wrap">{line.text}</span>
                  </div>
                  {line.cwe && (
                    <div className="ml-8 inline-block rounded border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-700 dark:text-rose-300">
                      {line.cwe}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <pre className="overflow-x-auto p-4 font-mono text-xs leading-6">
              {activeSample.diff.map((line, i) => {
                const isDel = line.startsWith("-");
                return (
                  <div
                    key={i}
                    style={
                      isDel
                        ? { background: "var(--diff-del-bg)", color: "var(--diff-del-fg)" }
                        : { background: "var(--diff-add-bg)", color: "var(--diff-add-fg)" }
                    }
                    className="rounded px-2.5 py-0.5"
                  >
                    {line}
                  </div>
                );
              })}
            </pre>
          )}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
        <h2 className="text-2xl font-semibold tracking-tight text-[var(--foreground)]">
          Built for security and engineering teams
        </h2>
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((item) => (
            <div key={item.title} className="surface-panel rounded-lg p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                {item.icon}
                <h3>{item.title}</h3>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Workflow */}
      <section id="workflow" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        <div className="surface-panel grid grid-cols-1 gap-4 rounded-lg p-6 md:grid-cols-3">
          <div>
            <span className="font-mono text-xs font-medium text-[var(--primary)]">01 · INGEST</span>
            <h3 className="mt-1 text-sm font-semibold text-[var(--foreground)]">
              Upload or paste code
            </h3>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Scan Python, JS/TS, Go, Java, SQL, and 15+ languages with Bandit and AuraSAST.
            </p>
          </div>
          <div>
            <span className="font-mono text-xs font-medium text-[var(--primary)]">02 · TRIAGE</span>
            <h3 className="mt-1 text-sm font-semibold text-[var(--foreground)]">
              Deduplicate & prioritize
            </h3>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Cluster repeated findings and rank risks by CWE exploitability and confidence.
            </p>
          </div>
          <div>
            <span className="font-mono text-xs font-medium text-[var(--primary)]">03 · REMEDIATE</span>
            <h3 className="mt-1 text-sm font-semibold text-[var(--foreground)]">
              Validate & save to your account
            </h3>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Review AI-generated diffs, verify syntax, export SARIF, and store in your Cloud Vault.
            </p>
          </div>
        </div>
      </section>

      {/* Free-to-Use CTA (No Pricing) */}
      <section className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
        <div className="surface-panel flex flex-wrap items-center justify-between gap-6 rounded-lg p-6 sm:p-8">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/30 bg-[var(--accent)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-foreground)]">
              <CheckCircle2 className="h-3 w-3" />
              100% Free to Use
            </div>
            <h2 className="mt-2.5 text-xl font-semibold text-[var(--foreground)]">
              Start securing your repositories today
            </h2>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              Sign in with Google or Email via Firebase to save scans and patches to your account, or
              explore the live sandbox right away.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/login"
              className="aura-btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium"
            >
              <Lock className="h-4 w-4" />
              Sign in
            </Link>
            <button
              type="button"
              onClick={onLaunchSandbox}
              disabled={launching}
              className="rounded-md border border-[var(--border)] bg-[var(--card)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)] disabled:opacity-50"
            >
              {launching ? "Opening..." : "Try Demo"}
            </button>
          </div>
        </div>
      </section>

      <footer className="mt-auto border-t border-[var(--border)] bg-[var(--card)] py-5 text-xs text-[var(--muted-foreground)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
          <span>© 2026 DevSecOps</span>
          <span>Free to use · VS Code Ready</span>
        </div>
      </footer>
    </div>
  );
}
