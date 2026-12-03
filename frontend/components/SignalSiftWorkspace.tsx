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
} from "lucide-react";
import { api } from "@/lib/api";
import { VsCodeIcon } from "@/components/BrandIcons";
import type { WorkspaceFinding, WorkspaceOverviewResponse } from "@/lib/types";
import { parseUtcDate } from "@/lib/utils";

type SignalSiftWorkspaceProps = {
  mode: "overview" | "queue" | "review";
  overview: WorkspaceOverviewResponse | null;
  isAuthenticated: boolean;
  loadingAlertId: number | null;
  savingDecisionId: number | null;
  seedingSamples: boolean;
  launchingSample: boolean;
  onSelectView: (view: "overview" | "queue" | "review" | "workbench") => void;
  onGenerateAndValidate: (alertId: number) => Promise<void>;
  onDecision: (alertId: number, patchId: number, decision: "approve" | "reject") => Promise<void>;
  onSeedSamples: () => Promise<void>;
  onLaunchSample: () => Promise<void>;
};

const SAMPLE_PREVIEW_FINDINGS: WorkspaceFinding[] = [
  {
    alert_id: 1042,
    scan_id: 1,
    finding_code: "DEMO-SEC-1042",
    scanner: "AuraSAST",
    rule_id: "Unsafe request handling in dependency",
    cwe: "CWE-89",
    repository: "payments-api",
    file_path: "payments-api/package.json",
    language: "JavaScript",
    line: 14,
    severity: "CRITICAL",
    confidence: "HIGH",
    description: "A supported security release is available for this direct dependency.",
    priority_score: 9.1,
    rationale: "18 duplicates grouped across payments-api.",
    cluster_status: "Primary_Vector",
    duplicates_count: 18,
    created_at: null,
    patch: {
      patch_id: 1,
      diff: '- "request-core": "2.8.1"\n+ "request-core": "2.8.4"',
      status: "Validated_Ready_For_Review",
      generation_method: "Sample_Preview",
      explanation: "Update the locked dependency to the latest compatible security release.",
      lint_result: "Syntax & Schema Passed",
    },
  },
  {
    alert_id: 1038,
    scan_id: 2,
    finding_code: "DEMO-SEC-1038",
    scanner: "AuraSAST",
    rule_id: "Token validation library needs an update",
    cwe: "CWE-287",
    repository: "identity-service",
    file_path: "identity-service/package.json",
    language: "TypeScript",
    line: 22,
    severity: "HIGH",
    confidence: "HIGH",
    description: "The installed version is outside the currently recommended patch range.",
    priority_score: 8.2,
    rationale: "9 duplicates grouped across identity-service.",
    cluster_status: "Primary_Vector",
    duplicates_count: 9,
    created_at: null,
    patch: {
      patch_id: 2,
      diff: '- "token-kit": "4.1.0"\n+ "token-kit": "4.1.3"',
      status: "Validated_Ready_For_Review",
      generation_method: "Sample_Preview",
      explanation: "A minimal version bump is ready; review compatibility before opening a change.",
      lint_result: "Syntax & Schema Passed",
    },
  },
  {
    alert_id: 1029,
    scan_id: 3,
    finding_code: "DEMO-SEC-1029",
    scanner: "AuraSAST",
    rule_id: "Outdated build tool dependency",
    cwe: "CWE-1104",
    repository: "web-console",
    file_path: "web-console/package.json",
    language: "TypeScript",
    line: 9,
    severity: "MEDIUM",
    confidence: "MEDIUM",
    description: "A low-impact dependency alert is grouped for the next maintenance window.",
    priority_score: 6.4,
    rationale: "4 duplicates grouped across web-console.",
    cluster_status: "Primary_Vector",
    duplicates_count: 4,
    created_at: null,
    patch: {
      patch_id: 3,
      diff: '- "build-kit": "6.2.0"\n+ "build-kit": "6.2.2"',
      status: "Validated_Ready_For_Review",
      generation_method: "Sample_Preview",
      explanation: "The compatible update can be bundled with the next routine dependency refresh.",
      lint_result: "Syntax & Schema Passed",
    },
  },
  {
    alert_id: 1014,
    scan_id: 4,
    finding_code: "DEMO-SEC-1014",
    scanner: "AuraSAST",
    rule_id: "Unsupported package version detected",
    cwe: "CWE-1104",
    repository: "events-worker",
    file_path: "events-worker/package.json",
    language: "JavaScript",
    line: 31,
    severity: "LOW",
    confidence: "MEDIUM",
    description: "A maintenance update restores the package to its supported release line.",
    priority_score: 3.8,
    rationale: "2 duplicates grouped across events-worker.",
    cluster_status: "Primary_Vector",
    duplicates_count: 2,
    created_at: null,
    patch: {
      patch_id: 4,
      diff: '- "queue-adapter": "1.7.2"\n+ "queue-adapter": "1.7.5"',
      status: "Validated_Ready_For_Review",
      generation_method: "Sample_Preview",
      explanation: "Update the lockfile to the supported patch release.",
      lint_result: "Syntax & Schema Passed",
    },
  },
];

