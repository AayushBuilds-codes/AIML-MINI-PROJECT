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
  X,
  Zap,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";
import { DevSecOpsLogo, VsCodeIcon } from "@/components/BrandIcons";
import { InstallAppButton } from "@/components/PwaRegistrar";

type DevSecOpsLandingProps = {
  isAuthenticated?: boolean;
  onOpenWorkspace?: () => void;
  onLaunchSandbox: () => void | Promise<void>;
  launching: boolean;
};

type DemoPatchSample = {
  id: string;
  label: string;
  file: string;
  language: string;
  ruleSummary: string;
  diffLines: { type: "del" | "add"; lineNo: number; text: string }[];
};

const HERO_DEMO_PATCHES: DemoPatchSample[] = [
  {
    id: "python",
    label: "Python · SQLi & Secret",
    file: "auth_service.py",
    language: "Python",
    ruleSummary: "CWE-798 & CWE-89 · Rule-based & AST verified",
    diffLines: [
      { type: "del", lineNo: 2, text: 'API_KEY = "sk_live_hardcoded_secret_987"' },
      { type: "add", lineNo: 2, text: 'API_KEY = os.getenv("API_KEY", "")' },
      { type: "del", lineNo: 4, text: 'q = f"SELECT * FROM users WHERE name=\'{username}\'"' },
      { type: "add", lineNo: 4, text: 'q = ("SELECT * FROM users WHERE name=?", (username,))' },
    ],
  },
  {
    id: "js",
    label: "Node.js · Hash & Path",
    file: "payment-gateway-service.js",
    language: "JavaScript",
    ruleSummary: "CWE-327 & CWE-22 · Pattern remediation",
    diffLines: [
      { type: "del", lineNo: 2, text: "const hash = crypto.createHash('md5').update(pw).digest('hex');" },
      { type: "add", lineNo: 2, text: "const hash = crypto.createHash('sha256').update(pw).digest('hex');" },
      { type: "del", lineNo: 3, text: "const file = `/var/receipts/${req.query.file}`;" },
      { type: "add", lineNo: 3, text: "const file = path.resolve('/var/receipts', path.basename(String(req.query.file || '')));" },
    ],
  },
];

const CORE_CAPABILITIES = [
  {
    icon: <Layers className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />,
    title: "TF-IDF alert grouping",
    desc: "Clusters related findings so repeated warnings review together.",
  },
  {
    icon: <Zap className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />,
    title: "CWE risk prioritization",
    desc: "Scores findings using severity, confidence, and CWE exploitability weights.",
  },
  {
    icon: <GitPullRequestDraft className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />,
    title: "Syntax-checked diffs",
    desc: "Validates Python AST syntax on proposed patches before approval.",
  },
  {
    icon: <ShieldCheck className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />,
    title: "SARIF & code export",
    desc: "Downloads hardened source code, JSON, Markdown, or SARIF 2.1.0 reports.",
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: "01 · SCAN",
    title: "Upload, paste, or load sample code",
    desc: "Inspect source files using built-in multi-language pattern rules alongside optional Bandit or Semgrep checks.",
  },
  {
    step: "02 · GROUP & TRIAGE",
    title: "Sort duplicate noise from priority risks",
    desc: "Similar findings are clustered and ranked so critical injection, secret, and path issues surface first.",
  },
  {
    step: "03 · REVIEW & EXPORT",
    title: "Inspect before-and-after diffs before applying",
    desc: "Approve, edit, or reject syntax-checked fixes side-by-side, export SARIF reports, or open in VS Code.",
  },
];

const GITHUB_URL = "https://github.com/AayushBuilds-codes/AIML-MINI-PROJECT";
const DOCS_URL = "https://github.com/AayushBuilds-codes/AIML-MINI-PROJECT#readme";

