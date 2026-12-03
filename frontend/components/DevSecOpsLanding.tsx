"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ExternalLink,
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
import { InstallAppButton } from "@/components/PwaRegistrar";

type LandingTargetSection = "overview" | "queue" | "review" | "workbench";

type DevSecOpsLandingProps = {
  isAuthenticated?: boolean;
  onOpenWorkspace?: () => void;
  onLaunchSandbox: (section?: LandingTargetSection) => void | Promise<void>;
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
    id: "cap-grouping",
    icon: <Layers className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />,
    title: "TF-IDF alert grouping",
    desc: "Clusters related findings so repeated warnings review together.",
    href: "/?demo=1&step=queue",
    linkText: "Explore grouped queue",
    step: "queue" as LandingTargetSection,
  },
  {
    id: "cap-priority",
    icon: <Zap className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />,
    title: "CWE risk prioritization",
    desc: "Scores findings using severity, confidence, and CWE exploitability weights.",
    href: "/?demo=1&step=overview",
    linkText: "Inspect risk summary",
    step: "overview" as LandingTargetSection,
  },
  {
    id: "cap-ast",
    icon: <GitPullRequestDraft className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />,
    title: "Syntax-checked diffs",
    desc: "Validates Python AST syntax on proposed patches before approval.",
    href: "/?demo=1&step=review",
    linkText: "Inspect wrapped diffs",
    step: "review" as LandingTargetSection,
  },
  {
    id: "cap-sast",
    icon: <ShieldCheck className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />,
    title: "SARIF & multi-language SAST",
    desc: "Scans code across Python, JS/TS, Java, Go and exports SARIF 2.1.0 reports.",
    href: "/?demo=1&step=workbench",
    linkText: "Open live scanner",
    step: "workbench" as LandingTargetSection,
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: "01 · SCAN",
    title: "Upload, paste, or load sample code",
    desc: "Inspect source files using built-in multi-language pattern rules alongside optional Bandit or Semgrep checks.",
    href: "/?demo=1&step=workbench",
    cta: "Try Scanner in Demo",
    targetSection: "workbench" as LandingTargetSection,
  },
  {
    step: "02 · GROUP & TRIAGE",
    title: "Sort duplicate noise from priority risks",
    desc: "Similar findings are clustered and ranked so critical injection, secret, and path issues surface first.",
    href: "/?demo=1&step=queue",
    cta: "Explore Alerts in Demo",
    targetSection: "queue" as LandingTargetSection,
  },
  {
    step: "03 · REVIEW & EXPORT",
    title: "Inspect before-and-after diffs before applying",
    desc: "Approve, edit, or reject syntax-checked fixes side-by-side, export SARIF reports, or open in VS Code.",
    href: "/?demo=1&step=review",
    cta: "Inspect Patches in Demo",
    targetSection: "review" as LandingTargetSection,
  },
];

const HERO_QUICK_LINKS = [
  { label: "Multi-language SAST", targetId: "cap-sast" },
  { label: "Duplicate grouping", targetId: "cap-grouping" },
  { label: "AST-checked diffs", targetId: "cap-ast" },
];

const GITHUB_URL = "https://github.com/AayushBuilds-codes/AIML-MINI-PROJECT";

