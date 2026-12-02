"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  FileCode2,
  GitPullRequestDraft,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";

type SentinelLandingProps = {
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

export function SentinelLanding({ onLaunchSandbox, launching }: SentinelLandingProps) {
  const [sampleId, setSampleId] = useState("python");
  const [previewMode, setPreviewMode] = useState<"findings" | "patch">("patch");
  const activeSample = INTERACTIVE_SAMPLES.find((s) => s.id === sampleId) || INTERACTIVE_SAMPLES[0];

  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)] text-[var(--foreground)]">
      {/* Header */}
      <header
        style={{ background: "var(--header-bg)" }}
        className="sticky top-0 z-30 border-b border-[var(--border)] backdrop-blur-md"
      >
        <div className="mx-auto flex h-[68px] max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#2f45b2] text-sm font-bold text-white shadow-xs">
              S
            </div>
            <span className="text-base font-semibold tracking-tight text-[var(--foreground)]">
              Sentinel
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-[var(--muted-foreground)] md:flex">
            <a href="#features" className="transition hover:text-[var(--foreground)]">
              Features
            </a>
            <a href="#live-preview" className="transition hover:text-[var(--foreground)]">
              Live Preview
            </a>
            <a href="#workflow" className="transition hover:text-[var(--foreground)]">
              How it works
            </a>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("aura:open-assistant"))}
              className="inline-flex items-center gap-1.5 text-[var(--primary)] transition hover:opacity-80"
            >
              <Bot className="h-3.5 w-3.5" />
              AI Guide
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle compact />
            <Link
              href="/login"
              className="rounded-md px-3 py-1.5 text-sm font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)]"
            >
              Sign in
            </Link>
            <Link
              href="/login"
              className="rounded-md bg-[#2f45b2] px-3.5 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-[#263a99]"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      {/* Dark Navy Hero */}
      <section className="relative overflow-hidden bg-[#0a1124] text-slate-100">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-[380px] w-[960px] -translate-x-1/2 rounded-full opacity-35 blur-[120px]"
          style={{
            background:
              "radial-gradient(ellipse at 40% 50%, rgba(47,69,178,0.65) 0%, rgba(20,184,166,0.35) 55%, rgba(10,17,36,0) 100%)",
          }}
        />
        <div className="relative mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-22">
          <div className="max-w-3xl">
            <p className="text-xs font-medium uppercase tracking-[0.08em] text-slate-300/75">
              DEVSECOPS PLATFORM · FREE TO USE
            </p>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.2] tracking-[-0.025em] text-white sm:text-5xl">
              Fewer alerts. Faster fixes. Proven compliance.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300">
              Sentinel filters security scanner noise down to the issues that matter, then patches
              them automatically with syntax-validated fixes—completely free for developers and teams.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-md bg-white px-5 py-3 text-sm font-semibold text-slate-900 shadow-sm transition hover:bg-slate-100"
              >
                Get started free
                <ArrowRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={onLaunchSandbox}
                disabled={launching}
                className="inline-flex items-center gap-2 rounded-md border border-slate-300/30 bg-white/5 px-5 py-3 text-sm font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4 text-teal-300" />
                {launching ? "Opening Workspace..." : "Try Live Sandbox"}
              </button>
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
              className="inline-flex items-center gap-2 rounded-md bg-[#2f45b2] px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-[#263a99]"
            >
              <Lock className="h-4 w-4" />
              Sign in / Create account
            </Link>
            <button
              type="button"
              onClick={onLaunchSandbox}
              disabled={launching}
              className="rounded-md border border-[var(--border)] bg-[var(--card)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)] disabled:opacity-50"
            >
              {launching ? "Opening..." : "Try Live Sandbox"}
            </button>
          </div>
        </div>
      </section>

      <footer className="mt-auto border-t border-[var(--border)] bg-[var(--card)] py-6 text-xs text-[var(--muted-foreground)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
          <span>© 2026 Sentinel DevSecOps · Free to use</span>
          <span>Firebase Auth · Per-Account Cloud Vault</span>
        </div>
      </footer>
    </div>
  );
}
