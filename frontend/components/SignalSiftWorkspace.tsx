"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Search,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Wand2,
  Upload,
  Sparkles,
  FileCode2,
  ShieldAlert,
  Lock,
  GitCompareArrows,
  ExternalLink,
  X,
  Download,
  RefreshCw,
  AlertTriangle,
  Info,
} from "lucide-react";
import { api } from "@/lib/api";
import { VsCodeIcon } from "@/components/BrandIcons";
import type { WorkspaceFinding, WorkspaceOverviewResponse } from "@/lib/types";
import {
  deriveFindingSummary,
  formatFindingStatusLabel,
  formatIndiaDateTime,
  formatPatchSourceLabel,
  formatRuleTitle,
  isSyntaxPending,
  isSyntaxVerified,
  parseDiffLines,
  parseUtcDate,
  getFindingStatus,
  type FindingLifecycleStatus,
} from "@/lib/utils";

type SignalSiftWorkspaceProps = {
  mode: "overview" | "queue" | "review";
  overview: WorkspaceOverviewResponse | null;
  isAuthenticated: boolean;
  demoMode?: boolean;
  loadingWorkspace?: boolean;
  workspaceError?: string | null;
  loadingAlertId: number | null;
  savingDecisionId: number | null;
  seedingSamples: boolean;
  launchingSample: boolean;
  onSelectView: (view: "overview" | "queue" | "review" | "workbench") => void;
  onSelectScan?: (scanId: number) => void;
  onRetryWorkspace?: () => Promise<void>;
  onGenerateAndValidate: (alertId: number) => Promise<void>;
  onDecision: (alertId: number, patchId: number, decision: "approve" | "reject") => Promise<void>;
  onSeedSamples: () => Promise<void>;
  onLaunchSample: () => Promise<void>;
  onExportActive?: () => void;
};

const SAMPLE_PREVIEW_FINDINGS: WorkspaceFinding[] = [
  {
    alert_id: 1042,
    scan_id: 1,
    finding_code: "DEMO-SEC-1042",
    scanner: "AuraSAST",
    rule_id: "SQL_INJECTION_FORMAT",
    cwe: "CWE-89",
    repository: "payments-api",
    file_path: "payments-api/auth_service.py",
    language: "Python",
    line: 14,
    severity: "CRITICAL",
    confidence: "HIGH",
    description: "Unsanitized user input interpolated into a SQL query string.",
    priority_score: 9.1,
    rationale: "18 duplicates grouped across payments-api.",
    cluster_status: "Primary_Vector",
    duplicates_count: 18,
    created_at: null,
    patch: {
      patch_id: 1,
      diff: '- query = f"SELECT * FROM users WHERE username = \'{username}\'"\n+ query = ("SELECT * FROM users WHERE username = ?", (username,))',
      status: "Validated_Ready_For_Review",
      generation_method: "Sample_Preview",
      explanation: "Replace string formatting with parameterized query placeholders.",
      lint_result: "PASS",
    },
  },
  {
    alert_id: 1039,
    scan_id: 2,
    finding_code: "DEMO-SEC-1039",
    scanner: "AuraSAST",
    rule_id: "PATH_TRAVERSAL_FS",
    cwe: "CWE-22",
    repository: "billing-worker",
    file_path: "billing-worker/receipts.js",
    language: "JavaScript",
    line: 28,
    severity: "HIGH",
    confidence: "HIGH",
    description: "Request query parameter passed directly into file read path.",
    priority_score: 8.3,
    rationale: "9 duplicates grouped across billing-worker.",
    cluster_status: "Primary_Vector",
    duplicates_count: 9,
    created_at: null,
    patch: {
      patch_id: 2,
      diff: "- return fs.readFileSync(`/var/receipts/${req.query.file}`, 'utf8');\n+ return fs.readFileSync(path.resolve('/var/receipts', path.basename(String(req.query.file || ''))), 'utf8');",
      status: "Validated_Ready_For_Review",
      generation_method: "Sample_Preview",
      explanation: "Normalize filename with path.basename() before resolving.",
      lint_result: "PASS",
    },
  },
  {
    alert_id: 1028,
    scan_id: 3,
    finding_code: "DEMO-SEC-1028",
    scanner: "AuraSAST",
    rule_id: "WEAK_HASH_CRYPTO",
    cwe: "CWE-327",
    repository: "web-console",
    file_path: "web-console/tokens.js",
    language: "JavaScript",
    line: 19,
    severity: "MEDIUM",
    confidence: "MEDIUM",
    description: "Legacy MD5 digest algorithm detected in token helper.",
    priority_score: 6.4,
    rationale: "4 duplicates grouped across web-console.",
    cluster_status: "Primary_Vector",
    duplicates_count: 4,
    created_at: null,
    patch: {
      patch_id: 3,
      diff: "- return crypto.createHash('md5').update(v).digest('hex');\n+ return crypto.createHash('sha256').update(v).digest('hex');",
      status: "Validated_Ready_For_Review",
      generation_method: "Sample_Preview",
      explanation: "Upgrade weak MD5 hash to SHA-256.",
      lint_result: "PASS",
    },
  },
  {
    alert_id: 1014,
    scan_id: 4,
    finding_code: "DEMO-SEC-1014",
    scanner: "AuraSAST",
    rule_id: "ASSERT_SECURITY_CHECK",
    cwe: "CWE-617",
    repository: "events-worker",
    file_path: "events-worker/verify.py",
    language: "Python",
    line: 31,
    severity: "LOW",
    confidence: "MEDIUM",
    description: "Security check uses assert which is stripped with python -O.",
    priority_score: 3.8,
    rationale: "2 duplicates grouped across events-worker.",
    cluster_status: "Primary_Vector",
    duplicates_count: 2,
    created_at: null,
    patch: {
      patch_id: 4,
      diff: '- assert actor.is_admin, "Forbidden"\n+ if not actor.is_admin: raise PermissionError("Forbidden")',
      status: "Validated_Ready_For_Review",
      generation_method: "Sample_Preview",
      explanation: "Raise an explicit PermissionError instead of relying on assert.",
      lint_result: "PASS",
    },
  },
];