export function DevSecOpsLanding({
  isAuthenticated = false,
  onOpenWorkspace,
  onLaunchSandbox,
  launching,
}: DevSecOpsLandingProps) {
  const [sampleId, setSampleId] = useState("python");
  const [activeNav, setActiveNav] = useState<"how-it-works" | "features" | "">("");
  const [highlightedCap, setHighlightedCap] = useState<string | null>(null);

  const activeSample =
    HERO_DEMO_PATCHES.find((s) => s.id === sampleId) || HERO_DEMO_PATCHES[0];

  useEffect(() => {
    const howEl = document.getElementById("how-it-works");
    const featEl = document.getElementById("features");
    if (!howEl && !featEl) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (entry.target.id === "how-it-works") setActiveNav("how-it-works");
            if (entry.target.id === "features") setActiveNav("features");
          }
        }
      },
      { rootMargin: "-35% 0px -45% 0px", threshold: 0.05 }
    );

    if (howEl) observer.observe(howEl);
    if (featEl) observer.observe(featEl);
    return () => observer.disconnect();
  }, []);

  const handleAnchorClick = (e: React.MouseEvent<HTMLAnchorElement>, targetId: string) => {
    e.preventDefault();
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      if (targetId === "how-it-works" || targetId === "features") {
        setActiveNav(targetId);
      }
      if (targetId.startsWith("cap-")) {
        setActiveNav("features");
        setHighlightedCap(targetId);
        window.setTimeout(() => setHighlightedCap(null), 1800);
      }
    }
  };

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

          <nav aria-label="Primary" className="hidden items-center gap-5 text-sm font-medium md:flex">
            <a
              href="#how-it-works"
              onClick={(e) => handleAnchorClick(e, "how-it-works")}
              className={`underline-offset-4 transition hover:text-[var(--primary)] hover:underline ${
                activeNav === "how-it-works"
                  ? "font-semibold text-[var(--primary)] underline decoration-[var(--primary)]"
                  : "text-[var(--muted-foreground)]"
              }`}
            >
              How it works
            </a>
            <a
              href="#features"
              onClick={(e) => handleAnchorClick(e, "features")}
              className={`underline-offset-4 transition hover:text-[var(--primary)] hover:underline ${
                activeNav === "features"
                  ? "font-semibold text-[var(--primary)] underline decoration-[var(--primary)]"
                  : "text-[var(--muted-foreground)]"
              }`}
            >
              Features
            </a>
            <Link
              href="/docs"
              className="text-[var(--muted-foreground)] underline-offset-4 transition hover:text-[var(--primary)] hover:underline"
            >
              Docs
            </Link>
            <a
              href="#assistant"
              onClick={(e) => {
                e.preventDefault();
                window.dispatchEvent(new CustomEvent("aura:open-assistant"));
              }}
              className="inline-flex items-center gap-1.5 text-[var(--primary)] underline-offset-4 transition hover:underline"
            >
              <Bot className="h-4 w-4" aria-hidden="true" />
              Guide
            </a>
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
                  className="hidden rounded-md px-3 py-1.5 text-sm font-medium text-[var(--foreground)] underline-offset-4 transition hover:bg-[var(--hover-bg)] hover:underline sm:inline-flex"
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
        {/* Hero: 2 columns on desktop, 1 column on mobile, sized so How it works peeks inside 1366x768 */}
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

                  <Link
                    href="/?demo=1"
                    onClick={(e) => {
                      e.preventDefault();
                      void onLaunchSandbox("overview");
                    }}
                    className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--muted)] px-5 py-2.5 text-sm font-medium text-[var(--foreground)] transition hover:border-[var(--primary)] hover:bg-[var(--hover-bg)]"
                  >
                    <Sparkles className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                    {launching ? "Opening Demo..." : "Try Demo"}
                  </Link>

                  <a
                    href="vscode://devsecops-ai.devsecops-vscode/open"
                    className="inline-flex items-center gap-1.5 px-2 py-2 text-sm font-medium text-[var(--primary)] underline-offset-4 transition hover:underline"
                  >
                    <VsCodeIcon className="h-4 w-4" />
                    <span>VS Code</span>
                  </a>
                </div>

                {/* Hyperlinked Feature Quick-Jump Strip */}
                <ul className="mt-6 grid grid-cols-1 gap-2 border-t border-[var(--border)] pt-4 text-sm sm:grid-cols-3">
                  {HERO_QUICK_LINKS.map((item) => (
                    <li key={item.targetId}>
                      <a
                        href={`#${item.targetId}`}
                        onClick={(e) => handleAnchorClick(e, item.targetId)}
                        className="inline-flex items-center gap-2 text-[var(--muted-foreground)] underline-offset-4 transition hover:text-[var(--primary)] hover:underline"
                      >
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                        <span>{item.label}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Right Column: Real Before-and-After Code Patch Preview framed on silicon backdrop */}
              <div className="min-w-0 lg:col-span-6">
                <div className="relative min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[#070d1b] p-2 shadow-sm sm:p-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/security-engine-bg.webp"
                    alt=""
                    aria-hidden="true"
                    width={1024}
                    height={682}
                    decoding="async"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#070d1b]/80 via-[#0a1328]/65 to-blue-950/60"
                  />
                  <div className="surface-panel relative z-10 min-w-0 overflow-hidden rounded-lg shadow-lg">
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
          </div>
        </section>

        {/* How It Works — Positioned immediately below hero so top peeks inside 1366x768 */}
        <section id="how-it-works" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 pt-8 pb-6 sm:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)] sm:text-2xl">
              How it works
            </h2>
            <Link
              href="/docs"
              className="text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline"
            >
              Read architecture docs →
            </Link>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {HOW_IT_WORKS_STEPS.map((item) => (
              <div key={item.step} className="surface-panel flex flex-col justify-between rounded-lg p-5">
                <div>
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
                <Link
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    void onLaunchSandbox(item.targetSection);
                  }}
                  className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline"
                >
                  <span>{item.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-6 sm:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)] sm:text-2xl">
              Built for security review
            </h2>
            <Link
              href="/?demo=1"
              onClick={(e) => {
                e.preventDefault();
                void onLaunchSandbox("overview");
              }}
              className="text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline"
            >
              Launch full interactive Demo →
            </Link>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CORE_CAPABILITIES.map((item) => (
              <div
                id={item.id}
                key={item.id}
                className={`surface-panel flex scroll-mt-24 flex-col justify-between rounded-lg p-5 transition ${
                  highlightedCap === item.id ? "ring-2 ring-[var(--primary)]" : ""
                }`}
              >
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                    {item.icon}
                    <h3>{item.title}</h3>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
                    {item.desc}
                  </p>
                </div>
                <Link
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    void onLaunchSandbox(item.step);
                  }}
                  className="mt-3.5 inline-flex items-center gap-1 text-xs font-medium text-[var(--primary)] underline-offset-4 hover:underline"
                >
                  <span>{item.linkText}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom Architectural Showcase CTA */}
        <section className="mx-auto w-full max-w-6xl px-4 pt-4 pb-10 sm:px-6">
          <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-[#070d1b] p-6 shadow-md sm:p-8">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/security-engine-bg.webp"
              alt=""
              aria-hidden="true"
              loading="lazy"
              width={1024}
              height={682}
              decoding="async"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-70"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#070d1b]/95 via-[#091224]/88 to-[#0b1730]/55"
            />
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-6">
              <div className="max-w-xl">
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-blue-300">
                  Static Engine · Isolated Review
                </p>
                <h2 className="mt-1 text-xl font-semibold text-white sm:text-2xl">
                  Ready to scan your repository?
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-200">
                  Sign in with Google or Email to save scans to your account, or explore the local sample workflow without signing in.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-500"
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Get started free
                </Link>
                <Link
                  href="/?demo=1"
                  onClick={(e) => {
                    e.preventDefault();
                    void onLaunchSandbox("overview");
                  }}
                  className="rounded-md border border-white/25 bg-slate-900/75 px-4 py-2.5 text-sm font-medium text-white backdrop-blur-xs transition hover:border-blue-400 hover:bg-slate-800/85"
                >
                  {launching ? "Opening Demo..." : "Try Demo"}
                </Link>
              </div>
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
              className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-[var(--primary)]"
            >
              GitHub
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            <Link
              href="/docs"
              className="underline underline-offset-4 hover:text-[var(--primary)]"
            >
              Docs
            </Link>
            <Link
              href="/privacy"
              className="underline underline-offset-4 hover:text-[var(--primary)]"
            >
              Privacy
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
