"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  Play,
  Wand2,
  Check,
  X,
  RefreshCw,
  Pencil,
  Copy,
  Trash2,
  Search,
  FileCode2,
  Download,
  ChevronDown,
  ExternalLink,
} from "lucide-react";
import { VsCodeIcon } from "@/components/BrandIcons";
import type {
  QueueItem,
  PatchResult,
  ScanSummary,
  FileComparison,
  SampleFile,
} from "@/lib/types";
import { api } from "@/lib/api";
import { getChangedLineIndices } from "@/lib/utils";

type WorkbenchIDEProps = {
  scan: ScanSummary | null;
  queue: QueueItem[];
  patchesByAlert: Record<number, PatchResult>;
  comparison: FileComparison | null;
  samples: SampleFile[];
  scanning: boolean;
  fixingAll: boolean;
  loadingId: number | null;
  savingDecisionId: number | null;
  onUploadFile: (file: File) => Promise<void>;
  onScanSnippet: (filename: string, code: string) => Promise<void>;
  onFixWithAI: (alertId: number, force?: boolean) => Promise<void>;
  onFixAll: () => Promise<void>;
  onDecision: (alertId: number, decision: "approve" | "reject") => Promise<void>;
  onCustomPatch: (alertId: number, code: string) => Promise<void>;
  onDeleteScan: () => Promise<void>;
};

