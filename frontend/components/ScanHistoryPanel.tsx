"use client";

import { useMemo } from "react";
import { Play, Trash2, Cloud, Cpu } from "lucide-react";
import type { ScanSummary } from "@/lib/types";
import { formatIndiaDateTime, formatUniqueScanLabel } from "@/lib/utils";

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
  const duplicateFilenames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of scans) counts.set(s.filename, (counts.get(s.filename) || 0) + 1);
    return new Set(
      Array.from(counts.entries())
        .filter(([, count]) => count > 1)
        .map(([name]) => name)
    );
  }, [scans]);

  return (
    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
      <div className="border-b border-[var(--border)] bg-[var(--background)] px-5 py-3.5">
        <h2 className="text-base font-semibold text-[var(--foreground)]">Scan Registry ({scans.length})</h2>
        <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
          Scan sessions stored per workspace. Duplicate filenames include scan IDs and hashes.
        </p>
      </div>

      {/* Mobile card list (375px safe) */}
      <div className="divide-y divide-[var(--border)] md:hidden">
        {scans.map((s) => {
          const isActive = s.scan_id === activeScanId;
          const displayLabel = formatUniqueScanLabel(s, duplicateFilenames);
          return (
            <div key={s.scan_id} className={`p-4 ${isActive ? "bg-blue-500/10" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-all font-mono text-sm font-semibold text-[var(--foreground)]">
                    {displayLabel}
                  </p>
                  <p className="mt-1 font-mono text-xs text-[var(--muted-foreground)]">
                    {s.language} · {s.line_count} LOC · Score {s.security_score}/100 · {s.fixed_count}/{s.alerts_count} fixed
                  </p>
                  {s.created_at && (
                    <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">{formatIndiaDateTime(s.created_at)}</p>
                  )}
                </div>
                {isActive && (
                  <span className="shrink-0 rounded bg-blue-600/15 px-2 py-0.5 font-mono text-xs font-semibold text-blue-700 dark:text-blue-300">
                    ACTIVE
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectScan(s.scan_id)}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  <Play className="h-3.5 w-3.5" />
                  Open in Scanner
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteScan(s.scan_id)}
                  aria-label={`Delete scan ${displayLabel}`}
                  className="rounded-md border border-rose-500/35 bg-rose-500/10 p-1.5 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--background)] font-mono text-xs uppercase text-[var(--muted-foreground)]">
              <th className="px-4 py-2.5">Target &amp; Engine</th>
              <th className="px-4 py-2.5">Score</th>
              <th className="px-4 py-2.5">Remediation</th>
              <th className="px-4 py-2.5">Storage</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {scans.map((s) => {
              const isActive = s.scan_id === activeScanId;
              const displayLabel = formatUniqueScanLabel(s, duplicateFilenames);
              return (
                <tr key={s.scan_id} className={isActive ? "bg-blue-500/8" : "hover:bg-[var(--muted)]/50"}>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[var(--foreground)]">{displayLabel}</span>
                      {isActive && (
                        <span className="rounded bg-blue-600/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-blue-700 dark:text-blue-300">
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-[var(--muted-foreground)]">
                      {s.language} · {s.line_count} LOC · {s.scanner_used}
                      {s.created_at ? ` · ${formatIndiaDateTime(s.created_at)}` : ""}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold tabular-nums text-[var(--foreground)]">
                    {s.security_score}/100
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-[var(--muted-foreground)]">
                    {s.fixed_count}/{s.alerts_count} fixed
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1.5 font-mono text-xs">
                      {s.cache_hit && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300">
                          <Cpu className="h-3 w-3" /> CACHE
                        </span>
                      )}
                      {s.cloud_offloaded && (
                        <span className="inline-flex items-center gap-1 rounded bg-blue-500/15 px-1.5 py-0.5 text-blue-700 dark:text-blue-300">
                          <Cloud className="h-3 w-3" /> CLOUD
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectScan(s.scan_id)}
                        className="inline-flex items-center gap-1 rounded-md border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-500/20 dark:text-blue-300"
                      >
                        <Play className="h-3 w-3" />
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteScan(s.scan_id)}
                        aria-label={`Delete scan ${displayLabel}`}
                        className="rounded-md border border-rose-500/35 bg-rose-500/10 p-1.5 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {scans.length === 0 && (
        <div className="px-6 py-12 text-center text-sm text-[var(--muted-foreground)]">
          No scans recorded yet. Open Scanner to upload or scan a snippet.
        </div>
      )}
    </section>
  );
}
