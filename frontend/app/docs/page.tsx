import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, BookOpen, ShieldCheck, Terminal, Lock } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";
import { DevSecOpsLogo } from "@/components/BrandIcons";

export const metadata: Metadata = {
  title: "Documentation | DevSecOps",
  description:
    "Architecture, supported SAST rules, API endpoints, and Firebase setup guide for DevSecOps.",
};

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <header
        style={{ background: "var(--header-bg)" }}
        className="sticky top-0 z-30 border-b border-[var(--border)] backdrop-blur-md"
      >
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 rounded-md">
            <DevSecOpsLogo className="h-8 w-8 shrink-0" />
            <span className="text-base font-semibold tracking-tight text-[var(--foreground)]">
              DevSecOps Docs
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <Link
              href="/?demo=1"
              className="rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
            >
              Try Demo
            </Link>
            <Link
              href="/"
              className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Home
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
        <section className="surface-panel rounded-xl p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--primary)]">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            Documentation
          </div>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[var(--foreground)]">
            How DevSecOps scans, groups alerts, and verifies fixes
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
            DevSecOps pairs multi-language static analysis with duplicate clustering and AST syntax checks before
            any patch is applied.
          </p>

          <nav aria-label="On this page" className="mt-5 flex flex-wrap gap-3 text-sm">
            <a
              href="#workflow"
              className="font-medium text-[var(--primary)] underline underline-offset-4 hover:opacity-85"
            >
              1. Scan &amp; Patch Workflow
            </a>
            <a
              href="#server-config"
              className="font-medium text-[var(--primary)] underline underline-offset-4 hover:opacity-85"
            >
              2. Server Environment Setup
            </a>
            <a
              href="#exports"
              className="font-medium text-[var(--primary)] underline underline-offset-4 hover:opacity-85"
            >
              3. SARIF &amp; IDE Integration
            </a>
          </nav>
        </section>

        <section id="workflow" className="surface-panel scroll-mt-20 rounded-xl p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--foreground)]">
            <ShieldCheck className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            1. Scan, Grouping &amp; Patch Verification
          </h2>
          <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-[var(--muted-foreground)]">
            <li>
              <strong className="text-[var(--foreground)]">Pattern &amp; AST SAST:</strong> Detects hardcoded credentials
              (CWE-798), SQL injection (CWE-89), OS command injection (CWE-78), path traversal (CWE-22), weak hashes
              (CWE-327), and unsafe deserialization (CWE-502).
            </li>
            <li>
              <strong className="text-[var(--foreground)]">Grouped findings vs. Total alerts:</strong> Repeated hits of
              the same rule in a file cluster into a single grouped risk while preserving raw alert totals.
            </li>
            <li>
              <strong className="text-[var(--foreground)]">Rule-based fallback vs. AI:</strong> Deterministic rule fixes
              always work offline; optional Gemini suggestions are explicitly labeled{" "}
              <code className="rounded bg-[var(--muted)] px-1.5 py-0.5 font-mono text-xs">AI-generated (Gemini)</code>.
            </li>
          </ul>
        </section>

        <section id="server-config" className="surface-panel scroll-mt-20 rounded-xl p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--foreground)]">
            <Lock className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            2. Required Server Environment Variables
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3.5 text-sm">
              <p className="font-mono text-xs font-semibold text-[var(--primary)]">
                FIREBASE_SERVICE_ACCOUNT_JSON &amp; FIREBASE_RTDB_URL
              </p>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Verifies Firebase Auth tokens and stores isolated per-account scans in Firebase Realtime Database.
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3.5 text-sm">
              <p className="font-mono text-xs font-semibold text-[var(--primary)]">GEMINI_API_KEY &amp; JWT_SECRET</p>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Optional Gemini remediation support and API session signing configured strictly on the server.
              </p>
            </div>
          </div>
        </section>

        <section id="exports" className="surface-panel scroll-mt-20 rounded-xl p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--foreground)]">
            <Terminal className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            3. Exports &amp; VS Code
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
            Export patched files directly from Demo or Workspace mode, download SARIF 2.1.0 security reports from the
            Scanner, or jump to your file line via{" "}
            <a
              href="vscode://devsecops-ai.devsecops-vscode/open"
              className="font-medium text-[var(--primary)] underline underline-offset-4"
            >
              Open in VS Code
            </a>
            .
          </p>
          <div className="mt-4 flex flex-wrap gap-4 text-sm">
            <a
              href="https://github.com/AayushBuilds-codes/AIML-MINI-PROJECT"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[var(--primary)] underline underline-offset-4"
            >
              View source on GitHub →
            </a>
            <Link href="/privacy" className="font-medium text-[var(--primary)] underline underline-offset-4">
              Privacy &amp; Data Handling →
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
