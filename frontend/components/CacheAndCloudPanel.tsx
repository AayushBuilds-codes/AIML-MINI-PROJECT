"use client";

import { Cpu, Cloud, Trash2, Download, RefreshCw, Sparkles } from "lucide-react";
import type { CacheStats, CloudStats, CloudArtifactItem } from "@/lib/types";
import { api } from "@/lib/api";
import { formatBytes as fmtBytes } from "@/lib/utils";

type CacheAndCloudPanelProps = {
  cacheStats: CacheStats | null;
  cloudStats: CloudStats | null;
  artifacts: CloudArtifactItem[];
  activeScanId?: number;
  clientCacheStats: { entries: number; hits: number; misses: number; hitRate: number };
  onClearCache: () => Promise<void>;
  onOffloadActive: () => Promise<void>;
  onDeleteArtifact: (artifactId: number) => Promise<void>;
  onRefresh: () => Promise<void>;
};

export function CacheAndCloudPanel({
  cacheStats,
  cloudStats,
  artifacts,
  activeScanId,
  clientCacheStats,
  onClearCache,
  onOffloadActive,
  onDeleteArtifact,
  onRefresh,
}: CacheAndCloudPanelProps) {
  const totalLookups = (cacheStats?.hits ?? 0) + (cacheStats?.misses ?? 0);
  const hitPct = totalLookups ? Math.round(((cacheStats?.hits ?? 0) / totalLookups) * 100) : 0;
  const origBytes = cloudStats?.total_original_bytes ?? 0;
  const compBytes = cloudStats?.total_compressed_bytes ?? 0;
  const compRatio = origBytes > 0 ? Math.round((compBytes / origBytes) * 100) : 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Cache Memory */}
        <section className="surface-panel rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Cpu className="h-4 w-4 text-teal-300" />
                Hybrid Cache Memory
              </h3>
              <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                L0 Browser ({clientCacheStats.entries} keys) · L1 LRU · {cacheStats?.tier_mode || "l1_memory_only"}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onRefresh}
                aria-label="Refresh cache and cloud telemetry"
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={onClearCache}
                className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Purge
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-4 gap-2.5">
            {[
              { label: "Hit Rate", val: `${cacheStats?.hit_rate_pct ?? 0}%`, color: "text-teal-300" },
              { label: "Hits", val: String(cacheStats?.hits ?? 0), color: "text-sky-300" },
              { label: "Entries", val: `${cacheStats?.l1_entries ?? 0}/${cacheStats?.max_entries ?? 512}`, color: "text-violet-300" },
              { label: "RAM", val: fmtBytes(cacheStats?.memory_bytes ?? 0), color: "text-white" },
            ].map((m) => (
              <div key={m.label} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                <p className="font-mono text-[10px] uppercase text-slate-500">{m.label}</p>
                <p className={`mt-1 font-mono text-sm font-bold tabular-nums ${m.color}`}>{m.val}</p>
              </div>
            ))}
          </div>

          {/* Live Hit/Miss Ratio Bar */}
          <div className="mt-4 space-y-1">
            <div className="flex justify-between font-mono text-[10px] text-slate-400">
              <span>Hits ({cacheStats?.hits ?? 0})</span>
              <span>Misses ({cacheStats?.misses ?? 0})</span>
            </div>
            <div className="flex h-2 overflow-hidden rounded-full bg-slate-900">
              <div className="bg-teal-400 transition-all duration-500" style={{ width: `${hitPct}%` }} />
            </div>
          </div>

          <div className="mt-4 max-h-48 space-y-1 overflow-auto rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-[11px]">
            {cacheStats?.recent_keys?.length ? (
              cacheStats.recent_keys.map((entry) => (
                <div key={entry.key} className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-white/[0.03]">
                  <span className="truncate text-slate-300">{entry.key}</span>
                  <span className="shrink-0 tabular-nums text-teal-300">
                    {fmtBytes(entry.size_bytes)} · {entry.ttl_remaining}s
                  </span>
                </div>
              ))
            ) : (
              <p className="py-4 text-center text-slate-500">Cache is cold.</p>
            )}
          </div>
        </section>

        {/* Account Cloud Vault */}
        <section className="surface-panel rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Cloud className="h-4 w-4 text-sky-300" />
                Account Cloud Vault
              </h3>
              <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                {cloudStats?.providers?.join(", ") || "aura_cloud_vault"} · {cloudStats?.db_backend || "sqlite"}
              </p>
            </div>
            {activeScanId && (
              <button
                onClick={onOffloadActive}
                className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Offload Active Scan
              </button>
            )}
          </div>

          <p className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs leading-relaxed text-slate-400">
            Cold artifacts (raw source files, hardened outputs, and SARIF reports) are compressed with{" "}
            <code className="font-mono text-slate-200">zlib</code> and isolated per account so hot memory stays minimal.
          </p>

          <div className="mt-4 grid grid-cols-4 gap-2.5">
            {[
              { label: "Objects", val: String(cloudStats?.artifact_count ?? 0), color: "text-sky-300" },
              { label: "Raw", val: fmtBytes(origBytes), color: "text-slate-300" },
              { label: "Cloud", val: fmtBytes(compBytes), color: "text-teal-300" },
              { label: "Saved", val: `${cloudStats?.compression_savings_pct ?? 0}%`, color: "text-violet-300" },
            ].map((m) => (
              <div key={m.label} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                <p className="font-mono text-[10px] uppercase text-slate-500">{m.label}</p>
                <p className={`mt-1 font-mono text-sm font-bold tabular-nums ${m.color}`}>{m.val}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-1">
            <div className="flex justify-between font-mono text-[10px] text-slate-400">
              <span>Compressed Footprint ({compRatio}%)</span>
              <span>{fmtBytes(cloudStats?.bytes_saved ?? 0)} reclaimed</span>
            </div>
            <div className="flex h-2 overflow-hidden rounded-full bg-slate-900">
              <div className="bg-sky-400 transition-all duration-500" style={{ width: `${compRatio}%` }} />
            </div>
          </div>
        </section>
      </div>

      {/* Artifacts Table */}
      <section className="surface-panel overflow-hidden rounded-xl">
        <div className="border-b border-slate-800 bg-slate-950/60 px-5 py-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Stored Cloud Objects ({artifacts.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/40 font-mono text-[10px] uppercase text-slate-500">
                <th className="px-4 py-2.5">Key & Filename</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Provider</th>
                <th className="px-4 py-2.5">Size</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {artifacts.map((art) => (
                <tr key={art.artifact_id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3">
                    <p className="font-medium text-white">{art.filename}</p>
                    <p className="font-mono text-[10px] text-slate-500">{art.cloud_key}</p>
                  </td>
                  <td className="px-4 py-3 font-mono text-violet-300">{art.artifact_type}</td>
                  <td className="px-4 py-3 font-mono text-teal-300">{art.storage_provider}</td>
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-300">
                    {fmtBytes(art.original_bytes)} → {fmtBytes(art.compressed_bytes)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void api.downloadCloudArtifact(art.artifact_id, art.filename)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:border-slate-500"
                      >
                        <Download className="h-3 w-3" />
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteArtifact(art.artifact_id)}
                        aria-label={`Delete artifact ${art.filename}`}
                        className="rounded border border-rose-500/30 bg-rose-500/10 p-1 text-rose-300 hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {artifacts.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No cloud artifacts stored under this account yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
