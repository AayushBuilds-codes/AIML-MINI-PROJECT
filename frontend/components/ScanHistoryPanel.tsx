"use client";

import { Play, Trash2, Cloud, Cpu } from "lucide-react";
import type { ScanSummary } from "@/lib/types";
import { formatIndiaDateTime } from "@/lib/utils";

type ScanHistoryPanelProps = {
  scans: ScanSummary[];
  activeScanId?: number;
  onSelectScan: (scanId: number) => Promise<void>;
  onDeleteScan: (scanId: number) => Promise<void>;
};

export function ScanHistoryPanel({
  scans,
  activeScanId,
  onSelectScan,
  onDeleteScan,
}: ScanHistoryPanelProps) {
  return (
    <section className="surface-panel overflow-hidden rounded-xl">
      <div className="border-b border-slate-800 bg-slate-950/60 px-5 py-3.5">
        <h2 className="text-sm font-semibold text-white">Scan Registry ({scans.length})</h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Account-isolated scan history stored per user in Firebase.
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-950/40 font-mono text-[10px] uppercase text-slate-500">
              <th className="px-4 py-2.5">Target & Engine</th>
              <th className="px-4 py-2.5">Posture</th>
              <th className="px-4 py-2.5">Remediation</th>
              <th className="px-4 py-2.5">Storage</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {scans.map((s) => {
              const isActive = s.scan_id === activeScanId;
              return (
                <tr key={s.scan_id} className={isActive ? "bg-teal-500/8" : "hover:bg-white/[0.02]"}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-white">{s.filename}</span>
                      {isActive && (
                        <span className="rounded bg-teal-500/20 px-1.5 py-0.5 font-mono text-[10px] text-teal-300">
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {s.language} · {s.line_count} LOC · {s.scanner_used}
                      {s.created_at ? ` · ${formatIndiaDateTime(s.created_at)}` : ""}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold tabular-nums text-slate-200">
                    {s.security_score}/100
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-300">
                    {s.fixed_count}/{s.alerts_count} fixed
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1.5 font-mono text-[10px]">
                      {s.cache_hit && (
                        <span className="inline-flex items-center gap-1 rounded bg-teal-500/15 px-1.5 py-0.5 text-teal-300">
                          <Cpu className="h-3 w-3" /> CACHE
                        </span>
                      )}
                      {s.cloud_offloaded && (
                        <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                          <Cloud className="h-3 w-3" /> VAULT
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => onSelectScan(s.scan_id)}
                        className="inline-flex items-center gap-1 rounded border border-teal-400/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-medium text-teal-200 hover:bg-teal-500/20"
                      >
                        <Play className="h-3 w-3" />
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteScan(s.scan_id)}
                        aria-label={`Delete scan ${s.filename}`}
                        className="rounded border border-rose-500/30 bg-rose-500/10 p-1 text-rose-300 hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {scans.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No scan sessions recorded under this account yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
