"use client";

import { Cloud, Trash2, Download, RefreshCw, Sparkles, ShieldCheck } from "lucide-react";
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
  cloudStats,
  artifacts,
  activeScanId,
  onOffloadActive,
  onDeleteArtifact,
  onRefresh,
}: CacheAndCloudPanelProps) {
  const origBytes = cloudStats?.total_original_bytes ?? 0;
  const compBytes = cloudStats?.total_compressed_bytes ?? 0;
  const compRatio = origBytes > 0 ? Math.round((compBytes / origBytes) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Account Cloud Vault */}
      <section className="surface-panel rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Cloud className="h-4 w-4 text-sky-300" />
              Account Cloud Vault
            </h3>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400">
              Account #{cloudStats?.user_id ?? "—"} · {cloudStats?.db_backend || "sqlite"} · Direct per-account persistence
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh cloud vault"
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            {activeScanId && (
              <button
                type="button"
                onClick={onOffloadActive}
                className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Save Active Scan
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2.5 text-xs text-slate-300">
          <ShieldCheck className="h-4 w-4 shrink-0 text-teal-400" />
          <span>
            All scans, patches, and compressed artifacts are saved directly to your account without intermediate cache memory.
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { label: "Objects", val: String(cloudStats?.artifact_count ?? 0), color: "text-sky-300" },
            { label: "Raw Size", val: fmtBytes(origBytes), color: "text-slate-300" },
            { label: "Compressed", val: fmtBytes(compBytes), color: "text-teal-300" },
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
            <span>Storage Footprint ({compRatio}%)</span>
            <span>{fmtBytes(cloudStats?.bytes_saved ?? 0)} saved</span>
          </div>
          <div className="flex h-2 overflow-hidden rounded-full bg-slate-900">
            <div className="bg-sky-400 transition-all duration-500" style={{ width: `${compRatio}%` }} />
          </div>
        </div>
      </section>

      {/* Artifacts Table */}
      <section className="surface-panel overflow-hidden rounded-xl">
        <div className="border-b border-slate-800 bg-slate-950/60 px-5 py-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Stored Account Objects ({artifacts.length})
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