export function DevSecOpsLanding({
  isAuthenticated = false,
  onOpenWorkspace,
  onLaunchSandbox,
  launching,
}: DevSecOpsLandingProps) {
  const [sampleId, setSampleId] = useState("python");
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const activeSample =
    HERO_DEMO_PATCHES.find((s) => s.id === sampleId) || HERO_DEMO_PATCHES[0];

  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)] text-[var(--foreground)]">
      {/* Header */}
      <header
        style={{ background: "var(--header-bg)" }}
        className="sticky top-0 z-30 border-b border-[var(--border)] backdrop-blur-md"
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 rounded-md">
            <DevSecOpsLogo className="h-8 w-8 shrink-0" />
            <span className="text-base font-semibold tracking-tight text-[var(--foreground)]">
              DevSecOps
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-6 text-sm font-medium text-[var(--muted-foreground)] md:flex">
            <a href="#how-it-works" className="transition hover:text-[var(--foreground)]">
              How it works
            </a>
            <a href="#features" className="transition hover:text-[var(--foreground)]">
              Features
            </a>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("aura:open-assistant"))}
              className="inline-flex items-center gap-1.5 text-[var(--primary)] transition hover:underline"
            >
              <Bot className="h-4 w-4" aria-hidden="true" />
              Guide
            </button>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span className="hidden sm:inline-flex">
              <InstallAppButton />
            </span>
            <ThemeToggle compact />
            {isAuthenticated && onOpenWorkspace ? (
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="aura-btn-primary whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium sm:px-3.5 sm:py-2 sm:text-sm"
              >
                Open Workspace
              </button>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden rounded-md px-3 py-1.5 text-sm font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)] sm:inline-flex"
                >
                  Sign in
                </Link>
                <Link
                  href="/login"
                  className="aura-btn-primary whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium sm:px-3.5 sm:py-2 sm:text-sm"
                >
                  Get started free
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero: 2 columns on desktop, 1 column on mobile, sized so How it works peeks cleanly at 1366x768 */}
        <section className="border-b border-[var(--border)] bg-[var(--card)]">
          <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
              {/* Left Column */}
              <div className="min-w-0 lg:col-span-6">
                <h1 className="text-3xl font-semibold leading-tight tracking-tight text-[var(--foreground)] sm:text-4xl lg:text-[42px]">
                  Fewer alerts. Faster fixes.
                </h1>
                <p className="mt-3 max-w-xl text-base leading-relaxed text-[var(--muted-foreground)]">
                  Scan your code, group duplicate alerts and review suggested fixes before applying them.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  {isAuthenticated && onOpenWorkspace ? (
                    <button
                      type="button"
                      onClick={onOpenWorkspace}
                      className="aura-btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-sm font-semibold"
                    >
                      Open Workspace
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : (
                    <Link
                      href="/login"
                      className="aura-btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-sm font-semibold"
                    >
                      Get started free
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={() => void onLaunchSandbox()}
                    disabled={launching}
                    className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--muted)] px-5 py-2.5 text-sm font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)] disabled:opacity-50"
                  >
                    <Sparkles className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                    {launching ? "Opening Demo..." : "Try Demo"}
                  </button>

                  <a
                    href="vscode://devsecops-ai.devsecops-vscode/open"
                    className="inline-flex items-center gap-1.5 px-2 py-2 text-sm font-medium text-[var(--primary)] underline-offset-4 transition hover:underline"
                  >
                    <VsCodeIcon className="h-4 w-4" />
                    <span>VS Code</span>
                  </a>
                </div>

                {/* Real, substantiated feature strip instead of invented metrics */}
                <ul className="mt-6 grid grid-cols-1 gap-2 border-t border-[var(--border)] pt-4 text-sm text-[var(--muted-foreground)] sm:grid-cols-3">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                    <span>Multi-language SAST</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                    <span>Duplicate grouping</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                    <span>AST-checked diffs</span>
                  </li>
                </ul>
              </div>

              {/* Right Column: Real Before-and-After Code Patch Preview */}
              <div className="min-w-0 lg:col-span-6">
                <div className="surface-panel min-w-0 overflow-hidden rounded-lg">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--muted)] px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <FileCode2 className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                      <span className="truncate font-mono text-xs font-semibold text-[var(--foreground)]">
                        {activeSample.file}
                      </span>
                      <span className="rounded bg-[var(--accent)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-foreground)]">
                        Demo data
                      </span>
                    </div>

                    <div role="tablist" aria-label="Sample patch files" className="flex items-center gap-1">
                      {HERO_DEMO_PATCHES.map((s) => {
                        const selected = s.id === activeSample.id;
                        return (
                          <button
                            key={s.id}
                            role="tab"
                            aria-selected={selected}
                            type="button"
                            onClick={() => setSampleId(s.id)}
                            className={`rounded px-2 py-1 font-mono text-xs font-medium transition ${
                              selected
                                ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                                : "text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
                            }`}
                          >
                            {s.language}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-b border-[var(--border)] bg-[var(--card)] px-3.5 py-1.5 font-mono text-xs text-[var(--muted-foreground)]">
                    {activeSample.ruleSummary}
                  </div>

                  <div className="space-y-1 bg-[var(--card)] p-3 font-mono text-xs leading-relaxed">
                    {activeSample.diffLines.map((row, idx) => {
                      const isDel = row.type === "del";
                      return (
                        <div
                          key={idx}
                          style={
                            isDel
                              ? { background: "var(--diff-del-bg)", color: "var(--diff-del-fg)" }
                              : { background: "var(--diff-add-bg)", color: "var(--diff-add-fg)" }
                          }
                          className="flex items-start gap-2.5 rounded px-2 py-1"
                        >
                          <span className="w-5 shrink-0 select-none text-right tabular-nums opacity-75">
                            {row.lineNo}
                          </span>
                          <span className="w-3 shrink-0 select-none font-semibold">
                            {isDel ? "-" : "+"}
                          </span>
                          <code className="min-w-0 flex-1 whitespace-pre-wrap break-all sm:break-words">
                            {row.text}
                          </code>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works — Positioned immediately below hero so top peeks inside 1366x768 */}
        <section id="how-it-works" className="mx-auto w-full max-w-6xl px-4 pt-8 pb-6 sm:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)] sm:text-2xl">
              How it works
            </h2>
            <p className="text-sm text-[var(--muted-foreground)]">
              Three steps from source scan to reviewed patch
            </p>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {HOW_IT_WORKS_STEPS.map((item) => (
              <div key={item.step} className="surface-panel rounded-lg p-5">
                <span className="font-mono text-xs font-semibold text-[var(--primary)]">
                  {item.step}
                </span>
                <h3 className="mt-1.5 text-base font-semibold text-[var(--foreground)]">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted-foreground)]">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
          <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)] sm:text-2xl">
            Built for security review
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CORE_CAPABILITIES.map((item) => (
              <div key={item.title} className="surface-panel rounded-lg p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                  {item.icon}
                  <h3>{item.title}</h3>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="mx-auto w-full max-w-6xl px-4 pt-4 pb-10 sm:px-6">
          <div className="surface-panel flex flex-wrap items-center justify-between gap-6 rounded-lg p-6">
            <div className="max-w-xl">
              <h2 className="text-lg font-semibold text-[var(--foreground)] sm:text-xl">
                Ready to scan your repository?
              </h2>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                Sign in with Google or Email to save scans to your account, or explore the local sample workflow without signing in.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/login"
                className="aura-btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                Get started free
              </Link>
              <button
                type="button"
                onClick={() => void onLaunchSandbox()}
                disabled={launching}
                className="rounded-md border border-[var(--border)] bg-[var(--card)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)] disabled:opacity-50"
              >
                {launching ? "Opening Demo..." : "Try Demo"}
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="mt-auto border-t border-[var(--border)] bg-[var(--card)] py-5 pb-20 text-sm text-[var(--muted-foreground)] sm:pb-16">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
          <span>© 2026 DevSecOps</span>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-5">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--foreground)] hover:underline"
            >
              GitHub
            </a>
            <a
              href={DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--foreground)] hover:underline"
            >
              Docs
            </a>
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="hover:text-[var(--foreground)] hover:underline"
            >
              Privacy
            </button>
          </nav>
        </div>
      </footer>

      {privacyOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="surface-panel w-full max-w-md rounded-lg p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h2 id="privacy-dialog-title" className="text-base font-semibold text-[var(--foreground)]">
                Privacy & Data Handling
              </h2>
              <button
                type="button"
                onClick={() => setPrivacyOpen(false)}
                aria-label="Close privacy notice"
                className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2.5 text-sm leading-relaxed text-[var(--muted-foreground)]">
              <p>
                <strong className="text-[var(--foreground)]">Demo mode:</strong> Runs strictly with in-memory sample code inside your browser session without reading real user accounts.
              </p>
              <p>
                <strong className="text-[var(--foreground)]">Signed-in accounts:</strong> Authentication runs via Firebase Auth, and uploaded files, alerts, and patches are stored isolated per account in Firebase Realtime Database.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
