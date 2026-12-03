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
  AlertTriangle,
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
import {
  formatFindingStatusLabel,
  formatPatchSourceLabel,
  formatRuleTitle,
  getChangedLineIndices,
  getFindingStatus,
  isSyntaxPending,
  isSyntaxVerified,
  parseDiffLines,
  type FindingLifecycleStatus,
} from "@/lib/utils";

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
  loadError?: string | null;
  onRetryLoad?: () => Promise<void>;
  onUploadFile: (file: File) => Promise<void>;
  onScanSnippet: (filename: string, code: string) => Promise<void>;
  onFixWithAI: (alertId: number, force?: boolean) => Promise<void>;
  onFixAll: () => Promise<void>;
  onDecision: (alertId: number, decision: "approve" | "reject") => Promise<void>;
  onCustomPatch: (alertId: number, code: string) => Promise<void>;
  onDeleteScan: () => Promise<void>;
  onExportActive?: () => void;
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
  loadError = null,
  onRetryLoad,
  onUploadFile,
  onScanSnippet,
  onFixWithAI,
  onFixAll,
  onDecision,
  onCustomPatch,
  onDeleteScan,
  onExportActive,
}: WorkbenchIDEProps) {
  const [codeTab, setCodeTab] = useState<"source" | "diff" | "editor">("source");
  const [selectedAlertId, setSelectedAlertId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [severityFilter, setSeverityFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | FindingLifecycleStatus>("ALL");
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
      const patch = patchesByAlert[item.alert_id];
      const st = getFindingStatus(patch);
      const sevOk = severityFilter === "ALL" || item.severity.toUpperCase() === severityFilter;
      const stOk = statusFilter === "ALL" || st === statusFilter;
      const q = searchTerm.trim().toLowerCase();
      const plain = formatRuleTitle(item.rule_id, item.description).toLowerCase();
      const textOk =
        !q ||
        plain.includes(q) ||
        item.rule_id.toLowerCase().includes(q) ||
        (item.cwe || "").toLowerCase().includes(q) ||
        String(item.line).includes(q);
      return sevOk && stOk && textOk;
    });
  }, [queue, patchesByAlert, searchTerm, severityFilter, statusFilter]);

  const selectedAlert = queue.find((q) => q.alert_id === selectedAlertId) || filteredQueue[0] || null;
  const selectedPatch = selectedAlert ? patchesByAlert[selectedAlert.alert_id] : undefined;
  const selectedStatus = getFindingStatus(selectedPatch);

  const parsedSelectedDiff = useMemo(
    () => parseDiffLines(selectedPatch?.diff, selectedAlert?.line || 1),
    [selectedPatch?.diff, selectedAlert?.line]
  );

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

  const appliedCount = queue.filter((q) => getFindingStatus(patchesByAlert[q.alert_id]) === "applied").length;
  const anySyntaxPendingOrFailed = queue.some((q) => {
    const p = patchesByAlert[q.alert_id];
    return p?.status === "Approved_By_Human" && !isSyntaxVerified(p.lint_result);
  });

  const handleCopyFixed = async () => {
    if (!comparison?.fixed_code) return;
    await navigator.clipboard.writeText(comparison.fixed_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)] transition hover:border-[var(--primary)]">
            <Upload className="h-4 w-4 text-blue-600 dark:text-blue-400" />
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
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={() => setCodeTab("editor")}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition ${
              codeTab === "editor"
                ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--muted)]"
            }`}
          >
            <FileCode2 className="h-4 w-4" />
            Live Editor
          </button>

          <div ref={sampleMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setSampleMenuOpen((v) => !v)}
              aria-expanded={sampleMenuOpen}
              aria-haspopup="menu"
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition ${
                sampleMenuOpen
                  ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--muted)]"
              }`}
            >
              <span>Load Sample</span>
              <ChevronDown
                className={`h-4 w-4 transition-transform duration-150 ${sampleMenuOpen ? "rotate-180" : ""}`}
              />
            </button>
            {sampleMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 z-30 mt-1.5 w-72 rounded-lg border border-[var(--border)] bg-[var(--card)] p-1 shadow-xl"
              >
                {samples.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-[var(--muted-foreground)]">No sample files available.</p>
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
                      className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm text-[var(--foreground)] transition hover:bg-[var(--accent)]"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate font-mono text-xs font-semibold text-[var(--foreground)]">{s.filename}</p>
                        <p className="truncate text-xs text-[var(--muted-foreground)]">{s.title}</p>
                      </div>
                      <span className="shrink-0 rounded bg-[var(--muted)] px-1.5 py-0.5 font-mono text-xs text-blue-600 dark:text-blue-400">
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
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="rounded bg-[var(--muted)] px-2.5 py-1 text-[var(--foreground)] tabular-nums">
              #{scan.scan_id} · {scan.line_count} LOC · {scan.scanner_used}
            </span>
            {scan.cache_hit && (
              <span className="rounded bg-blue-500/15 px-2 py-1 font-semibold text-blue-700 dark:text-blue-300">
                CACHE HIT
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                if (onExportActive) {
                  onExportActive();
                } else {
                  void api.downloadFixedFile(scan.scan_id, `fixed_${scan.filename}`);
                }
              }}
              className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[var(--foreground)] hover:bg-[var(--muted)]"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
            <button
              type="button"
              onClick={onDeleteScan}
              aria-label={`Delete active scan ${scan.filename}`}
              className="inline-flex items-center gap-1 rounded border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <span className="text-sm text-[var(--muted-foreground)]">
            Upload a file, paste code in Live Editor, or pick a sample
          </span>
        )}
      </div>

      {/* Error banner with retry */}
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {loadError}
          </span>
          {onRetryLoad && (
            <button
              type="button"
              onClick={() => void onRetryLoad()}
              className="rounded-md bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Split-Pane IDE Workspace */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT PANE: Source, Wrapped Diff, Live Editor */}
        <section className="flex min-h-[540px] flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--background)] xl:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--card)] px-3 py-2">
            <div className="flex items-center gap-1" role="tablist" aria-label="Scanner view tabs">
              {(
                [
                  { id: "source", label: "Source & Gutter" },
                  { id: "diff", label: "Split Diff" },
                  { id: "editor", label: "Live Editor" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={codeTab === tab.id}
                  onClick={() => setCodeTab(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-sm font-medium transition ${
                    codeTab === tab.id
                      ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                      : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {comparison && codeTab !== "editor" && (
                <button
                  type="button"
                  onClick={handleCopyFixed}
                  className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy Source"}
                </button>
              )}
              <a
                href={api.getOpenInVsCodeUrl(scan?.scan_id, scan?.filename)}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-mono text-xs text-[var(--foreground)] transition hover:border-[var(--primary)]"
              >
                <VsCodeIcon className="h-3.5 w-3.5" />
                VS Code
                <ExternalLink className="h-3 w-3 text-[var(--muted-foreground)]" />
              </a>
            </div>
          </div>

          {scanning ? (
            <div className="flex-1 space-y-2.5 p-4" aria-busy="true" aria-label="Scanning file">
              <div className="h-5 w-48 animate-pulse rounded bg-[var(--muted)]" />
              <div className="h-4 w-full animate-pulse rounded bg-[var(--muted)]" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--muted)]" />
              <div className="h-4 w-4/6 animate-pulse rounded bg-[var(--muted)]" />
              <div className="h-4 w-full animate-pulse rounded bg-[var(--muted)]" />
              <p className="pt-2 text-sm text-[var(--muted-foreground)]">Analyzing source code and grouping alerts...</p>
            </div>
          ) : codeTab === "editor" ? (
            <div className="flex flex-1 flex-col gap-2.5 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="live-editor-filename" className="sr-only">
                  Filename
                </label>
                <input
                  id="live-editor-filename"
                  value={editorFilename}
                  onChange={(e) => setEditorFilename(e.target.value)}
                  placeholder="filename.py"
                  className="min-w-[160px] flex-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 font-mono text-sm text-[var(--foreground)] focus:border-[var(--primary)]"
                />
                <button
                  type="button"
                  disabled={scanning || !editorCode.trim()}
                  onClick={async () => {
                    await onScanSnippet(editorFilename || "snippet.py", editorCode);
                    setCodeTab("source");
                  }}
                  className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Play className="h-4 w-4" />
                  Run SAST Scan
                </button>
              </div>
              <label htmlFor="live-editor-source" className="sr-only">
                Source code
              </label>
              <textarea
                id="live-editor-source"
                value={editorCode}
                onChange={(e) => setEditorCode(e.target.value)}
                spellCheck={false}
                rows={16}
                className="flex-1 resize-y rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-3.5 font-mono text-xs leading-6 text-[var(--code-fg)] focus:border-[var(--primary)]"
              />
            </div>
          ) : !comparison || !comparison.original_code ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <FileCode2 className="mb-3 h-9 w-9 text-[var(--muted-foreground)]" />
              <p className="text-base font-semibold text-[var(--foreground)]">No source code loaded yet</p>
              <p className="mt-1 max-w-md text-sm text-[var(--muted-foreground)]">
                Upload a local file, switch to Live Editor, or run one of the sample security snippets below.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {samples.slice(0, 2).map((s) => (
                  <button
                    key={s.filename}
                    type="button"
                    onClick={async () => {
                      await onScanSnippet(s.filename, s.code);
                      setCodeTab("source");
                    }}
                    className="rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)] hover:border-[var(--primary)]"
                  >
                    Scan {s.filename}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCodeTab("editor")}
                  className="aura-btn-primary rounded-md px-3.5 py-1.5 text-sm font-semibold text-white"
                >
                  Open Live Editor
                </button>
              </div>
            </div>
          ) : codeTab === "source" ? (
            <div className="flex-1 overflow-y-auto bg-[var(--code-bg)] p-3 font-mono text-xs leading-6">
              {originalLines.map((line, idx) => {
                const lineNo = idx + 1;
                const lineAlert = alertByLine.get(lineNo);
                const isSelected = selectedAlert?.line === lineNo;
                const sev = lineAlert?.severity.toUpperCase();
                return (
                  <div
                    key={idx}
                    role={lineAlert ? "button" : undefined}
                    tabIndex={lineAlert ? 0 : undefined}
                    onClick={() => lineAlert && setSelectedAlertId(lineAlert.alert_id)}
                    onKeyDown={(e) => {
                      if (lineAlert && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        setSelectedAlertId(lineAlert.alert_id);
                      }
                    }}
                    className={`group flex items-start rounded-sm px-1 ${lineAlert ? "cursor-pointer" : ""} ${
                      isSelected
                        ? "bg-blue-500/20 ring-1 ring-blue-400/50"
                        : lineAlert
                        ? "bg-rose-500/12 hover:bg-rose-500/20"
                        : "hover:bg-white/[0.04]"
                    }`}
                  >
                    <span className="flex w-5 shrink-0 items-center justify-center pt-1.5">
                      {lineAlert ? (
                        <span
                          title={`${formatRuleTitle(lineAlert.rule_id)} (${lineAlert.cwe})`}
                          className={`h-2 w-2 rounded-full ${
                            sev === "CRITICAL" || sev === "HIGH" ? "bg-rose-400" : "bg-amber-400"
                          }`}
                        />
                      ) : null}
                    </span>
                    <span className="mr-3 w-8 shrink-0 select-none text-right tabular-nums text-slate-400">
                      {lineNo}
                    </span>
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[var(--code-fg)]">
                      {line || " "}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid flex-1 grid-cols-1 divide-y divide-slate-800 md:grid-cols-2 md:divide-x md:divide-y-0">
              <div className="flex flex-col">
                <div className="border-b border-slate-800 bg-rose-950/60 px-3 py-1.5 font-mono text-xs font-medium text-rose-200">
                  Original Source
                </div>
                <div className="flex-1 overflow-y-auto bg-[var(--code-bg)] p-3 font-mono text-xs leading-6">
                  {originalLines.map((line, i) => (
                    <div
                      key={i}
                      className={`flex items-start px-1 ${
                        selectedAlert?.line === i + 1
                          ? "bg-blue-500/20 text-white"
                          : changed.original.has(i)
                          ? "bg-rose-500/20 text-rose-100"
                          : "text-slate-200"
                      }`}
                    >
                      <span className="mr-2.5 w-8 shrink-0 select-none text-right tabular-nums text-slate-400">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{line || " "}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex flex-col">
                <div className="border-b border-slate-800 bg-slate-900 px-3 py-1.5 font-mono text-xs font-medium text-slate-200">
                  {appliedCount > 0 && !anySyntaxPendingOrFailed
                    ? "Patched & Syntax Checked"
                    : anySyntaxPendingOrFailed
                    ? "Draft Source (Syntax Check Pending)"
                    : "Current Source"}
                </div>
                <div className="flex-1 overflow-y-auto bg-[var(--code-bg)] p-3 font-mono text-xs leading-6">
                  {fixedLines.map((line, i) => (
                    <div
                      key={i}
                      className={`flex items-start px-1 ${
                        changed.updated.has(i) ? "bg-emerald-500/20 text-emerald-100" : "text-slate-200"
                      }`}
                    >
                      <span className="mr-2.5 w-8 shrink-0 select-none text-right tabular-nums text-slate-400">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{line || " "}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT PANE: Triage Queue & Wider Diff Inspector */}
        <section className="flex min-h-[540px] flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--background)] xl:col-span-6">
          <div className="space-y-2.5 border-b border-[var(--border)] bg-[var(--card)] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--foreground)]">
                  Findings
                </h2>
                <span className="rounded bg-[var(--muted)] px-2 py-0.5 font-mono text-xs tabular-nums text-[var(--foreground)]">
                  {appliedCount}/{queue.length} applied
                </span>
              </div>
              {queue.length > 0 && (
                <button
                  type="button"
                  onClick={onFixAll}
                  disabled={fixingAll || appliedCount === queue.length}
                  className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  {fixingAll ? "Patching..." : "Fix All (Rule-Based)"}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[160px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
                <label htmlFor="workbench-filter" className="sr-only">
                  Filter findings
                </label>
                <input
                  id="workbench-filter"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter name, rule ID, CWE, line..."
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] py-1.5 pr-2.5 pl-8 text-sm text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:border-[var(--primary)]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(["ALL", "CRITICAL", "HIGH", "MEDIUM"] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setSeverityFilter(sev)}
                    className={`rounded px-2 py-1 font-mono text-xs font-medium transition ${
                      severityFilter === sev
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    {sev}
                  </button>
                ))}
              </div>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "ALL" | FindingLifecycleStatus)}
                className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)]"
              >
                <option value="ALL">All statuses</option>
                <option value="open">Open</option>
                <option value="suggested">Suggested</option>
                <option value="approved">Approved</option>
                <option value="applied">Applied</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          {/* Triage List */}
          <div className="max-h-60 divide-y divide-[var(--border)] overflow-y-auto bg-[var(--card)]">
            {filteredQueue.map((item) => {
              const patch = patchesByAlert[item.alert_id];
              const status = getFindingStatus(patch);
              const isSelected = selectedAlert?.alert_id === item.alert_id;
              const sev = item.severity.toUpperCase();

              return (
                <button
                  key={item.alert_id}
                  type="button"
                  onClick={() => {
                    setSelectedAlertId(item.alert_id);
                    setEditingPatchId(null);
                  }}
                  className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition ${
                    isSelected ? "bg-[var(--accent)]" : "hover:bg-[var(--muted)]/60"
                  }`}
                >
                  <span
                    className={`mt-1.5 h-3 w-1 shrink-0 rounded-full ${
                      status === "applied"
                        ? "bg-emerald-500"
                        : status === "rejected"
                        ? "bg-slate-400"
                        : sev === "CRITICAL" || sev === "HIGH"
                        ? "bg-rose-500"
                        : "bg-amber-500"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--foreground)]">
                        {formatRuleTitle(item.rule_id, item.description)}
                      </span>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-[var(--muted-foreground)]">
                        L{item.line}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-[var(--muted-foreground)]">
                      <span>{item.rule_id}</span>
                      <span>·</span>
                      <span>{item.cwe}</span>
                      <span>·</span>
                      <span
                        className={
                          sev === "CRITICAL" || sev === "HIGH"
                            ? "font-semibold text-rose-600 dark:text-rose-300"
                            : "font-semibold text-amber-700 dark:text-amber-300"
                        }
                      >
                        {sev}
                      </span>
                      <span className="ml-auto rounded bg-[var(--muted)] px-1.5 py-0.5 text-xs font-semibold text-[var(--foreground)]">
                        {formatFindingStatusLabel(status)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredQueue.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-[var(--muted-foreground)]">
                No vulnerabilities match the current filter.
              </p>
            )}
          </div>

          {/* Wider Wrapped Patch Inspector */}
          <div className="flex flex-1 flex-col justify-between overflow-y-auto border-t border-[var(--border)] bg-[var(--background)] p-4">
            {selectedAlert ? (
              <div className="space-y-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-[var(--foreground)]">
                      {formatRuleTitle(selectedAlert.rule_id, selectedAlert.description)}
                    </h3>
                    <span className="rounded bg-[var(--muted)] px-2 py-0.5 font-mono text-xs text-[var(--foreground)]">
                      {formatFindingStatusLabel(selectedStatus)}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-[var(--muted-foreground)]">
                    {selectedAlert.rule_id} · {selectedAlert.cwe} · Line {selectedAlert.line}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--foreground)]">
                    {selectedAlert.description || selectedAlert.rationale}
                  </p>
                </div>

                {selectedPatch && (selectedPatch.diff || selectedStatus !== "open") ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs">
                      <span
                        className={
                          isSyntaxVerified(selectedPatch.lint_result)
                            ? "font-semibold text-emerald-700 dark:text-emerald-300"
                            : isSyntaxPending(selectedPatch.lint_result)
                            ? "font-semibold text-amber-700 dark:text-amber-300"
                            : "font-semibold text-rose-700 dark:text-rose-300"
                        }
                      >
                        Syntax:{" "}
                        {isSyntaxVerified(selectedPatch.lint_result)
                          ? "PASS"
                          : isSyntaxPending(selectedPatch.lint_result)
                          ? "PENDING"
                          : `FAILED (${selectedPatch.lint_result})`}
                      </span>
                      <span className="font-mono text-[var(--muted-foreground)]">
                        {formatPatchSourceLabel(selectedPatch.generation_method)}
                      </span>
                    </div>

                    {editingPatchId === selectedAlert.alert_id ? (
                      <div className="space-y-2">
                        <textarea
                          rows={5}
                          value={customPatchCode}
                          onChange={(e) => setCustomPatchCode(e.target.value)}
                          className="w-full rounded-md border border-[var(--primary)] bg-[var(--code-bg)] p-2.5 font-mono text-xs text-[var(--code-fg)]"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await onCustomPatch(selectedAlert.alert_id, customPatchCode);
                              setEditingPatchId(null);
                            }}
                            className="aura-btn-primary rounded-md px-3 py-1.5 text-sm font-semibold text-white"
                          >
                            Validate &amp; Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPatchId(null)}
                            className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--foreground)]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-2 font-mono text-xs leading-5">
                        {parsedSelectedDiff.map((line, i) => (
                          <div
                            key={i}
                            className={`flex items-start rounded px-1.5 py-0.5 ${
                              line.type === "added"
                                ? "bg-emerald-500/20 text-emerald-200"
                                : line.type === "removed"
                                ? "bg-rose-500/20 text-rose-200"
                                : "text-slate-300"
                            }`}
                          >
                            <span className="mr-2 w-8 shrink-0 select-none text-right tabular-nums text-slate-400">
                              {line.oldLine ?? ""}
                            </span>
                            <span className="mr-2 w-8 shrink-0 select-none text-right tabular-nums text-slate-400">
                              {line.newLine ?? ""}
                            </span>
                            <span className="mr-1.5 shrink-0 select-none">
                              {line.type === "added" ? "+" : line.type === "removed" ? "-" : " "}
                            </span>
                            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{line.text}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Status-gated valid actions only */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {(selectedStatus === "suggested" || selectedStatus === "approved") && (
                        <button
                          type="button"
                          onClick={() => onDecision(selectedAlert.alert_id, "approve")}
                          disabled={savingDecisionId === selectedAlert.alert_id}
                          className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          <Check className="h-4 w-4" />
                          {savingDecisionId === selectedAlert.alert_id
                            ? "Applying..."
                            : selectedStatus === "approved"
                            ? "Apply & Verify"
                            : "Approve & Apply"}
                        </button>
                      )}

                      {(selectedStatus === "suggested" || selectedStatus === "approved") && (
                        <button
                          type="button"
                          onClick={() => onDecision(selectedAlert.alert_id, "reject")}
                          disabled={savingDecisionId === selectedAlert.alert_id}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-500/20 disabled:opacity-50 dark:text-rose-300"
                        >
                          <X className="h-4 w-4" />
                          Reject
                        </button>
                      )}

                      {selectedStatus === "applied" && (
                        <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                          <Check className="h-4 w-4" />
                          Applied &amp; Syntax Verified
                        </span>
                      )}

                      {selectedStatus === "rejected" && (
                        <button
                          type="button"
                          disabled={loadingId === selectedAlert.alert_id}
                          onClick={() => onFixWithAI(selectedAlert.alert_id, true)}
                          className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          <RefreshCw className="h-4 w-4" />
                          Re-generate Fix
                        </button>
                      )}

                      {selectedStatus !== "applied" && selectedStatus !== "rejected" && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const lines = (selectedPatch.diff || "")
                                .split("\n")
                                .filter((l) => l.startsWith("+ "))
                                .map((l) => l.slice(2))
                                .join("\n");
                              setCustomPatchCode(lines);
                              setEditingPatchId(selectedAlert.alert_id);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm text-[var(--foreground)] hover:bg-[var(--muted)]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>

                          <button
                            type="button"
                            disabled={loadingId === selectedAlert.alert_id}
                            onClick={() => onFixWithAI(selectedAlert.alert_id, true)}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm text-[var(--foreground)] hover:bg-[var(--muted)] disabled:opacity-50"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Regenerate
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => onFixWithAI(selectedAlert.alert_id)}
                      disabled={loadingId === selectedAlert.alert_id || fixingAll}
                      className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      <Wand2 className="h-4 w-4" />
                      {loadingId === selectedAlert.alert_id ? "Generating Fix..." : "Generate Fix"}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="my-auto text-center text-sm text-[var(--muted-foreground)]">
                Select a finding above to review or generate a remediation diff.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
