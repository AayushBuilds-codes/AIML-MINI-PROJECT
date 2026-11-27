"use client";

import { useEffect, useState } from "react";
import {
  Shield,
  TerminalSquare,
  History,
  Database,
  Activity,
  Settings,
  Command,
  LogOut,
  Download,
  Wand2,
  Menu,
  X,
  Search,
  CheckCircle2,
} from "lucide-react";
import type { UserProfile, CacheStats, CloudStats, ScanSummary } from "@/lib/types";
import { api } from "@/lib/api";
import { formatBytes } from "@/lib/utils";

export type NavSection = "workbench" | "history" | "vault" | "console" | "settings";

type CommandAction = {
  id: string;
  label: string;
  hint: string;
  run: () => void;
};

type AppShellProps = {
  user: UserProfile;
  activeSection: NavSection;
  onSectionChange: (s: NavSection) => void;
  activeScan: ScanSummary | null;
  alertsCount: number;
  fixedCount: number;
  scansCount: number;
  cacheStats: CacheStats | null;
  cloudStats: CloudStats | null;
  onFixAll: () => void;
  fixingAll: boolean;
  onLogout: () => void;
  commands: CommandAction[];
  children: React.ReactNode;
};

export function AppShell({
  user,
  activeSection,
  onSectionChange,
  activeScan,
  alertsCount,
  fixedCount,
  scansCount,
  cacheStats,
  cloudStats,
  onFixAll,
  fixingAll,
  onLogout,
  commands,
  children,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setPaletteQuery("");
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navItems: { id: NavSection; label: string; icon: React.ReactNode; badge?: string }[] = [
    {
      id: "workbench",
      label: "Workbench",
      icon: <TerminalSquare className="h-4 w-4" />,
      badge: alertsCount > 0 ? `${fixedCount}/${alertsCount}` : undefined,
    },
    {
      id: "history",
      label: "Scan Registry",
      icon: <History className="h-4 w-4" />,
      badge: scansCount > 0 ? String(scansCount) : undefined,
    },
    {
      id: "vault",
      label: "Cache & Cloud",
      icon: <Database className="h-4 w-4" />,
      badge: cacheStats ? `${cacheStats.hit_rate_pct}%` : undefined,
    },
    {
      id: "console",
      label: "Audit & Telemetry",
      icon: <Activity className="h-4 w-4" />,
    },
    {
      id: "settings",
      label: "Settings & Checks",
      icon: <Settings className="h-4 w-4" />,
    },
  ];

  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const filteredCommands = commands.filter(
    (c) =>
      !paletteQuery.trim() ||
      c.label.toLowerCase().includes(paletteQuery.toLowerCase()) ||
      c.hint.toLowerCase().includes(paletteQuery.toLowerCase())
  );

  return (
    <div className="flex min-h-screen bg-[#060913] text-slate-200">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* Left Navigation Rail */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-slate-800/80 bg-[#090e1c]/95 backdrop-blur-xl transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Workspace Header */}
        <div className="flex h-12 items-center justify-between border-b border-slate-800/80 px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md border border-teal-400/35 bg-teal-500/10">
              <Shield className="h-3.5 w-3.5 text-teal-300" />
            </div>
            <div className="leading-tight">
              <span className="text-xs font-semibold tracking-tight text-white">Aura Engine</span>
              <span className="ml-1.5 font-mono text-[10px] text-teal-400">2.0</span>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <div className="flex-1 space-y-1 px-2.5 py-3">
          <p className="px-2.5 pb-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Security Workspace
          </p>
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onSectionChange(item.id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-teal-500/12 text-white ring-1 ring-teal-400/30"
                    : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className={active ? "text-teal-300" : "text-slate-500"}>{item.icon}</span>
                  {item.label}
                </span>
                {item.badge && (
                  <span className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-slate-300">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Live Telemetry & User Footer */}
        <div className="space-y-3 border-t border-slate-800/80 p-3">
          <div className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2.5 font-mono text-[10px]">
            <div className="flex items-center justify-between text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                Engine Online
              </span>
              <span className="tabular-nums text-teal-300">
                {cacheStats?.hit_rate_pct ?? 0}% cache
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-slate-500">
              <span>Cloud Vault</span>
              <span className="tabular-nums text-slate-300">
                {formatBytes(cloudStats?.total_compressed_bytes ?? 0)}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-900/50 px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2">
              {user.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.avatar_url}
                  alt={user.name}
                  className="h-6 w-6 rounded-full border border-teal-400/40 object-cover"
                />
              ) : (
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-500/20 font-mono text-[10px] font-bold text-teal-200 ring-1 ring-teal-400/30">
                  {initials}
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-200">{user.name}</p>
                <p className="truncate font-mono text-[10px] text-slate-500">{user.email}</p>
              </div>
            </div>
            <button
              onClick={onLogout}
              title="Sign out"
              className="rounded p-1 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Command Bar */}
        <header className="sticky top-0 z-30 flex h-12 items-center justify-between gap-3 border-b border-slate-800/80 bg-[#060913]/90 px-4 backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 font-mono text-xs">
              <span className="hidden text-slate-500 sm:inline">{user.auth_provider}</span>
              <span className="hidden text-slate-700 sm:inline">/</span>
              <span className="truncate font-medium text-slate-200">
                {activeScan ? activeScan.filename : "no-target-loaded"}
              </span>
              {activeScan && (
                <span className="hidden rounded border border-slate-700/80 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400 sm:inline">
                  {activeScan.language}
                </span>
              )}
              {activeScan && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                    activeScan.security_score >= 85
                      ? "bg-teal-500/15 text-teal-300"
                      : activeScan.security_score >= 60
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-rose-500/15 text-rose-300"
                  }`}
                >
                  Score {activeScan.security_score}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setPaletteOpen(true);
                setPaletteQuery("");
              }}
              className="hidden items-center gap-2 rounded-md border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-xs text-slate-400 transition hover:border-slate-700 hover:text-slate-200 sm:inline-flex"
            >
              <Search className="h-3 w-3" />
              <span>Commands</span>
              <kbd className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[10px] text-slate-400">
                Ctrl+K
              </kbd>
            </button>

            {activeScan && alertsCount > 0 && fixedCount < alertsCount && (
              <button
                onClick={onFixAll}
                disabled={fixingAll}
                className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" />
                {fixingAll ? "Patching..." : "Fix All"}
              </button>
            )}

            {activeScan && alertsCount > 0 && fixedCount === alertsCount && (
              <span className="hidden items-center gap-1 rounded-md border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-xs font-medium text-teal-300 md:inline-flex">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Hardened
              </span>
            )}

            {activeScan && (
              <a
                href={api.downloadUrl(activeScan.scan_id)}
                download
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Download</span>
              </a>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-5">{children}</main>
      </div>

      {/* Command Palette Modal (Ctrl+K) */}
      {paletteOpen && (
        <div
          onClick={() => setPaletteOpen(false)}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-24 px-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="surface-panel w-full max-w-lg overflow-hidden rounded-xl border-slate-700 shadow-2xl"
          >
            <div className="flex items-center gap-2.5 border-b border-slate-800 px-3.5 py-2.5">
              <Command className="h-4 w-4 text-teal-400" />
              <input
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                placeholder="Type a command or jump to view..."
                className="w-full bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none"
              />
              <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                ESC
              </kbd>
            </div>
            <div className="max-h-72 overflow-auto p-1.5">
              {filteredCommands.map((cmd) => (
                <button
                  key={cmd.id}
                  onClick={() => {
                    cmd.run();
                    setPaletteOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition hover:bg-teal-500/15 hover:text-white"
                >
                  <span>{cmd.label}</span>
                  <span className="font-mono text-[10px] text-slate-500">{cmd.hint}</span>
                </button>
              ))}
              {filteredCommands.length === 0 && (
                <p className="px-3 py-6 text-center text-xs text-slate-500">No matching commands.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