export function WorkbenchIDE({
  scan,
  queue,
  patchesByAlert,
  comparison,
  samples,
  scanning,
  fixingAll,
  loadingId,
  savingDecisionId,
  onUploadFile,
  onScanSnippet,
  onFixWithAI,
  onFixAll,
  onDecision,
  onCustomPatch,
  onDeleteScan,
}: WorkbenchIDEProps) {
  const [codeTab, setCodeTab] = useState<"source" | "diff" | "editor">("source");
  const [selectedAlertId, setSelectedAlertId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [severityFilter, setSeverityFilter] = useState("ALL");
  const [editingPatchId, setEditingPatchId] = useState<number | null>(null);
  const [customPatchCode, setCustomPatchCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [sampleMenuOpen, setSampleMenuOpen] = useState(false);
  const sampleMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sampleMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (sampleMenuRef.current && !sampleMenuRef.current.contains(e.target as Node)) {
        setSampleMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSampleMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [sampleMenuOpen]);

  const [editorFilename, setEditorFilename] = useState("auth_service.py");
  const [editorCode, setEditorCode] = useState(
    `import sqlite3\n\ndef authenticate(username):\n    api_secret = "sk_live_hardcoded_demo_token"\n    conn = sqlite3.connect("users.db")\n    query = f"SELECT * FROM users WHERE username = '{username}'"\n    return conn.execute(query).fetchall()\n`
  );

  const filteredQueue = useMemo(() => {
    return queue.filter((item) => {
      const sevOk = severityFilter === "ALL" || item.severity.toUpperCase() === severityFilter;
      const q = searchTerm.trim().toLowerCase();
      const textOk =
        !q ||
        item.rule_id.toLowerCase().includes(q) ||
        (item.cwe || "").toLowerCase().includes(q) ||
        String(item.line).includes(q);
      return sevOk && textOk;
    });
  }, [queue, searchTerm, severityFilter]);

  const selectedAlert = queue.find((q) => q.alert_id === selectedAlertId) || filteredQueue[0] || null;
  const selectedPatch = selectedAlert ? patchesByAlert[selectedAlert.alert_id] : undefined;

  const alertByLine = useMemo(() => {
    const map = new Map<number, QueueItem>();
    for (const item of queue) {
      if (!map.has(item.line)) map.set(item.line, item);
    }
    return map;
  }, [queue]);

  const { originalLines, fixedLines, changed } = useMemo(() => {
    const orig = comparison?.original_code ? comparison.original_code.split("\n") : [];
    const fix = comparison?.fixed_code ? comparison.fixed_code.split("\n") : [];
    return {
      originalLines: orig,
      fixedLines: fix,
      changed: getChangedLineIndices(orig, fix),
    };
  }, [comparison]);

  const fixedCount = queue.filter((q) => patchesByAlert[q.alert_id]?.status === "Approved_By_Human").length;

  const handleCopyFixed = async () => {
    if (!comparison?.fixed_code) return;
    await navigator.clipboard.writeText(comparison.fixed_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Compact Target & Ingestion Toolbar */}
      <div className="surface-panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-teal-400/50 hover:text-white">
            <Upload className="h-3.5 w-3.5 text-teal-300" />
            <span>{scanning ? "Scanning..." : "Upload File"}</span>
            <input
              type="file"
              accept=".py,.pyw,.js,.jsx,.mjs,.cjs,.ts,.tsx,.java,.c,.h,.cpp,.cc,.cxx,.hpp,.cs,.go,.rb,.php,.rs,.sql,.html,.htm,.css,.vue,.svelte,.sh,.bash,.ps1,.json,.yaml,.yml,.xml,.md"
              disabled={scanning}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) {
                  await onUploadFile(file);
                  setCodeTab("source");
                  e.target.value = "";
                }
              }}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => setCodeTab("editor")}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
              codeTab === "editor"
                ? "border-teal-400/50 bg-teal-500/15 text-teal-200"
                : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Live Editor
          </button>

          <div ref={sampleMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setSampleMenuOpen((v) => !v)}
              aria-expanded={sampleMenuOpen}
              aria-haspopup="menu"
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                sampleMenuOpen
                  ? "border-teal-400/50 bg-teal-500/15 text-white"
                  : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white"
              }`}
            >
              <span>Load Sample</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-200 ${
                  sampleMenuOpen ? "rotate-180 text-teal-300" : "text-slate-400"
                }`}
              />
            </button>
            {sampleMenuOpen && (
              <div
                role="menu"
                className="surface-elevated absolute left-0 z-30 mt-1.5 w-72 origin-top-left rounded-lg border-slate-700 p-1 shadow-2xl transition duration-150"
              >
                {samples.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-slate-400">No sample files available.</p>
                ) : (
                  samples.map((s) => (
                    <button
                      key={s.filename}
                      role="menuitem"
                      type="button"
                      onClick={async () => {
                        setSampleMenuOpen(false);
                        await onScanSnippet(s.filename, s.code);
                        setCodeTab("source");
                      }}
                      className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-teal-500/15"
                    >
                      <div>
                        <p className="font-mono font-medium text-white">{s.filename}</p>
                        <p className="text-[11px] text-slate-400">{s.title}</p>
                      </div>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-teal-300">
                        {s.language}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Target Metrics & Actions */}
        {scan ? (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span className="rounded bg-slate-900 px-2 py-1 text-slate-300 tabular-nums">
              {scan.line_count} LOC · {scan.scanner_used}
            </span>
            {scan.cache_hit && (
              <span className="rounded bg-blue-500/15 px-2 py-1 text-blue-300">CACHE HIT</span>
            )}
            <button
              type="button"
              onClick={() => void api.exportSecurityReport("sarif", scan.scan_id, `${scan.filename}.sarif.json`)}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-300 hover:border-slate-500"
            >
              <Download className="h-3 w-3" />
              SARIF
            </button>
            <button
              type="button"
              onClick={onDeleteScan}
              aria-label="Delete active scan"
              className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <span className="font-mono text-[11px] text-slate-500">
            Upload a file or load a sample to begin static analysis
          </span>
        )}
      </div>

      {/* Split-Pane IDE Workspace */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT PANE: Interactive Code, Gutter Markers, Diff & Live Editor */}
        <section className="surface-panel flex min-h-[620px] flex-col overflow-hidden rounded-xl xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-slate-950/60 px-3 py-2">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "source", label: "Source & Gutter" },
                  { id: "diff", label: "Split Diff" },
                  { id: "editor", label: "Live Editor" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setCodeTab(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    codeTab === tab.id
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {comparison && codeTab !== "editor" && (
                <button
                  onClick={handleCopyFixed}
                  className="inline-flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[11px] text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                >
                  {copied ? <Check className="h-3 w-3 text-teal-300" /> : <Copy className="h-3 w-3" />}
                  {copied ? "Copied hardened" : "Copy hardened"}
                </button>
              )}
              <a
                href={api.getOpenInVsCodeUrl(scan?.scan_id, scan?.filename)}
                className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:border-blue-500/50 hover:bg-slate-800"
              >
                <VsCodeIcon className="h-3.5 w-3.5" />
                VS Code
                <ExternalLink className="h-2.5 w-2.5 text-slate-400" />
              </a>
            </div>
          </div>

          {codeTab === "editor" ? (
            <div className="flex flex-1 flex-col p-3 gap-2.5">
              <div className="flex items-center gap-2">
                <input
                  value={editorFilename}
                  onChange={(e) => setEditorFilename(e.target.value)}
                  placeholder="filename.py"
                  className="flex-1 rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-teal-400/60 focus:outline-none"
                />
                <button
                  disabled={scanning || !editorCode.trim()}
                  onClick={async () => {
                    await onScanSnippet(editorFilename || "snippet.py", editorCode);
                    setCodeTab("source");
                  }}
                  className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {scanning ? "Scanning..." : "Run SAST Scan"}
                </button>
              </div>
              <textarea
                value={editorCode}
                onChange={(e) => setEditorCode(e.target.value)}
                spellCheck={false}
                className="flex-1 resize-none rounded-lg border border-slate-800 bg-[#050811] p-3.5 font-mono text-xs leading-6 text-slate-200 focus:border-teal-400/50 focus:outline-none"
              />
            </div>
          ) : !comparison ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <FileCode2 className="mb-3 h-8 w-8 text-slate-600" />
              <p className="text-sm font-medium text-slate-300">No active source buffer</p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Upload a file, open the Live Editor, or load one of the sample security benchmarks above.
              </p>
            </div>
          ) : codeTab === "source" ? (
            <div className="flex-1 overflow-auto bg-[#050811] p-3 font-mono text-xs leading-6">
              {originalLines.map((line, idx) => {
                const lineNo = idx + 1;
                const lineAlert = alertByLine.get(lineNo);
                const isSelected = selectedAlert?.line === lineNo;
                const sev = lineAlert?.severity.toUpperCase();
                return (
                  <div
                    key={idx}
                    onClick={() => lineAlert && setSelectedAlertId(lineAlert.alert_id)}
                    className={`group flex items-start rounded-sm px-1 ${
                      lineAlert ? "cursor-pointer" : ""
                    } ${
                      isSelected
                        ? "bg-teal-500/15 ring-1 ring-teal-400/40"
                        : lineAlert
                        ? "bg-rose-500/8 hover:bg-rose-500/15"
                        : "hover:bg-white/[0.02]"
                    }`}
                  >
                    <span className="flex w-5 shrink-0 items-center justify-center pt-1.5">
                      {lineAlert ? (
                        <span
                          title={`${lineAlert.rule_id} (${lineAlert.cwe})`}
                          className={`h-2 w-2 rounded-full ${
                            sev === "CRITICAL" || sev === "HIGH" ? "bg-rose-400" : "bg-amber-400"
                          }`}
                        />
                      ) : null}
                    </span>
                    <span className="mr-3 w-9 shrink-0 select-none text-right tabular-nums text-slate-600">
                      {lineNo}
                    </span>
                    <span className="whitespace-pre text-slate-200">{line || " "}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid flex-1 grid-cols-1 divide-y divide-slate-800 md:grid-cols-2 md:divide-x md:divide-y-0 overflow-hidden">
              <div className="flex flex-col overflow-hidden">
                <div className="border-b border-slate-800 bg-rose-500/5 px-3 py-1.5 font-mono text-[11px] font-medium text-rose-300">
                  Original
                </div>
                <pre className="flex-1 overflow-auto bg-[#050811] p-3 font-mono text-xs leading-6">
                  {originalLines.map((line, i) => (
                    <div
                      key={i}
                      className={`px-1 ${
                        selectedAlert?.line === i + 1
                          ? "bg-teal-500/15"
                          : changed.original.has(i)
                          ? "bg-rose-500/15 text-rose-100"
                          : "text-slate-300"
                      }`}
                    >
                      <span className="mr-2.5 inline-block w-8 select-none text-right tabular-nums text-slate-600">
                        {i + 1}
                      </span>
                      <span>{line || " "}</span>
                    </div>
                  ))}
                </pre>
              </div>
              <div className="flex flex-col overflow-hidden">
                <div className="border-b border-slate-800 bg-teal-500/5 px-3 py-1.5 font-mono text-[11px] font-medium text-teal-300">
                  Hardened
                </div>
                <pre className="flex-1 overflow-auto bg-[#050811] p-3 font-mono text-xs leading-6">
                  {fixedLines.map((line, i) => (
                    <div
                      key={i}
                      className={`px-1 ${
                        changed.updated.has(i) ? "bg-teal-500/15 text-teal-100" : "text-slate-300"
                      }`}
                    >
                      <span className="mr-2.5 inline-block w-8 select-none text-right tabular-nums text-slate-600">
                        {i + 1}
                      </span>
                      <span>{line || " "}</span>
                    </div>
                  ))}
                </pre>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT PANE: Dense Triage Queue & Docked Remediation Inspector */}
        <section className="surface-panel flex min-h-[620px] flex-col overflow-hidden rounded-xl xl:col-span-5">
          {/* Header + Filters */}
          <div className="space-y-2.5 border-b border-slate-800/90 bg-slate-950/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Findings
                </h2>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-300">
                  {fixedCount}/{queue.length} fixed
                </span>
              </div>
              {queue.length > 0 && (
                <button
                  onClick={onFixAll}
                  disabled={fixingAll || fixedCount === queue.length}
                  className="inline-flex items-center gap-1 rounded-md border border-teal-400/35 bg-teal-500/12 px-2.5 py-1 text-[11px] font-semibold text-teal-200 transition hover:bg-teal-500/20 disabled:opacity-50"
                >
                  <Wand2 className="h-3 w-3" />
                  {fixingAll ? "Patching..." : "Fix All"}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[140px]">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-slate-500" />
                <input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter rule, CWE, line..."
                  className="w-full rounded-md border border-slate-800 bg-slate-950 py-1 pr-2.5 pl-7 text-xs text-slate-200 placeholder-slate-600 focus:border-teal-400/50 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1">
                {["ALL", "CRITICAL", "HIGH", "MEDIUM"].map((sev) => (
                  <button
                    key={sev}
                    onClick={() => setSeverityFilter(sev)}
                    className={`rounded px-2 py-1 font-mono text-[10px] font-medium transition ${
                      severityFilter === sev
                        ? "bg-slate-800 text-white"
                        : "text-slate-500 hover:text-slate-300"
                    }`}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Triage List */}
          <div className="max-h-60 divide-y divide-slate-800/70 overflow-auto">
            {filteredQueue.map((item) => {
              const patch = patchesByAlert[item.alert_id];
              const isSelected = selectedAlert?.alert_id === item.alert_id;
              const isFixed = patch?.status === "Approved_By_Human";
              const sev = item.severity.toUpperCase();

              return (
                <button
                  key={item.alert_id}
                  onClick={() => {
                    setSelectedAlertId(item.alert_id);
                    setEditingPatchId(null);
                  }}
                  className={`flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition ${
                    isSelected ? "bg-teal-500/12" : "bg-transparent hover:bg-white/[0.04]"
                  }`}
                >
                  <span
                    className={`mt-1 h-3 w-1 shrink-0 rounded-full ${
                      isFixed
                        ? "bg-teal-400"
                        : sev === "CRITICAL" || sev === "HIGH"
                        ? "bg-rose-400"
                        : "bg-amber-400"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-xs font-semibold text-slate-100">
                        {item.rule_id}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                        L{item.line}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-slate-400">
                      <span>{item.cwe}</span>
                      <span>·</span>
                      <span className={sev === "CRITICAL" || sev === "HIGH" ? "text-rose-300" : "text-amber-300"}>
                        {sev}
                      </span>
                      <span>·</span>
                      <span className="tabular-nums">ML {item.priority_score}</span>
                      {isFixed && <span className="ml-auto text-teal-300">Hardened</span>}
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredQueue.length === 0 && (
              <p className="px-4 py-8 text-center text-xs text-slate-500">
                No vulnerabilities match the current filter.
              </p>
            )}
          </div>

          {/* Docked Remediation Inspector */}
          <div className="flex flex-1 flex-col justify-between border-t border-slate-800 bg-[#080d1a] p-3.5 overflow-auto">
            {selectedAlert ? (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-white">
                        {selectedAlert.rule_id}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                        {selectedAlert.cwe}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      {selectedAlert.description || selectedAlert.rationale}
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-slate-500">
                      {selectedAlert.rationale}
                    </p>
                  </div>
                </div>

                {selectedPatch ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span
                        className={
                          selectedPatch.lint_result?.startsWith("PASS")
                            ? "text-teal-300"
                            : "text-rose-300"
                        }
                      >
                        Syntax: {selectedPatch.lint_result || "PENDING"}
                      </span>
                      <span className="text-slate-400">
                        {selectedPatch.generation_method} · {selectedPatch.status?.replace(/_/g, " ")}
                      </span>
                    </div>

                    {editingPatchId === selectedAlert.alert_id ? (
                      <div className="space-y-2">
                        <textarea
                          rows={4}
                          value={customPatchCode}
                          onChange={(e) => setCustomPatchCode(e.target.value)}
                          className="w-full rounded-md border border-teal-400/40 bg-slate-950 p-2.5 font-mono text-xs text-teal-100 focus:outline-none"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={async () => {
                              await onCustomPatch(selectedAlert.alert_id, customPatchCode);
                              setEditingPatchId(null);
                            }}
                            className="aura-btn-primary rounded-md px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Validate & Save
                          </button>
                          <button
                            onClick={() => setEditingPatchId(null)}
                            className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <pre className="max-h-44 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] leading-5">
                        {selectedPatch.diff?.split("\n").map((line, i) => (
                          <div
                            key={i}
                            className={`rounded px-1.5 ${
                              line.startsWith("+")
                                ? "bg-teal-500/15 text-teal-200"
                                : line.startsWith("-")
                                ? "bg-rose-500/15 text-rose-200"
                                : "text-slate-400"
                            }`}
                          >
                            {line}
                          </div>
                        ))}
                      </pre>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        onClick={() => onDecision(selectedAlert.alert_id, "approve")}
                        disabled={
                          selectedPatch.status === "Approved_By_Human" ||
                          savingDecisionId === selectedAlert.alert_id
                        }
                        className="inline-flex items-center gap-1 rounded-md bg-teal-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {savingDecisionId === selectedAlert.alert_id ? "Applying..." : "Apply Fix"}
                      </button>

                      <button
                        onClick={() => onDecision(selectedAlert.alert_id, "reject")}
                        disabled={
                          selectedPatch.status === "Rejected_By_Human" ||
                          savingDecisionId === selectedAlert.alert_id
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>

                      <button
                        onClick={() => {
                          const lines = (selectedPatch.diff || "")
                            .split("\n")
                            .filter((l) => l.startsWith("+ "))
                            .map((l) => l.slice(2))
                            .join("\n");
                          setCustomPatchCode(lines);
                          setEditingPatchId(selectedAlert.alert_id);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>

                      <button
                        disabled={loadingId === selectedAlert.alert_id}
                        onClick={() => onFixWithAI(selectedAlert.alert_id, true)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-50"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Regenerate
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pt-2">
                    <button
                      onClick={() => onFixWithAI(selectedAlert.alert_id)}
                      disabled={loadingId === selectedAlert.alert_id || fixingAll}
                      className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      {loadingId === selectedAlert.alert_id
                        ? "Generating AI Patch..."
                        : "Generate AI Remediation"}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="my-auto text-center text-xs text-slate-500">
                Select a finding to inspect its remediation diff.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