function severityBadge(severity: string) {
  const s = severity.toUpperCase();
  if (s === "CRITICAL") {
    return "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200";
  }
  if (s === "HIGH") {
    return "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200";
  }
  if (s === "MEDIUM") {
    return "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200";
  }
  return "border-[var(--border)] bg-[var(--muted)] text-[var(--muted-foreground)]";
}

function formatSeenTime(iso?: string | null) {
  const date = parseUtcDate(iso);
  if (!date) return "Sample data";
  const diffSec = Math.max(1, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function SignalSiftWorkspace({
  mode,
  overview,
  isAuthenticated,
  demoMode = false,
  loadingWorkspace = false,
  workspaceError = null,
  loadingAlertId,
  savingDecisionId,
  seedingSamples,
  launchingSample,
  onSelectView,
  onSelectScan,
  onRetryWorkspace,
  onGenerateAndValidate,
  onDecision,
  onSeedSamples,
  onLaunchSample,
  onExportActive,
}: SignalSiftWorkspaceProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [severityFilter, setSeverityFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | FindingLifecycleStatus>("ALL");
  const [selectedAlertId, setSelectedAlertId] = useState<number | null>(null);
  const [demoReviewedIds, setDemoReviewedIds] = useState<Record<number, boolean>>({});

  const usingPreview = !isAuthenticated && !demoMode;
  const rawFindings = useMemo(
    () => (usingPreview ? SAMPLE_PREVIEW_FINDINGS : overview?.findings || []),
    [usingPreview, overview?.findings]
  );

  const repositories = useMemo(() => overview?.repositories || [], [overview?.repositories]);

  const duplicateRepoNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of repositories) counts.set(r.filename, (counts.get(r.filename) || 0) + 1);
    return new Set(
      Array.from(counts.entries())
        .filter(([, count]) => count > 1)
        .map(([name]) => name)
    );
  }, [repositories]);

  const repoDisplayByScanId = useMemo(() => {
    const map = new Map<number, string>();
    for (const r of repositories) {
      map.set(
        r.scan_id,
        duplicateRepoNames.has(r.filename) ? `${r.filename} · #${r.scan_id}` : r.filename
      );
    }
    return map;
  }, [repositories, duplicateRepoNames]);

  // Single-source summary derivation from rawFindings
  const summary = useMemo(() => {
    const effectiveFindings = usingPreview
      ? rawFindings.map((f) =>
          demoReviewedIds[f.alert_id] && f.patch
            ? { ...f, patch: { ...f.patch, status: "Approved_By_Human" } }
            : f
        )
      : rawFindings;
    const repoCount = usingPreview ? 4 : repositories.length;
    return deriveFindingSummary(effectiveFindings, repoCount);
  }, [usingPreview, rawFindings, demoReviewedIds, repositories.length]);

  const topThreeRisks = useMemo(() => {
    return [...rawFindings]
      .sort((a, b) => (b.priority_score || 0) - (a.priority_score || 0))
      .slice(0, 3);
  }, [rawFindings]);

  const scopedFindings = useMemo(() => {
    if (mode === "review") {
      return rawFindings.filter((f) => f.patch || f.severity.toUpperCase() !== "LOW");
    }
    return rawFindings;
  }, [mode, rawFindings]);

  const filteredFindings = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return scopedFindings.filter((item) => {
      const status = getFindingStatus(item.patch);
      const sevOk = severityFilter === "ALL" || item.severity.toUpperCase() === severityFilter;
      const stOk = statusFilter === "ALL" || status === statusFilter;
      const plain = formatRuleTitle(item.rule_id, item.description).toLowerCase();
      const sourceLabel = (repoDisplayByScanId.get(item.scan_id) || item.repository).toLowerCase();
      const textOk =
        !q ||
        plain.includes(q) ||
        item.finding_code.toLowerCase().includes(q) ||
        item.rule_id.toLowerCase().includes(q) ||
        sourceLabel.includes(q) ||
        (item.cwe || "").toLowerCase().includes(q) ||
        (item.description || "").toLowerCase().includes(q);
      return sevOk && stOk && textOk;
    });
  }, [scopedFindings, searchTerm, severityFilter, statusFilter, repoDisplayByScanId]);

  const selectedFinding =
    filteredFindings.find((f) => f.alert_id === selectedAlertId) || filteredFindings[0] || null;
  const selectedStatus = getFindingStatus(selectedFinding?.patch);
  const parsedSelectedDiff = useMemo(
    () => parseDiffLines(selectedFinding?.patch?.diff, selectedFinding?.line || 1),
    [selectedFinding?.patch?.diff, selectedFinding?.line]
  );

  const [compareOpen, setCompareOpen] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareData, setCompareData] = useState<{
    filename: string;
    oldCode: string;
    newCode: string;
    targetLine: number;
  } | null>(null);

  const handleOpenCompare = async (finding: WorkspaceFinding) => {
    setCompareOpen(true);
    setCompareLoading(true);
    const applyPatchPreview = (original: string, targetLine: number, diff?: string | null) => {
      if (!diff) return original;
      const plusLines = diff
        .split("\n")
        .filter((l) => l.startsWith("+ "))
        .map((l) => l.slice(2));
      if (!plusLines.length) return original;
      const lines = original.split("\n");
      const idx = Math.max(0, Math.min(lines.length - 1, (targetLine || 1) - 1));
      lines.splice(idx, 1, ...plusLines);
      return lines.join("\n");
    };

    try {
      if (isAuthenticated && !usingPreview && !demoMode) {
        const res = await api.getComparison(finding.scan_id);
        const orig = res.original_code || "";
        let updated = res.fixed_code || orig;
        if (finding.patch && finding.patch.status !== "Approved_By_Human") {
          updated = applyPatchPreview(orig, finding.line, finding.patch.diff);
        }
        setCompareData({
          filename: res.filename || finding.file_path,
          oldCode: orig,
          newCode: updated,
          targetLine: finding.line,
        });
      } else {
        const oldSnippet = finding.code_snippet || "// Vulnerable line";
        const newSnippet = finding.patch?.diff
          ? finding.patch.diff
              .split("\n")
              .filter((l) => l.startsWith("+ "))
              .map((l) => l.slice(2))
              .join("\n")
          : oldSnippet;
        setCompareData({
          filename: finding.file_path,
          oldCode: oldSnippet,
          newCode: newSnippet,
          targetLine: finding.line,
        });
      }
    } catch {
      setCompareData({
        filename: finding.file_path,
        oldCode: finding.code_snippet || "",
        newCode: finding.patch?.diff || finding.code_snippet || "",
        targetLine: finding.line,
      });
    } finally {
      setCompareLoading(false);
    }
  };

  const heroTitle =
    mode === "overview"
      ? "Security overview"
      : mode === "queue"
      ? "Searchable alerts"
      : "Patch review";

  const heroSubtitle =
    mode === "overview"
      ? "Severity breakdown, top risks, and recent scans derived directly from your findings."
      : mode === "queue"
      ? "Filterable vulnerability queue with plain risk names and grouped alert counts."
      : "Inspect wrapped code diffs, verify syntax status, and approve or reject patches.";

  return (
    <div className="space-y-6">
      {usingPreview && (
        <div className="surface-panel flex flex-wrap items-center justify-between gap-3 rounded-lg border-blue-500/30 bg-[var(--accent)] px-4 py-3">
          <div className="flex items-center gap-2 text-sm text-[var(--accent-foreground)]">
            <Lock className="h-4 w-4 shrink-0" />
            <span>Preview sample data only. Try the interactive Demo or sign in to scan your own code.</span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium"
            >
              Sign in
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={onLaunchSample}
              disabled={launchingSample}
              className="rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--hover-bg)] disabled:opacity-50"
            >
              {launchingSample ? "Opening..." : "Try Demo"}
            </button>
          </div>
        </div>
      )}

      {workspaceError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {workspaceError}
          </span>
          {onRetryWorkspace && (
            <button
              type="button"
              onClick={() => void onRetryWorkspace()}
              className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          )}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--foreground)]">{heroTitle}</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">{heroSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAuthenticated && !demoMode && rawFindings.length === 0 && (
            <button
              type="button"
              onClick={onSeedSamples}
              disabled={seedingSamples}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-sm font-medium text-[var(--foreground)] shadow-xs transition hover:bg-[var(--hover-bg)] disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 text-[var(--primary)]" />
              {seedingSamples ? "Scanning..." : "Load Samples"}
            </button>
          )}
          {isAuthenticated && (
            <button
              type="button"
              onClick={() => onSelectView("workbench")}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-sm font-medium text-[var(--foreground)] shadow-xs transition hover:bg-[var(--hover-bg)]"
            >
              <Upload className="h-4 w-4 text-[var(--primary)]" />
              Open Scanner
            </button>
          )}
          {onExportActive && repositories.length > 0 && (
            <button
              type="button"
              onClick={onExportActive}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-sm font-medium text-[var(--foreground)] shadow-xs transition hover:bg-[var(--hover-bg)]"
            >
              <Download className="h-4 w-4 text-[var(--primary)]" />
              Export
            </button>
          )}
          {mode !== "review" && (
            <button
              type="button"
              onClick={() => onSelectView("review")}
              className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium"
            >
              Review patches
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* 4 Single-Source Derived Metric Cards */}
      <section aria-label="Security summary" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="surface-panel rounded-lg p-4">
          <p className="text-sm font-medium text-[var(--muted-foreground)]">Grouped findings</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
            {loadingWorkspace && !overview ? "—" : summary.groupedFindings}
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Across {summary.repositoriesCount} {summary.repositoriesCount === 1 ? "source" : "sources"}
          </p>
        </div>

        <div className="surface-panel rounded-lg p-4">
          <p className="text-sm font-medium text-[var(--muted-foreground)]">Total alerts</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
            {loadingWorkspace && !overview ? "—" : summary.totalAlerts}
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {summary.duplicatesGrouped} duplicate matches grouped
          </p>
        </div>

        <div className="surface-panel rounded-lg p-4">
          <p className="text-sm font-medium text-[var(--muted-foreground)]">Needs action</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
            {loadingWorkspace && !overview ? "—" : summary.waitingForReview}
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {summary.openCount} open · {summary.suggestedCount} suggested
          </p>
        </div>

        <div className="surface-panel rounded-lg p-4">
          <p className="text-sm font-medium text-[var(--muted-foreground)]">Applied fixes</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
            {loadingWorkspace && !overview ? "—" : summary.appliedCount}
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {summary.approvedCount > 0 ? `${summary.approvedCount} pending syntax · ` : ""}
            {summary.rejectedCount} rejected
          </p>
        </div>
      </section>

      {/* Plain Explanation Banner for Grouped Findings vs Total Alerts */}
      <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2.5 text-sm text-[var(--muted-foreground)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
        <p>
          <strong className="font-semibold text-[var(--foreground)]">Grouped findings vs. Total alerts:</strong> Total
          alerts ({summary.totalAlerts}) counts every raw scanner hit; grouped findings ({summary.groupedFindings}) merges{" "}
          {summary.duplicatesGrouped} repeated matches of the same rule into single fixable items.
        </p>
      </div>

      {/* OVERVIEW VIEW: Severity Counts, Top 3 Risks, Recent Scans */}
      {mode === "overview" && (
        <div className="space-y-6">
          {/* Severity Breakdown */}
          <section aria-label="Severity breakdown" className="surface-panel rounded-lg p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--foreground)]">Severity breakdown</h2>
              <button
                type="button"
                onClick={() => onSelectView("queue")}
                className="text-sm font-medium text-[var(--primary)] hover:underline"
              >
                Open full Alerts table →
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  { key: "CRITICAL", label: "Critical", count: summary.severity.critical },
                  { key: "HIGH", label: "High", count: summary.severity.high },
                  { key: "MEDIUM", label: "Medium", count: summary.severity.medium },
                  { key: "LOW", label: "Low", count: summary.severity.low },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setSeverityFilter(item.key);
                    onSelectView("queue");
                  }}
                  className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-4 py-3 text-left transition hover:border-[var(--primary)]"
                >
                  <p className="text-2xl font-semibold tabular-nums text-[var(--foreground)]">{item.count}</p>
                  <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">{item.label}</p>
                </button>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Top 3 Highest-Risk Findings */}
            <section aria-label="Top 3 highest risks" className="surface-panel rounded-lg p-4 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--foreground)]">Top 3 risks</h2>
                  <p className="text-sm text-[var(--muted-foreground)]">Highest priority score findings ready for action</p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectView("review")}
                  className="text-sm font-medium text-[var(--primary)] hover:underline"
                >
                  Review all →
                </button>
              </div>

              {loadingWorkspace && !overview ? (
                <div className="mt-4 space-y-2.5" aria-busy="true">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-16 animate-pulse rounded-lg bg-[var(--muted)]" />
                  ))}
                </div>
              ) : topThreeRisks.length === 0 ? (
                <div className="py-10 text-center text-sm text-[var(--muted-foreground)]">
                  No open risks yet. Scan a file or load sample repositories to test detection.
                </div>
              ) : (
                <div className="mt-3 divide-y divide-[var(--border)]">
                  {topThreeRisks.map((item) => {
                    const st = getFindingStatus(item.patch);
                    const sourceLabel = repoDisplayByScanId.get(item.scan_id) || item.repository;
                    return (
                      <div key={item.alert_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${severityBadge(item.severity)}`}>
                              {item.severity}
                            </span>
                            <span className="text-sm font-semibold text-[var(--foreground)]">
                              {formatRuleTitle(item.rule_id, item.description)}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-xs text-[var(--muted-foreground)]">
                            {item.rule_id} · {item.cwe} · {sourceLabel} L{item.line} · Status:{" "}
                            <strong className="text-[var(--foreground)]">{formatFindingStatusLabel(st)}</strong>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAlertId(item.alert_id);
                            onSelectView("review");
                          }}
                          className="rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)] hover:border-[var(--primary)]"
                        >
                          Inspect patch
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Recent Scans */}
            <section aria-label="Recent scans" className="surface-panel rounded-lg p-4 lg:col-span-5">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--foreground)]">Recent scans</h2>
                  <p className="text-sm text-[var(--muted-foreground)]">Same filenames are disambiguated by scan ID</p>
                </div>
              </div>

              {loadingWorkspace && !overview ? (
                <div className="mt-4 space-y-2.5" aria-busy="true">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-14 animate-pulse rounded-lg bg-[var(--muted)]" />
                  ))}
                </div>
              ) : repositories.length === 0 ? (
                <div className="py-10 text-center text-sm text-[var(--muted-foreground)]">
                  No recent scans found.
                </div>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {repositories.slice(0, 5).map((repo) => {
                    const label = repoDisplayByScanId.get(repo.scan_id) || repo.filename;
                    return (
                      <div
                        key={repo.scan_id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono text-sm font-semibold text-[var(--foreground)]">{label}</p>
                          <p className="text-xs text-[var(--muted-foreground)]">
                            {repo.language} · {repo.fixed_count}/{repo.alerts_count} fixed · Score {repo.security_score}/100
                            {repo.updated_at ? ` · ${formatIndiaDateTime(repo.updated_at)}` : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (onSelectScan) {
                              onSelectScan(repo.scan_id);
                            } else {
                              onSelectView("workbench");
                            }
                          }}
                          className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs font-semibold text-[var(--foreground)] hover:border-[var(--primary)]"
                        >
                          Open
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ALERTS VIEW & PATCHES VIEW */}
      {mode !== "overview" && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Left Column: Alerts Table (Full width when queue mode if preferred, or 6 cols alongside inspector, 5 cols in review mode) */}
          <section
            aria-label={heroTitle}
            className={`surface-panel flex flex-col rounded-lg ${
              mode === "queue" ? "xl:col-span-7" : "xl:col-span-5"
            }`}
          >
            <div className="border-b border-[var(--border)] px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[var(--foreground)]">
                  {mode === "queue" ? "All alerts" : "Findings queue"}{" "}
                  <span className="ml-1 font-mono text-xs font-normal text-[var(--muted-foreground)]">
                    ({filteredFindings.length})
                  </span>
                </h2>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
                  <input
                    id="queue-search"
                    name="queueSearch"
                    type="text"
                    aria-label="Search alerts, plain risk name, rule ID, or source"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search risk name, rule ID, CWE, or file..."
                    className="w-full rounded-md border border-[var(--input)] bg-[var(--card)] py-1.5 pr-3 pl-8 text-sm text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:border-[var(--primary)]"
                  />
                </div>

                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "ALL" | FindingLifecycleStatus)}
                  className="rounded-md border border-[var(--input)] bg-[var(--card)] px-2.5 py-1.5 text-sm text-[var(--foreground)]"
                >
                  <option value="ALL">All statuses</option>
                  <option value="open">Open</option>
                  <option value="suggested">Suggested</option>
                  <option value="approved">Approved</option>
                  <option value="applied">Applied</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>

              <div role="group" aria-label="Filter by severity" className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {["ALL", "CRITICAL", "HIGH", "MEDIUM", "LOW"].map((sev) => {
                  const active = severityFilter === sev;
                  return (
                    <button
                      key={sev}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSeverityFilter(sev)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                          : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
                      }`}
                    >
                      {sev === "ALL" ? "All" : sev.charAt(0) + sev.slice(1).toLowerCase()}
                    </button>
                  );
                })}
              </div>
            </div>

            {loadingWorkspace && !overview ? (
              <div className="space-y-2.5 p-4" aria-busy="true">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-14 animate-pulse rounded-lg bg-[var(--muted)]" />
                ))}
              </div>
            ) : filteredFindings.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <ShieldAlert className="mx-auto h-7 w-7 text-[var(--muted-foreground)]" />
                <p className="mt-2 text-base font-medium text-[var(--foreground)]">No matching findings</p>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  {rawFindings.length === 0 && isAuthenticated
                    ? "Upload a source file, scan a snippet, or load sample repositories to begin."
                    : "Adjust the search box, severity filter, or status filter."}
                </p>
              </div>
            ) : (
              <>
                {/* Mobile Card List (375px clean) */}
                <div className="divide-y divide-[var(--border)] sm:hidden">
                  {filteredFindings.map((item) => {
                    const isSelected = selectedFinding?.alert_id === item.alert_id;
                    const st = getFindingStatus(
                      usingPreview && demoReviewedIds[item.alert_id] && item.patch
                        ? { ...item.patch, status: "Approved_By_Human" }
                        : item.patch
                    );
                    const sourceLabel = repoDisplayByScanId.get(item.scan_id) || item.repository;
                    return (
                      <button
                        key={item.alert_id}
                        type="button"
                        onClick={() => setSelectedAlertId(item.alert_id)}
                        className={`block w-full p-4 text-left transition ${
                          isSelected ? "bg-[var(--accent)]" : "hover:bg-[var(--hover-bg)]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-semibold text-[var(--foreground)]">
                            {formatRuleTitle(item.rule_id, item.description)}
                          </span>
                          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold ${severityBadge(item.severity)}`}>
                            {item.severity}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-xs text-[var(--muted-foreground)]">
                          {item.rule_id} · {item.cwe} · {sourceLabel} L{item.line}
                        </p>
                        <p className="mt-1 text-xs font-medium text-[var(--foreground)]">
                          Status: {formatFindingStatusLabel(st)}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[var(--border)] bg-[var(--muted)] font-mono text-xs uppercase tracking-wider text-[var(--muted-foreground)]">
                      <tr>
                        <th className="px-4 py-2.5">Finding</th>
                        <th className="px-3 py-2.5">Source</th>
                        <th className="px-3 py-2.5">Risk</th>
                        <th className="px-4 py-2.5 text-right">Status &amp; Seen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredFindings.map((item) => {
                        const isSelected = selectedFinding?.alert_id === item.alert_id;
                        const st = getFindingStatus(
                          usingPreview && demoReviewedIds[item.alert_id] && item.patch
                            ? { ...item.patch, status: "Approved_By_Human" }
                            : item.patch
                        );
                        const sourceLabel = repoDisplayByScanId.get(item.scan_id) || item.repository;
                        return (
                          <tr
                            key={item.alert_id}
                            tabIndex={0}
                            onClick={() => setSelectedAlertId(item.alert_id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedAlertId(item.alert_id);
                              }
                            }}
                            className={`cursor-pointer transition ${
                              isSelected ? "bg-[var(--accent)]" : "hover:bg-[var(--hover-bg)]"
                            }`}
                          >
                            <td className="px-4 py-3 align-top">
                              <p className="font-semibold text-[var(--foreground)]">
                                {formatRuleTitle(item.rule_id, item.description)}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-xs text-[var(--muted-foreground)]">
                                <span>{item.rule_id}</span>
                                {item.cwe && <span>· {item.cwe}</span>}
                                {(item.duplicates_count || 0) > 0 && (
                                  <span>· {item.duplicates_count} grouped</span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3 align-top">
                              <p className="font-mono text-xs font-medium text-[var(--foreground)]">{sourceLabel}</p>
                              <p className="mt-0.5 font-mono text-xs text-[var(--muted-foreground)]">Line {item.line}</p>
                            </td>
                            <td className="px-3 py-3 align-top">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${severityBadge(
                                  item.severity
                                )}`}
                              >
                                {item.severity.charAt(0) + item.severity.slice(1).toLowerCase()}
                              </span>
                              <p className="mt-1 font-mono text-xs text-[var(--muted-foreground)]">
                                {item.priority_score} risk
                              </p>
                            </td>
                            <td className="px-4 py-3 text-right align-top">
                              <span className="inline-block rounded bg-[var(--muted)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--foreground)]">
                                {formatFindingStatusLabel(st)}
                              </span>
                              <span className="mt-1 block text-xs text-[var(--muted-foreground)]">
                                {formatSeenTime(item.created_at)}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {/* Wider Patch Review Detail Panel */}
          <aside
            aria-label="Patch review details"
            className={`surface-panel flex flex-col rounded-lg ${
              mode === "queue" ? "xl:col-span-5" : "xl:col-span-7"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3.5">
              <h2 className="text-base font-semibold text-[var(--foreground)]">Patch review</h2>
              {selectedFinding && (
                <span className="rounded-full border border-[var(--border)] bg-[var(--muted)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--foreground)]">
                  {formatFindingStatusLabel(selectedStatus)}
                </span>
              )}
            </div>

            {!selectedFinding ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
                <FileCode2 className="h-8 w-8 text-[var(--muted-foreground)]" />
                <p className="mt-2 text-base font-medium text-[var(--foreground)]">No finding selected</p>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  Select a finding to inspect its wrapped diff and remediation status.
                </p>
              </div>
            ) : (
              <div className="flex flex-1 flex-col space-y-4 p-4">
                <div>
                  <h3 className="text-base font-semibold text-[var(--foreground)]">
                    {formatRuleTitle(selectedFinding.rule_id, selectedFinding.description)}
                  </h3>
                  <p className="mt-0.5 font-mono text-xs text-[var(--muted-foreground)]">
                    {selectedFinding.finding_code} · {selectedFinding.rule_id}
                    {selectedFinding.cwe ? ` · ${selectedFinding.cwe}` : ""}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
                    {selectedFinding.description || selectedFinding.rationale}
                  </p>
                </div>

                <div className="rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 font-mono text-xs text-[var(--foreground)]">
                  {repoDisplayByScanId.get(selectedFinding.scan_id) || selectedFinding.file_path} · line{" "}
                  {selectedFinding.line}
                </div>

                {selectedFinding.patch?.diff ? (
                  <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--code-bg)]">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs">
                      <span className="text-slate-200">
                        {formatPatchSourceLabel(selectedFinding.patch.generation_method)}
                      </span>
                      <span
                        className={
                          isSyntaxVerified(selectedFinding.patch.lint_result)
                            ? "font-semibold text-emerald-300"
                            : isSyntaxPending(selectedFinding.patch.lint_result)
                            ? "font-semibold text-amber-300"
                            : "font-semibold text-rose-300"
                        }
                      >
                        {isSyntaxVerified(selectedFinding.patch.lint_result)
                          ? "Syntax Check Passed"
                          : isSyntaxPending(selectedFinding.patch.lint_result)
                          ? "Syntax Check Pending"
                          : `Syntax Failed (${selectedFinding.patch.lint_result})`}
                      </span>
                    </div>
                    <div className="p-2.5 font-mono text-xs leading-6">
                      {parsedSelectedDiff.map((line, idx) => (
                        <div
                          key={idx}
                          className={`flex items-start rounded px-1.5 py-0.5 ${
                            line.type === "added"
                              ? "bg-emerald-500/20 text-emerald-200"
                              : line.type === "removed"
                              ? "bg-rose-500/20 text-rose-200"
                              : "text-slate-300"
                          }`}
                        >
                          <span className="mr-2 w-7 shrink-0 select-none text-right tabular-nums text-slate-400">
                            {line.oldLine ?? ""}
                          </span>
                          <span className="mr-2 w-7 shrink-0 select-none text-right tabular-nums text-slate-400">
                            {line.newLine ?? ""}
                          </span>
                          <span className="mr-1.5 shrink-0 select-none">
                            {line.type === "added" ? "+" : line.type === "removed" ? "-" : " "}
                          </span>
                          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{line.text}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-md border border-[var(--border)] bg-[var(--code-bg)] p-3 text-[var(--code-fg)]">
                    <p className="font-mono text-xs uppercase text-slate-400">Flagged code snippet</p>
                    <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-xs">
                      {selectedFinding.code_snippet || "No snippet extracted"}
                    </pre>
                  </div>
                )}

                {selectedFinding.patch?.explanation && (
                  <p className="text-sm leading-relaxed text-[var(--muted-foreground)]">
                    {selectedFinding.patch.explanation}
                  </p>
                )}

                <div className="mt-auto space-y-2.5 border-t border-[var(--border)] pt-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleOpenCompare(selectedFinding)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)]"
                    >
                      <GitCompareArrows className="h-4 w-4 text-[var(--primary)]" />
                      Compare full file
                    </button>
                    {isAuthenticated && !usingPreview && (
                      <a
                        href={api.getOpenInVsCodeUrl(selectedFinding.scan_id, selectedFinding.file_path)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)]"
                      >
                        <VsCodeIcon className="h-4 w-4" />
                        VS Code
                        <ExternalLink className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                      </a>
                    )}
                  </div>

                  {/* Status-gated valid actions */}
                  {usingPreview ? (
                    <button
                      type="button"
                      disabled={Boolean(demoReviewedIds[selectedFinding.alert_id])}
                      onClick={() =>
                        setDemoReviewedIds((prev) => ({
                          ...prev,
                          [selectedFinding.alert_id]: true,
                        }))
                      }
                      className="aura-btn-primary flex w-full items-center justify-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {demoReviewedIds[selectedFinding.alert_id] ? "Reviewed (Sample)" : "Mark sample reviewed"}
                    </button>
                  ) : selectedStatus === "applied" ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4" />
                        Applied &amp; Syntax Verified
                      </span>
                      {onExportActive && (
                        <button
                          type="button"
                          onClick={onExportActive}
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Export file
                        </button>
                      )}
                    </div>
                  ) : selectedStatus === "rejected" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-sm font-medium text-rose-700 dark:text-rose-300">
                        <XCircle className="h-4 w-4" />
                        Rejected
                      </span>
                      <button
                        type="button"
                        disabled={loadingAlertId === selectedFinding.alert_id}
                        onClick={() => onGenerateAndValidate(selectedFinding.alert_id)}
                        className="aura-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-sm font-medium disabled:opacity-50"
                      >
                        <RefreshCw className="h-4 w-4" />
                        {loadingAlertId === selectedFinding.alert_id ? "Regenerating..." : "Re-generate Fix"}
                      </button>
                    </div>
                  ) : selectedFinding.patch && (selectedStatus === "suggested" || selectedStatus === "approved") ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={savingDecisionId === selectedFinding.alert_id}
                        onClick={() =>
                          onDecision(
                            selectedFinding.alert_id,
                            selectedFinding.patch!.patch_id,
                            "approve"
                          )
                        }
                        className="aura-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {savingDecisionId === selectedFinding.alert_id
                          ? "Applying..."
                          : selectedStatus === "approved"
                          ? "Apply & Verify"
                          : "Approve & Apply"}
                      </button>
                      <button
                        type="button"
                        disabled={savingDecisionId === selectedFinding.alert_id}
                        onClick={() =>
                          onDecision(
                            selectedFinding.alert_id,
                            selectedFinding.patch!.patch_id,
                            "reject"
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-sm font-medium text-[var(--foreground)] hover:bg-rose-500/10 hover:text-[var(--destructive)] disabled:opacity-50"
                      >
                        <XCircle className="h-4 w-4" />
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={loadingAlertId === selectedFinding.alert_id}
                        onClick={() => onGenerateAndValidate(selectedFinding.alert_id)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--hover-bg)] disabled:opacity-50"
                      >
                        <Wand2 className="h-4 w-4" />
                        {loadingAlertId === selectedFinding.alert_id ? "Working..." : "Regenerate"}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={loadingAlertId === selectedFinding.alert_id}
                      onClick={() => onGenerateAndValidate(selectedFinding.alert_id)}
                      className="aura-btn-primary flex w-full items-center justify-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
                    >
                      <Wand2 className="h-4 w-4" />
                      {loadingAlertId === selectedFinding.alert_id
                        ? "Generating & checking..."
                        : "Generate Fix"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {compareOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Old vs New Code Comparison"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <GitCompareArrows className="h-4 w-4 text-[var(--primary)]" />
                <span className="text-sm font-semibold text-[var(--foreground)]">Old vs New Code Comparison</span>
                {compareData && (
                  <span className="font-mono text-xs text-[var(--muted-foreground)]">
                    · {compareData.filename} (L{compareData.targetLine})
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-label="Close comparison"
                onClick={() => setCompareOpen(false)}
                className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {compareLoading || !compareData ? (
              <div className="p-8 text-center text-sm text-[var(--muted-foreground)]">
                Loading side-by-side comparison...
              </div>
            ) : (
              <div className="grid flex-1 grid-cols-1 divide-y divide-[var(--border)] overflow-auto md:grid-cols-2 md:divide-x md:divide-y-0">
                <div className="flex flex-col">
                  <div className="border-b border-[var(--border)] bg-rose-500/10 px-3 py-1.5 font-mono text-xs font-semibold text-rose-600 dark:text-rose-300">
                    ORIGINAL CODE
                  </div>
                  <div className="flex-1 overflow-auto bg-[var(--code-bg)] p-3 font-mono text-xs leading-5 text-[var(--code-fg)]">
                    {compareData.oldCode.split("\n").map((line, i) => {
                      const newLines = compareData.newCode.split("\n");
                      const isDiff = newLines[i] !== line;
                      return (
                        <div
                          key={i}
                          className={`flex gap-3 px-1.5 ${isDiff ? "bg-rose-500/20 text-rose-200" : ""}`}
                        >
                          <span className="w-7 shrink-0 select-none text-right tabular-nums text-slate-400">
                            {i + 1}
                          </span>
                          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{line || " "}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col">
                  <div className="border-b border-[var(--border)] bg-emerald-500/10 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    SUGGESTED / PATCHED CODE
                  </div>
                  <div className="flex-1 overflow-auto bg-[var(--code-bg)] p-3 font-mono text-xs leading-5 text-[var(--code-fg)]">
                    {compareData.newCode.split("\n").map((line, i) => {
                      const oldLines = compareData.oldCode.split("\n");
                      const isDiff = oldLines[i] !== line;
                      return (
                        <div
                          key={i}
                          className={`flex gap-3 px-1.5 ${isDiff ? "bg-emerald-500/20 text-emerald-200" : ""}`}
                        >
                          <span className="w-7 shrink-0 select-none text-right tabular-nums text-slate-400">
                            {i + 1}
                          </span>
                          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{line || " "}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
