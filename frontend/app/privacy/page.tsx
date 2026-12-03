import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";
import { DevSecOpsLogo } from "@/components/BrandIcons";

export const metadata: Metadata = {
  title: "Privacy Policy | DevSecOps",
  description: "How DevSecOps handles demo workspace sessions, Firebase authentication, and scanned code.",
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <header
        style={{ background: "var(--header-bg)" }}
        className="sticky top-0 z-30 border-b border-[var(--border)] backdrop-blur-md"
      >
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 rounded-md">
            <DevSecOpsLogo className="h-8 w-8 shrink-0" />
            <span className="text-base font-semibold tracking-tight text-[var(--foreground)]">DevSecOps</span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <Link
              href="/"
              className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Home
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        <div className="surface-panel rounded-xl p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--primary)]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            Privacy &amp; Data Handling
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--foreground)] sm:text-3xl">
            How your code and account data are handled
          </h1>

          <div className="mt-5 space-y-4 text-sm leading-relaxed text-[var(--muted-foreground)]">
            <div>
              <h2 className="text-base font-semibold text-[var(--foreground)]">1. Sign-in-free Demo Mode</h2>
              <p className="mt-1">
                Guided Demo runs entirely inside your local browser session using built-in sample snippets. No demo
                scans touch real user accounts or persist to external user databases.
              </p>
            </div>

            <div>
              <h2 className="text-base font-semibold text-[var(--foreground)]">2. Signed-in Accounts</h2>
              <p className="mt-1">
                Authentication uses Firebase Auth (Google or Email). Uploaded source files, grouped alerts, and patch
                decisions are stored isolated per user ID in Firebase Realtime Database.
              </p>
            </div>

            <div>
              <h2 className="text-base font-semibold text-[var(--foreground)]">3. Credentials &amp; Secrets</h2>
              <p className="mt-1">
                OAuth tokens and server API keys are configured strictly on the backend environment and never collected
                in browser Settings forms.
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-4 border-t border-[var(--border)] pt-4 text-sm">
            <Link href="/docs" className="font-medium text-[var(--primary)] underline underline-offset-4">
              Read Documentation →
            </Link>
            <Link href="/?demo=1" className="font-medium text-[var(--primary)] underline underline-offset-4">
              Try Guided Demo →
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