function severityBadge(severity: string) {
  const s = severity.toUpperCase();
  if (s === "CRITICAL") {
    return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300";
  }
  if (s === "HIGH") {
    return "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300";
  }
  if (s === "MEDIUM") {
    return "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300";
  }
  return "border-[var(--border)] bg-[var(--muted)] text-[var(--muted-foreground)]";
}

function formatSeenTime(iso?: string | null, fallbackIdx = 0) {
  const date = parseUtcDate(iso);
  if (!date) {
    return ["12m ago", "48m ago", "3h ago", "5h ago"][fallbackIdx] || "just now";
  }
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
  loadingAlertId,
  savingDecisionId,
  seedingSamples,
  launchingSample,
  onSelectView,
  onGenerateAndValidate,
  onDecision,
  onSeedSamples,
  onLaunchSample,
}: SignalSiftWorkspaceProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [severityFilter, setSeverityFilter] = useState<string>("ALL");
  const [selectedAlertId, setSelectedAlertId] = useState<number | null>(null);
  const [demoReviewedIds, setDemoReviewedIds] = useState<Record<number, boolean>>({});

  const usingPreview = !isAuthenticated;
  const rawFindings = useMemo(
    () => (usingPreview ? SAMPLE_PREVIEW_FINDINGS : overview?.findings || []),
    [usingPreview, overview?.findings]
  );

  const summary = usingPreview
    ? {
        prioritized_findings: 4,
        total_signals: 37,
        duplicates_grouped: 33,
        patches_ready: 4,
        waiting_for_review: 4 - Object.values(demoReviewedIds).filter(Boolean).length,
        approved_count: Object.values(demoReviewedIds).filter(Boolean).length,
        repositories_count: 4,
      }
    : overview?.summary || {
        prioritized_findings: 0,
        total_signals: 0,
        duplicates_grouped: 0,
        patches_ready: 0,
        waiting_for_review: 0,
        approved_count: 0,
        repositories_count: 0,
      };

  const scopedFindings = useMemo(() => {
    if (mode === "review") {
      return rawFindings.filter((f) => f.patch || f.severity.toUpperCase() !== "MEDIUM");
    }
    return rawFindings;
  }, [mode, rawFindings]);

  const filteredFindings = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return scopedFindings.filter((item) => {
      const sevOk = severityFilter === "ALL" || item.severity.toUpperCase() === severityFilter;
      const textOk =
        !q ||
        item.finding_code.toLowerCase().includes(q) ||
        item.rule_id.toLowerCase().includes(q) ||
        item.repository.toLowerCase().includes(q) ||
        (item.cwe || "").toLowerCase().includes(q) ||
        (item.description || "").toLowerCase().includes(q);
      return sevOk && textOk;
    });
  }, [scopedFindings, searchTerm, severityFilter]);

  const selectedFinding =
    filteredFindings.find((f) => f.alert_id === selectedAlertId) || filteredFindings[0] || null;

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
      if (isAuthenticated && !usingPreview) {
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
      ? "Prioritized alert queue"
      : "Patch review queue";

  const queueHeading =
    mode === "overview"
      ? "Priority queue"
      : mode === "queue"
      ? "Prioritized alert queue"
      : "Patch review queue";

  const queueSubtitle =
    mode === "queue"
      ? "Grouped by affected vector and ordered by severity."
      : mode === "review"
      ? "Review each suggested update before it moves forward."
      : null;

  return (
    <div className="space-y-6">
      {usingPreview && (
        <div className="surface-panel flex flex-wrap items-center justify-between gap-3 rounded-lg border-teal-500/30 bg-[var(--accent)] px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs text-[var(--accent-foreground)]">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>Preview mode. Sign in to scan repositories and save fixes.</span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
            >
              Sign in
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={onLaunchSample}
              disabled={launchingSample}
              className="rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--hover-bg)] disabled:opacity-50"
            >
              {launchingSample ? "Opening..." : "Try Sandbox"}
            </button>
          </div>
        </div>
      )}

      {/* Hero Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--foreground)]">
            {heroTitle}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Prioritized findings with suggested fixes ready for review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAuthenticated && rawFindings.length === 0 && (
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
              Scan code
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectView("review")}
            className="aura-btn-primary inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium"
          >
            Review patches
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 4 Summary Metric Cards */}
      <section aria-label="Security summary" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="surface-panel rounded-lg p-4">
          <p className="text-xs font-medium text-[var(--muted-foreground)]">Prioritized findings</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
            {summary.prioritized_findings}
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {summary.repositories_count} {summary.repositories_count === 1 ? "repository" : "repositories"}
          </p>
        </div>

        <div className="surface-panel rounded-lg p-4">
          <p className="text-xs font-medium text-[var(--muted-foreground)]">Duplicates grouped</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
            {summary.duplicates_grouped}
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">Deduplicated signals</p>
        </div>

        <div className="surface-panel rounded-lg p-4">
          <p className="text-xs font-medium text-[var(--muted-foreground)]">Patches ready</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
            {summary.patches_ready}
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">Validated updates</p>
        </div>

        <div className="surface-panel rounded-lg p-4">
          <p className="text-xs font-medium text-[var(--muted-foreground)]">Waiting for review</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
            {summary.waiting_for_review}
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {summary.approved_count > 0
              ? usingPreview
                ? `${summary.approved_count} reviewed`
                : `${summary.approved_count} applied`
              : "Pending approval"}
          </p>
        </div>
      </section>

      {/* Signal Reduction Strip (Overview only) */}
      {mode === "overview" && (
        <section aria-label="Alert reduction flow" className="surface-panel rounded-lg p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">Signal reduction</h2>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-md border border-[var(--border)] bg-[var(--muted)] px-4 py-2.5">
              <p className="text-xl font-semibold tabular-nums text-[var(--foreground)]">
                {summary.total_signals}
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">Signals received</p>
            </div>
            <div className="rounded-md border border-[var(--border)] bg-[var(--muted)] px-4 py-2.5">
              <p className="text-xl font-semibold tabular-nums text-[var(--foreground)]">
                {summary.duplicates_grouped}
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">Duplicates grouped</p>
            </div>
            <div className="rounded-md border border-teal-500/30 bg-[var(--accent)] px-4 py-2.5">
              <p className="text-xl font-semibold tabular-nums text-[var(--accent-foreground)]">
                {summary.prioritized_findings}
              </p>
              <p className="text-xs text-[var(--accent-foreground)]">Findings prioritized</p>
            </div>
          </div>
        </section>
      )}

      {/* Split Priority Queue + Suggested Patch Panel */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section aria-label={queueHeading} className="surface-panel flex flex-col rounded-lg xl:col-span-7">
          <div className="border-b border-[var(--border)] px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--foreground)]">
                  {queueHeading}{" "}
                  <span className="ml-1 font-mono text-xs font-normal text-[var(--muted-foreground)]">
                    {filteredFindings.length}
                  </span>
                </h2>
                {queueSubtitle && (
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">{queueSubtitle}</p>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
                <input
                  id="queue-search"
                  name="queueSearch"
                  type="text"
                  aria-label="Search alerts or repositories"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search alerts or repositories"
                  className="w-full rounded-md border border-[var(--input)] bg-[var(--card)] py-1.5 pr-3 pl-8 text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
                />
              </div>

              <div role="group" aria-label="Filter by severity" className="flex flex-wrap items-center gap-1">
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
          </div>

          <div className="overflow-x-auto">
            {filteredFindings.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <ShieldAlert className="mx-auto h-7 w-7 text-[var(--muted-foreground)]/50" />
                <p className="mt-2 text-sm font-medium text-[var(--foreground)]">No matching findings</p>
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  {rawFindings.length === 0 && isAuthenticated
                    ? "Upload a source file, scan a snippet, or load sample repositories to get started."
                    : "Try a different search or severity filter."}
                </p>
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border)] bg-[var(--muted)] font-mono text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                  <tr>
                    <th className="px-4 py-2.5">Finding</th>
                    <th className="px-3 py-2.5">Repository</th>
                    <th className="px-3 py-2.5">Risk</th>
                    <th className="px-4 py-2.5 text-right">Seen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredFindings.map((item, idx) => {
                    const isSelected = selectedFinding?.alert_id === item.alert_id;
                    const isApproved =
                      item.patch?.status === "Approved_By_Human" || demoReviewedIds[item.alert_id];
                    const isRejected = item.patch?.status === "Rejected_By_Human";
                    return (
                      <tr
                        key={item.alert_id}
                        onClick={() => setSelectedAlertId(item.alert_id)}
                        className={`cursor-pointer transition ${
                          isSelected ? "bg-[var(--accent)]" : "hover:bg-[var(--hover-bg)]"
                        }`}
                      >
                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] font-medium text-[var(--muted-foreground)]">
                              {item.finding_code}
                            </span>
                            {item.cwe && (
                              <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--foreground)]">
                                {item.cwe}
                              </span>
                            )}
                            {(item.duplicates_count || 0) > 0 && (
                              <span className="text-[10px] text-[var(--muted-foreground)]">
                                {item.duplicates_count} duplicates grouped
                              </span>
                            )}
                          </div>
                          <p className="mt-1 font-medium text-[var(--foreground)]">{item.rule_id}</p>
                        </td>
                        <td className="px-3 py-3 align-top">
                          <p className="font-medium text-[var(--foreground)]">{item.repository}</p>
                          <p className="mt-0.5 font-mono text-[11px] text-[var(--muted-foreground)]">
                            Line {item.line}
                          </p>
                        </td>
                        <td className="px-3 py-3 align-top">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${severityBadge(
                              item.severity
                            )}`}
                          >
                            {item.severity.charAt(0) + item.severity.slice(1).toLowerCase()}
                          </span>
                          <p className="mt-1 font-mono text-[10px] text-[var(--muted-foreground)]">
                            {item.priority_score} risk
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right align-top">
                          <span className="text-[11px] text-[var(--muted-foreground)]">
                            {formatSeenTime(item.created_at, idx)}
                          </span>
                          {isApproved && (
                            <span className="mt-1 block font-mono text-[10px] font-medium text-[var(--success)]">
                              {usingPreview ? "Reviewed in this demo" : "Approved"}
                            </span>
                          )}
                          {isRejected && (
                            <span className="mt-1 block font-mono text-[10px] font-medium text-[var(--destructive)]">
                              Rejected
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

        </section>

        {/* Suggested Patch Detail Panel */}
        <aside aria-label="Suggested patch details" className="surface-panel flex flex-col rounded-lg xl:col-span-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">Suggested patch</h2>
            <span className="rounded-full border border-[var(--border)] bg-[var(--muted)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
              {usingPreview
                ? "Preview only"
                : selectedFinding?.patch?.status === "Approved_By_Human"
                ? "Approved & Applied"
                : selectedFinding?.patch?.status === "Rejected_By_Human"
                ? "Rejected"
                : selectedFinding?.patch
                ? "Ready for review"
                : "Awaiting patch"}
            </span>
          </div>

          {!selectedFinding ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
              <FileCode2 className="h-7 w-7 text-[var(--muted-foreground)]/50" />
              <p className="mt-2 text-sm font-medium text-[var(--foreground)]">No finding selected</p>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Choose a finding to inspect its suggested update.
              </p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col space-y-4 p-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-medium text-[var(--primary)]">
                    {selectedFinding.finding_code}
                  </span>
                  {selectedFinding.cwe && (
                    <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--foreground)]">
                      {selectedFinding.cwe}
                    </span>
                  )}
                </div>
                <h3 className="mt-1 text-sm font-semibold text-[var(--foreground)]">
                  {selectedFinding.rule_id}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">
                  {selectedFinding.description || selectedFinding.rationale}
                </p>
              </div>

              <div className="rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 font-mono text-[11px] text-[var(--foreground)]">
                {selectedFinding.file_path} · line {selectedFinding.line}
              </div>

              {selectedFinding.patch?.diff ? (
                <div className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)]">
                  <div className="border-b border-[var(--border)] bg-[var(--muted)] px-3 py-1.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                    {selectedFinding.patch.generation_method || "AI Remediation"} ·{" "}
                    {selectedFinding.patch.lint_result || "Sandbox Checked"}
                  </div>
                  <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
                    {selectedFinding.patch.diff.split("\n").map((line, idx) => {
                      const isRemove = line.startsWith("-");
                      const isAdd = line.startsWith("+");
                      return (
                        <div
                          key={idx}
                          style={
                            isRemove
                              ? { background: "var(--diff-del-bg)", color: "var(--diff-del-fg)" }
                              : isAdd
                              ? { background: "var(--diff-add-bg)", color: "var(--diff-add-fg)" }
                              : undefined
                          }
                          className={`rounded px-2 py-0.5 ${
                            !isRemove && !isAdd ? "text-[var(--foreground)]" : ""
                          }`}
                        >
                          {line}
                        </div>
                      );
                    })}
                  </pre>
                </div>
              ) : (
                <div className="rounded-md border border-[var(--border)] bg-[var(--muted)] p-3">
                  <p className="font-mono text-[10px] uppercase text-[var(--muted-foreground)]">
                    Flagged code snippet
                  </p>
                  <pre className="mt-1.5 overflow-x-auto font-mono text-xs text-[var(--foreground)]">
                    {selectedFinding.code_snippet || "No snippet extracted"}
                  </pre>
                </div>
              )}

              {selectedFinding.patch?.explanation && (
                <p className="text-xs leading-relaxed text-[var(--muted-foreground)]">
                  {selectedFinding.patch.explanation}
                </p>
              )}

              <div className="mt-auto space-y-2 border-t border-[var(--border)] pt-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenCompare(selectedFinding)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)]"
                  >
                    <GitCompareArrows className="h-3.5 w-3.5 text-[var(--primary)]" />
                    Compare
                  </button>
                  {isAuthenticated && !usingPreview && (
                    <a
                      href={api.getOpenInVsCodeUrl(selectedFinding.scan_id, selectedFinding.file_path)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)]"
                    >
                      <VsCodeIcon className="h-3.5 w-3.5" />
                      VS Code
                      <ExternalLink className="h-3 w-3 text-[var(--muted-foreground)]" />
                    </a>
                  )}
                </div>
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
                    className="aura-btn-primary flex w-full items-center justify-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {demoReviewedIds[selectedFinding.alert_id] ? "Reviewed" : "Mark reviewed"}
                  </button>
                ) : selectedFinding.patch ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={
                        savingDecisionId === selectedFinding.alert_id ||
                        selectedFinding.patch.status === "Approved_By_Human"
                      }
                      onClick={() =>
                        onDecision(
                          selectedFinding.alert_id,
                          selectedFinding.patch!.patch_id,
                          "approve"
                        )
                      }
                      className="aura-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {selectedFinding.patch.status === "Approved_By_Human"
                        ? "Approved"
                        : savingDecisionId === selectedFinding.alert_id
                        ? "Applying..."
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
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-rose-500/10 hover:text-[var(--destructive)] disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={loadingAlertId === selectedFinding.alert_id}
                      onClick={() => onGenerateAndValidate(selectedFinding.alert_id)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--hover-bg)] disabled:opacity-50"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      {loadingAlertId === selectedFinding.alert_id ? "Working..." : "Regenerate"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={loadingAlertId === selectedFinding.alert_id}
                    onClick={() => onGenerateAndValidate(selectedFinding.alert_id)}
                    className="aura-btn-primary flex w-full items-center justify-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    {loadingAlertId === selectedFinding.alert_id
                      ? "Generating & validating..."
                      : "Generate & Validate Patch"}
                  </button>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {compareOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Old vs New Code Comparison"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
              <div className="flex items-center gap-2">
                <GitCompareArrows className="h-4 w-4 text-[var(--primary)]" />
                <span className="text-sm font-semibold text-[var(--foreground)]">
                  Old vs New Code Comparison
                </span>
                {compareData && (
                  <span className="font-mono text-xs text-[var(--muted-foreground)]">
                    · {compareData.filename} (L{compareData.targetLine})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCompareOpen(false)}
                className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {compareLoading || !compareData ? (
              <div className="p-8 text-center text-xs text-[var(--muted-foreground)]">
                Loading side-by-side comparison...
              </div>
            ) : (
              <div className="grid flex-1 grid-cols-1 divide-y divide-[var(--border)] overflow-auto md:grid-cols-2 md:divide-x md:divide-y-0">
                <div className="flex flex-col">
                  <div className="border-b border-[var(--border)] bg-rose-500/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-rose-500">
                    OLD CODE (Vulnerable)
                  </div>
                  <pre className="flex-1 overflow-auto p-3 font-mono text-xs leading-5 text-[var(--foreground)]">
                    {compareData.oldCode.split("\n").map((line, i) => {
                      const newLines = compareData.newCode.split("\n");
                      const changed = newLines[i] !== line;
                      return (
                        <div
                          key={i}
                          className={`flex gap-3 px-1.5 ${
                            changed ? "bg-rose-500/15 text-rose-400" : ""
                          }`}
                        >
                          <span className="w-7 shrink-0 select-none text-right text-[var(--muted-foreground)]">
                            {i + 1}
                          </span>
                          <span className="whitespace-pre">{line}</span>
                        </div>
                      );
                    })}
                  </pre>
                </div>

                <div className="flex flex-col">
                  <div className="border-b border-[var(--border)] bg-emerald-500/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-emerald-500">
                    NEW CODE (Patched)
                  </div>
                  <pre className="flex-1 overflow-auto p-3 font-mono text-xs leading-5 text-[var(--foreground)]">
                    {compareData.newCode.split("\n").map((line, i) => {
                      const oldLines = compareData.oldCode.split("\n");
                      const changed = oldLines[i] !== line;
                      return (
                        <div
                          key={i}
                          className={`flex gap-3 px-1.5 ${
                            changed ? "bg-emerald-500/15 text-emerald-400" : ""
                          }`}
                        >
                          <span className="w-7 shrink-0 select-none text-right text-[var(--muted-foreground)]">
                            {i + 1}
                          </span>
                          <span className="whitespace-pre">{line}</span>
                        </div>
                      );
                    })}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
