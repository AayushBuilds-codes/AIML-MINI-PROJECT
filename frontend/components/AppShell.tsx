"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  LayoutDashboard,
  ListFilter,
  GitPullRequestDraft,
  TerminalSquare,
  History,
  Activity,
  Bell,
  LogOut,
  Menu,
  X,
  Command,
  Search,
  Wand2,
  Download,
  LogIn,
  Settings as SettingsIcon,
} from "lucide-react";
import type {
  UserProfile,
  CloudStats,
  ScanSummary,
  WorkspaceRepository,
  AuditLogItem,
} from "@/lib/types";
import { api } from "@/lib/api";
import { ThemeToggle } from "@/components/ThemeProvider";
import { DevSecOpsLogo } from "@/components/DevSecOpsLogo";

export type NavSection =
  | "overview"
  | "queue"
  | "review"
  | "workbench"
  | "history"
  | "console"
  | "settings";

type CommandAction = {
  id: string;
  label: string;
  hint: string;
  run: () => void;
};

type AppShellProps = {
  user: UserProfile | null;
  activeSection: NavSection;
  onSectionChange: (s: NavSection) => void;
  activeScan: ScanSummary | null;
  repositories: WorkspaceRepository[];
  duplicatesGrouped: number;
  waitingForReview: number;
  alertsCount: number;
  fixedCount: number;
  scansCount: number;
  cloudStats: CloudStats | null;
  auditLogs?: AuditLogItem[];
  onFixAll?: () => void;
  fixingAll?: boolean;
  onLogout?: () => void;
  onGoHome?: () => void;
  onSelectRepository?: (scanId: number) => void;
  commands: CommandAction[];
  children: React.ReactNode;
};

const SECTION_LABELS: Record<NavSection, string> = {
  overview: "Overview",
  queue: "Alerts",
  review: "Patches",
  workbench: "Scanner",
  history: "History",
  console: "Audit",
  settings: "Settings",
};

