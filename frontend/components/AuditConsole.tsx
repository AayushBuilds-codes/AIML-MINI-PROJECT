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
    <section className="surface-panel overflow-hidden rounded-xl">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-teal-300" />
          <h2 className="text-sm font-semibold text-white">Pipeline & Account Audit Log</h2>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:text-white"
        >
          <RefreshCw className="h-3 w-3" />
          Refresh
        </button>
      </div>

      <div className="max-h-[580px] space-y-1.5 overflow-auto bg-[#050811] p-4 font-mono text-xs">
        {logs.map((log) => (
          <div
            key={log.log_id}
            className="flex flex-wrap items-baseline gap-2.5 rounded border border-slate-800/60 bg-slate-950/70 px-3 py-2"
          >
            <span className="text-[11px] tabular-nums text-slate-500">
              {formatIndiaTime(log.created_at)}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                log.category === "CACHE_HIT"
                  ? "bg-teal-500/15 text-teal-300"
                  : log.category === "CLOUD"
                  ? "bg-sky-500/15 text-sky-300"
                  : log.category === "AI_PATCH"
                  ? "bg-violet-500/15 text-violet-300"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              {log.category}
            </span>
            <span className="font-semibold text-white">{log.action}</span>
            <span className="text-slate-400">{log.details}</span>
          </div>
        ))}
        {logs.length === 0 && (
          <p className="py-8 text-center text-slate-500">No audit events recorded yet.</p>
        )}
      </div>
    </section>
  );
}
