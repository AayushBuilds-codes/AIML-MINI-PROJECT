"use client";

import { useState } from "react";
import Link from "next/link";
import { Shield, ArrowRight, Bot, Cpu, Cloud, Code2, CheckCircle2, Lock, Terminal } from "lucide-react";

type WebsiteLandingProps = {
  onLaunchSandbox: () => Promise<void>;
  launching: boolean;
};

const DEMOS = [
  {
    id: "python",
    label: "Python · SQLi & Secret",
    filename: "auth_service.py",
    lines: [
      { no: 1, code: "import os, sqlite3", issue: null },
      { no: 2, code: 'API_KEY = "sk_live_hardcoded_secret_987"', issue: "CWE-798 · Hardcoded Secret → os.getenv('API_KEY')" },
      { no: 3, code: "def get_user(username):", issue: null },
      { no: 4, code: '    q = f"SELECT * FROM users WHERE name=\'{username}\'"', issue: "CWE-89 · SQL Injection → Parameterized query (?)" },
      { no: 5, code: "    return conn.execute(q).fetchall()", issue: null },
    ],
  },
  {
    id: "node",
    label: "Node.js · Command Injection",
    filename: "avatar_worker.js",
    lines: [
      { no: 1, code: "const { exec } = require('child_process');", issue: null },
      { no: 2, code: "function resizeAvatar(url) {", issue: null },
      { no: 3, code: "  const cmd = `wget ${url} -O /tmp/img.jpg`;", issue: "CWE-78 · OS Command Injection → Use execFile() with array args" },
      { no: 4, code: "  return exec(cmd);", issue: null },
    ],
  },
  {
    id: "crypto",
    label: "Auth · Broken Hash & Traversal",
    filename: "receipt_api.js",
    lines: [
      { no: 1, code: "const crypto = require('crypto');", issue: null },
      { no: 2, code: "const hash = crypto.createHash('md5').update(pw).digest('hex');", issue: "CWE-327 · Weak MD5 Hash → Upgrade to scrypt / bcrypt" },
      { no: 3, code: "const file = `/var/receipts/${req.query.file}`;", issue: "CWE-22 · Path Traversal → Enforce path.basename()" },
    ],
  },
];

const CAPABILITIES = [
  { icon: <Code2 className="h-4 w-4 text-teal-300" />, title: "Split-Pane Security Workbench", desc: "Clickable gutter markers, live code editor, and synchronized hardened diff comparison." },
  { icon: <Bot className="h-4 w-4 text-sky-300" />, title: "Dynamically Trainable AI Guide", desc: "Ask questions about any feature or active scan, and teach custom rules in Train AI." },
  { icon: <Cpu className="h-4 w-4 text-violet-300" />, title: "Hybrid L0 / L1 / L2 Cache", desc: "SHA-256 scan and AI patch memoization delivers instant repeat hits and telemetry." },
  { icon: <Cloud className="h-4 w-4 text-teal-300" />, title: "Per-Account Cloud Vault", desc: "Cold files and SARIF reports zlib-compress into isolated account cloud storage." },
  { icon: <CheckCircle2 className="h-4 w-4 text-sky-300" />, title: "Sandbox Syntax Validation", desc: "Every AI or inline custom patch is syntax-checked before modifying your output." },
  { icon: <Terminal className="h-4 w-4 text-violet-300" />, title: "Google OAuth & SARIF Exports", desc: "Sign in with Google or email, press Ctrl+K for commands, and export SARIF/Markdown/JSON." },
];