export function AppShell({
  user,
  activeSection,
  onSectionChange,
  activeScan,
  repositories,
  duplicatesGrouped,
  waitingForReview,
  alertsCount,
  fixedCount,
  scansCount,
  auditLogs = [],
  onFixAll,
  fixingAll = false,
  onLogout,
  onGoHome,
  onSelectRepository,
  commands,
  children,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(232);
  const [resizing, setResizing] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try {
        const saved = Number(window.localStorage.getItem("devsecops_sidebar_width"));
        if (!Number.isNaN(saved) && saved >= 180 && saved <= 420) {
          setSidebarWidth(saved);
        }
      } catch {
        // ignore
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: MouseEvent) => {
      const clamped = Math.max(180, Math.min(420, e.clientX));
      setSidebarWidth(clamped);
    };
    const onUp = () => {
      setResizing(false);
      try {
        window.localStorage.setItem("devsecops_sidebar_width", String(sidebarWidth));
      } catch {
        // ignore
      }
    };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [resizing, sidebarWidth]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setPaletteQuery("");
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
        setNotifOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, []);

  const primaryNav: { id: NavSection; label: string; icon: React.ReactNode; badge?: string }[] = [
    { id: "overview", label: "Overview", icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: "queue", label: "Alerts", icon: <ListFilter className="h-4 w-4" /> },
    {
      id: "review",
      label: "Patches",
      icon: <GitPullRequestDraft className="h-4 w-4" />,
      badge: waitingForReview > 0 ? String(waitingForReview) : undefined,
    },
  ];

  const toolsNav: { id: NavSection; label: string; icon: React.ReactNode; badge?: string }[] = [
    {
      id: "workbench",
      label: "Scanner",
      icon: <TerminalSquare className="h-4 w-4" />,
      badge: alertsCount > 0 ? `${fixedCount}/${alertsCount}` : undefined,
    },
    {
      id: "history",
      label: "History",
      icon: <History className="h-4 w-4" />,
      badge: scansCount > 0 ? String(scansCount) : undefined,
    },
    { id: "console", label: "Audit", icon: <Activity className="h-4 w-4" /> },
  ];

  const initials = user
    ? user.name
        .split(" ")
        .map((p) => p[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "ST";

  const filteredCommands = commands.filter(
    (c) =>
      !paletteQuery.trim() ||
      c.label.toLowerCase().includes(paletteQuery.toLowerCase()) ||
      c.hint.toLowerCase().includes(paletteQuery.toLowerCase())
  );

  return (
    <div
      style={{ "--sidebar-width": `${sidebarWidth}px` } as React.CSSProperties}
      className="min-h-screen bg-[var(--background)] text-[var(--foreground)] md:grid md:grid-cols-[var(--sidebar-width)_minmax(0,1fr)]"
    >
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-xs md:hidden"
        />
      )}

      {/* Left Sidebar (Resizable on desktop) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[232px] flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar)] transition-transform md:relative md:w-[var(--sidebar-width)] md:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          title="Drag to resize sidebar (double-click to reset)"
          onMouseDown={(e) => {
            e.preventDefault();
            setResizing(true);
          }}
          onDoubleClick={() => {
            setSidebarWidth(232);
            try {
              window.localStorage.setItem("devsecops_sidebar_width", "232");
            } catch {
              // ignore
            }
          }}
          className={`hidden md:block absolute top-0 right-0 z-20 h-full w-1.5 cursor-col-resize transition-colors ${
            resizing ? "bg-[var(--primary)]/70" : "hover:bg-[var(--primary)]/40"
          }`}
        />
        <div className="flex h-14 items-center justify-between border-b border-[var(--sidebar-border)] px-4">
          <button
            type="button"
            onClick={onGoHome}
            className="flex items-center gap-2.5 text-left transition hover:opacity-85"
            title="Back to Home"
          >
            <DevSecOpsLogo className="h-7 w-7" />
            <span className="text-sm font-semibold tracking-tight text-[var(--foreground)]">
              DevSecOps
            </span>
          </button>
          <button
            onClick={() => setSidebarOpen(false)}
            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            <p className="px-2.5 pb-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
              Workspace
            </p>
            {primaryNav.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSectionChange(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[13px] font-medium transition ${
                    active
                      ? "bg-[var(--sidebar-accent)] text-[var(--accent-foreground)]"
                      : "text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    {item.label}
                  </span>
                  {item.badge && (
                    <span className="rounded-full bg-[var(--card)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--foreground)] ring-1 ring-[var(--border)]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {user && (
            <div className="space-y-1">
              <p className="px-2.5 pb-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
                Tools
              </p>
              {toolsNav.map((item) => {
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSectionChange(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[13px] font-medium transition ${
                      active
                        ? "bg-[var(--sidebar-accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {item.icon}
                      {item.label}
                    </span>
                    {item.badge && (
                      <span className="rounded-full bg-[var(--card)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--foreground)] ring-1 ring-[var(--border)]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  onSectionChange("settings");
                  setSidebarOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[13px] font-medium transition ${
                  activeSection === "settings"
                    ? "bg-[var(--sidebar-accent)] text-[var(--accent-foreground)]"
                    : "text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <SettingsIcon className="h-4 w-4" />
                  Settings
                </span>
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="px-2.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
              Connected Sources
            </p>
            {repositories.length > 0 ? (
              <div className="space-y-1 px-2.5">
                {repositories.slice(0, 6).map((repo) => {
                  const isActive = activeScan?.scan_id === repo.scan_id;
                  return (
                    <button
                      key={repo.scan_id}
                      type="button"
                      title={`Open ${repo.filename} in Scanner`}
                      onClick={() => {
                        onSelectRepository?.(repo.scan_id);
                        setSidebarOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-xs transition ${
                        isActive
                          ? "border-[var(--primary)] bg-[var(--sidebar-accent)] text-[var(--accent-foreground)]"
                          : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:border-[var(--primary)]/60 hover:bg-[var(--hover-bg)]"
                      }`}
                    >
                      <span className="truncate font-mono text-[11px]">
                        {repo.filename}
                      </span>
                      <span className="ml-2 shrink-0 font-mono text-[10px] text-[var(--muted-foreground)]">
                        {repo.alerts_count}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onSectionChange("workbench");
                  setSidebarOpen(false);
                }}
                className="mx-2.5 block text-left text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:underline"
              >
                Open Scanner to add files →
              </button>
            )}
          </div>
        </nav>

        {/* Bottom Noise Reduction Callout */}
        <div className="border-t border-[var(--sidebar-border)] p-3">
          <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
            <p className="text-xs font-semibold text-[var(--foreground)]">Noise reduction</p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">
              {duplicatesGrouped} repeated signals grouped in this workspace.
            </p>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          style={{ background: "var(--header-bg)" }}
          className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--border)] px-4 backdrop-blur-md sm:px-6"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] md:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[var(--muted-foreground)]">Workspace</span>
              <span className="text-[var(--muted-foreground)]/50">/</span>
              <span className="font-medium text-[var(--foreground)]">
                {SECTION_LABELS[activeSection]}
              </span>
            </div>
          </div>

          <div className="relative flex items-center gap-2">
            <ThemeToggle />

            {user && (
              <button
                type="button"
                onClick={() => {
                  setPaletteOpen(true);
                  setPaletteQuery("");
                }}
                className="hidden items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--muted)] px-2.5 py-1 text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] sm:inline-flex"
              >
                <Search className="h-3 w-3" />
                <span>Commands</span>
                <kbd className="rounded bg-[var(--card)] px-1 py-0.5 font-mono text-[10px] ring-1 ring-[var(--border)]">
                  Ctrl+K
                </kbd>
              </button>
            )}

            {user && activeScan && alertsCount > 0 && fixedCount < alertsCount && onFixAll && (
              <button
                type="button"
                onClick={onFixAll}
                disabled={fixingAll}
                className="aura-btn-primary hidden items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-50 sm:inline-flex"
              >
                <Wand2 className="h-3.5 w-3.5" />
                {fixingAll ? "Patching..." : "Fix All"}
              </button>
            )}

            {user && activeScan && (
              <button
                type="button"
                onClick={() => void api.downloadFixedFile(activeScan.scan_id, `fixed_${activeScan.filename}`)}
                className="hidden items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--hover-bg)] lg:inline-flex"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
              </button>
            )}

            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                className="relative rounded-md border border-[var(--border)] bg-[var(--card)] p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
              >
                <Bell className="h-4 w-4" />
                {auditLogs.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[var(--primary)]" />
                )}
              </button>

              {notifOpen && (
                <div className="surface-panel absolute top-10 right-0 z-50 w-72 rounded-lg p-3 shadow-lg">
                  <p className="text-xs font-semibold text-[var(--foreground)]">
                    Recent workspace activity
                  </p>
                  <div className="mt-2 max-h-56 space-y-2 overflow-y-auto">
                    {auditLogs.length === 0 ? (
                      <p className="text-xs text-[var(--muted-foreground)]">No recent events yet.</p>
                    ) : (
                      auditLogs.slice(0, 6).map((log) => (
                        <div key={log.log_id} className="rounded bg-[var(--muted)] p-2 text-[11px]">
                          <p className="font-mono font-medium text-[var(--foreground)]">{log.action}</p>
                          {log.details && (
                            <p className="mt-0.5 text-[var(--muted-foreground)]">{log.details}</p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {user ? (
              <div className="flex items-center gap-1.5">
                <div
                  title={`${user.name} (${user.email})`}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent)] font-mono text-[11px] font-semibold text-[var(--accent-foreground)] ring-1 ring-teal-500/30"
                >
                  {initials}
                </div>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    title="Sign out"
                    className="rounded-md border border-[var(--border)] bg-[var(--card)] p-1.5 text-[var(--muted-foreground)] hover:bg-rose-500/10 hover:text-[var(--destructive)]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <Link
                href="/login"
                className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in
              </Link>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">{children}</main>
      </div>

      {/* Command Palette (Ctrl+K) */}
      {paletteOpen && (
        <div
          onClick={() => setPaletteOpen(false)}
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-24 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="surface-panel w-full max-w-lg overflow-hidden rounded-lg shadow-xl"
          >
            <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3.5 py-2.5">
              <Command className="h-4 w-4 text-[var(--primary)]" />
              <input
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                placeholder="Type a command or jump to view..."
                className="w-full bg-transparent text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:outline-none"
              />
              <kbd className="rounded bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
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
                  className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs text-[var(--foreground)] transition hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]"
                >
                  <span>{cmd.label}</span>
                  <span className="font-mono text-[10px] text-[var(--muted-foreground)]">
                    {cmd.hint}
                  </span>
                </button>
              ))}
              {filteredCommands.length === 0 && (
                <p className="px-3 py-6 text-center text-xs text-[var(--muted-foreground)]">
                  No matching commands.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
