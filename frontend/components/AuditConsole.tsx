"use client";

import { RefreshCw, Terminal } from "lucide-react";
import type { AuditLogItem } from "@/lib/types";
import { formatIndiaTime } from "@/lib/utils";

type AuditConsoleProps = {
  logs: AuditLogItem[];
  onRefresh: () => Promise<void>;
};

export function AuditConsole({ logs, onRefresh }: AuditConsoleProps) {
  return (
    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--background)] px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-base font-semibold text-[var(--foreground)]">Pipeline &amp; Account Audit Log</h2>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--muted)]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      <div className="max-h-[580px] space-y-2 overflow-auto bg-[var(--background)] p-4 font-mono text-xs">
        {logs.map((log) => (
          <div
            key={log.log_id}
            className="flex flex-wrap items-baseline gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2.5"
          >
            <span className="tabular-nums text-[var(--muted-foreground)]">{formatIndiaTime(log.created_at)}</span>
            <span
              className={`rounded px-2 py-0.5 text-xs font-semibold ${
                log.category === "CACHE_HIT"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : log.category === "CLOUD" || log.category === "DEMO"
                  ? "bg-blue-500/15 text-blue-700 dark:text-blue-300"
                  : log.category === "AI_PATCH"
                  ? "bg-violet-500/15 text-violet-700 dark:text-violet-300"
                  : "bg-[var(--muted)] text-[var(--foreground)]"
              }`}
            >
              {log.category}
            </span>
            <span className="font-semibold text-[var(--foreground)]">{log.action}</span>
            <span className="break-words text-[var(--muted-foreground)]">{log.details}</span>
          </div>
        ))}
        {logs.length === 0 && (
          <p className="py-10 text-center text-sm text-[var(--muted-foreground)]">No audit events recorded yet.</p>
        )}
      </div>
    </section>
  );
}