export function WebsiteLanding({ onLaunchSandbox, launching }: WebsiteLandingProps) {
  const [demoTab, setDemoTab] = useState("python");
  const activeDemo = DEMOS.find((d) => d.id === demoTab) || DEMOS[0];
  const openAssistant = () => window.dispatchEvent(new CustomEvent("aura:open-assistant"));

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#060913]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-teal-400/35 bg-teal-500/10">
              <Shield className="h-4 w-4 text-teal-300" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-white">Aura Security Platform</span>
          </div>

          <nav className="hidden items-center gap-6 text-xs font-medium text-slate-400 md:flex">
            <a href="#preview" className="transition hover:text-white">Live Preview</a>
            <a href="#capabilities" className="transition hover:text-white">Architecture</a>
            <button onClick={openAssistant} className="inline-flex items-center gap-1.5 text-teal-300 transition hover:text-teal-200">
              <Bot className="h-3.5 w-3.5" />
              AI Guide
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link href="/login" className="rounded-lg border border-slate-700 bg-slate-900/80 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white">
              Sign In
            </Link>
            <button onClick={onLaunchSandbox} disabled={launching} className="aura-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {launching ? "Opening..." : "Try Live Sandbox"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <section className="mx-auto w-full max-w-6xl px-4 pt-14 pb-12 sm:px-6 lg:pt-20">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-500/10 px-3 py-1 font-mono text-[11px] text-teal-300">
              SAST · AI Auto-Patch · Hybrid Cache · Cloud Vault
            </div>
            <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
              Find, prioritize, and patch code vulnerabilities in seconds.
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
              Aura unifies multi-language static analysis, ML risk clustering, Gemini AI patching, and a dynamically trainable AI website guide—backed by per-account Cloud Vault storage.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button onClick={onLaunchSandbox} disabled={launching} className="aura-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
                {launching ? "Starting..." : "Launch Interactive Workspace"}
                <ArrowRight className="h-4 w-4" />
              </button>
              <Link href="/login" className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/90 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white">
                <Lock className="h-3.5 w-3.5 text-teal-300" />
                Sign In / Google OAuth
              </Link>
              <button onClick={openAssistant} className="inline-flex items-center gap-2 rounded-lg border border-teal-400/30 bg-teal-500/10 px-4 py-2.5 text-xs font-semibold text-teal-200 transition hover:bg-teal-500/20">
                <Bot className="h-3.5 w-3.5" />
                Ask AI Guide
              </button>
            </div>
          </div>

          <div id="preview" className="lg:col-span-6">
            <div className="surface-panel overflow-hidden rounded-xl shadow-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/80 px-3.5 py-2.5">
                <div className="flex items-center gap-1">
                  {DEMOS.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => setDemoTab(d.id)}
                      className={`rounded-md px-2.5 py-1 font-mono text-[11px] transition ${
                        demoTab === d.id ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[10px] text-teal-300">{activeDemo.filename}</span>
              </div>
              <div className="bg-[#050811] p-4 font-mono text-xs leading-6">
                {activeDemo.lines.map((line) => (
                  <div key={line.no} className="space-y-1">
                    <div className={`flex items-start rounded px-2 ${line.issue ? "bg-rose-500/12 text-rose-100" : "text-slate-300"}`}>
                      <span className="mr-3 w-5 select-none text-right text-slate-600">{line.no}</span>
                      <span className="whitespace-pre-wrap">{line.code}</span>
                    </div>
                    {line.issue && (
                      <div className="ml-8 rounded border border-teal-400/25 bg-teal-500/10 px-2.5 py-1 text-[11px] text-teal-200">
                        {line.issue}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="capabilities" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
        <div className="mb-6">
          <h2 className="text-xl font-semibold text-white">End-to-End Platform Architecture</h2>
          <p className="mt-1 text-xs text-slate-400">Built for fast developer triage, multi-tier caching, and isolated cloud storage.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((card) => (
            <div key={card.title} className="surface-panel rounded-xl p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                {card.icon}
                {card.title}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">{card.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="mt-auto border-t border-slate-800/80 py-6 text-center font-mono text-[11px] text-slate-500">
        Aura Security Platform · Hybrid SAST, Dynamic RAG Assistant & Cloud Vault
      </footer>
    </div>
  );
}
