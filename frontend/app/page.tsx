"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, getStoredToken } from "@/lib/api";
import { getCurrentFirebaseIdToken } from "@/lib/firebase";
import {
  DEMO_SAMPLE_FILES,
  createInitialDemoState,
  deriveDemoViews,
  scanCodeInDemo,
  triggerClientDownload,
  type DemoState,
} from "@/lib/demoWorkspace";
import type {
  UserProfile,
  QueueItem,
  PatchResult,
  ScanSummary,
  FileComparison,
  AuditLogItem,
  SampleFile,
  WorkspaceOverviewResponse,
} from "@/lib/types";
import { useToast } from "@/components/ToastProvider";
import { AppShell, type NavSection } from "@/components/AppShell";
import { DevSecOpsLanding } from "@/components/DevSecOpsLanding";
import { SignalSiftWorkspace } from "@/components/SignalSiftWorkspace";
import { WorkbenchIDE } from "@/components/WorkbenchIDE";
import { ScanHistoryPanel } from "@/components/ScanHistoryPanel";
import { AuditConsole } from "@/components/AuditConsole";
import { SettingsView } from "@/components/SettingsView";

export default function DashboardPage() {
  const router = useRouter();
  const { pushToast } = useToast();

  const [user, setUser] = useState<UserProfile | null>(null);
  const [showWorkspace, setShowWorkspace] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [demoState, setDemoState] = useState<DemoState>(() => createInitialDemoState());
  const [launchingSandbox, setLaunchingSandbox] = useState(false);
  const [seedingSamples, setSeedingSamples] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>("overview");

  const [overview, setOverview] = useState<WorkspaceOverviewResponse | null>(null);
  const [activeScan, setActiveScan] = useState<ScanSummary | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [patchesByAlert, setPatchesByAlert] = useState<Record<number, PatchResult>>({});
  const [comparison, setComparison] = useState<FileComparison | null>(null);

  const [samples, setSamples] = useState<SampleFile[]>([]);
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  const [scanning, setScanning] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [fixingAll, setFixingAll] = useState(false);
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [savingDecisionId, setSavingDecisionId] = useState<number | null>(null);
  const refreshInFlightRef = useRef(false);
  const telemetrySeqRef = useRef(0);

  const derivedDemo = useMemo(() => (demoMode ? deriveDemoViews(demoState) : null), [demoMode, demoState]);
  const effectiveOverview = demoMode && derivedDemo ? derivedDemo.overview : overview;
  const effectiveActiveScan = demoMode && derivedDemo ? derivedDemo.activeScan : activeScan;
  const effectiveQueue = demoMode && derivedDemo ? derivedDemo.queue : queue;
  const effectivePatchesByAlert = demoMode && derivedDemo ? derivedDemo.patchesByAlert : patchesByAlert;
  const effectiveComparison = demoMode && derivedDemo ? derivedDemo.comparison : comparison;
  const effectiveScans = demoMode ? demoState.scans : scans;
  const effectiveAuditLogs = demoMode ? demoState.logs : auditLogs;
  const effectiveSamples = demoMode ? DEMO_SAMPLE_FILES : samples;

  const refreshTelemetry = useCallback(async (force = false) => {
    if (refreshInFlightRef.current && !force) return;
    refreshInFlightRef.current = true;
    const seq = ++telemetrySeqRef.current;
    try {
      const [overviewRes, scansRes, logsRes] = await Promise.all([
        api.getWorkspaceOverview(),
        api.listScans(),
        api.getAuditLogs(40),
      ]);
      if (seq !== telemetrySeqRef.current) return;
      setOverview(overviewRes);
      setScans(scansRes.scans);
      setAuditLogs(logsRes.logs);
    } catch {
      // ignore transient polling errors
    } finally {
      refreshInFlightRef.current = false;
    }
  }, []);

  const loadWorkspaceData = useCallback(
    async (scanId?: number) => {
      setLoadingWorkspace(true);
      setWorkspaceError(null);
      try {
        const qData = await api.getQueue(scanId);
        setActiveScan(qData.scan);
        const nextQueue = qData.queue || [];
        setQueue(nextQueue);
        setPatchesByAlert(
          Object.fromEntries(
            nextQueue
              .filter((item) => item.patch)
              .map((item) => [item.alert_id, item.patch as PatchResult])
          )
        );

        let loadedSource = false;
        if (qData.scan) {
          const comp = await api.getComparison(qData.scan.scan_id);
          if (comp.filename && comp.original_code) {
            setComparison(comp);
            loadedSource = true;
          } else {
            setComparison(null);
          }
        } else {
          setComparison(null);
        }
        await refreshTelemetry(true);
        return loadedSource;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to load scan workspace.";
        setWorkspaceError(msg);
        return false;
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [refreshTelemetry]
  );

  const initAuthenticatedSession = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me.user);
      const [sampleRes] = await Promise.all([api.getSamples(), loadWorkspaceData()]);
      setSamples(sampleRes.samples || []);
    } catch {
      setUser(null);
    }
  }, [loadWorkspaceData]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        if (params.get("demo") === "1") {
          const stepParam = params.get("step");
          const validSteps: NavSection[] = ["overview", "queue", "review", "workbench"];
          const targetStep = validSteps.includes(stepParam as NavSection)
            ? (stepParam as NavSection)
            : "overview";
          setDemoState(createInitialDemoState());
          setDemoMode(true);
          setShowWorkspace(true);
          setActiveSection(targetStep);
          return;
        }
        if (params.get("workspace") === "1") {
          setShowWorkspace(true);
        }
      }
      const token = getStoredToken();
      if (token) {
        if (active) await initAuthenticatedSession();
        return;
      }
      const fb = await getCurrentFirebaseIdToken();
      if (fb?.idToken && active) {
        try {
          await api.loginFirebase(fb.idToken, fb.displayName);
          if (active) await initAuthenticatedSession();
          return;
        } catch {
          // ignore silent restore failure
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [initAuthenticatedSession]);

  useEffect(() => {
    if (!user || demoMode) return;
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void refreshTelemetry();
      }
    }, 45_000);
    return () => clearInterval(timer);
  }, [user, demoMode, refreshTelemetry]);

  const handleLaunchSandbox = async (targetSection: NavSection = "overview") => {
    setLaunchingSandbox(true);
    try {
      setDemoState(createInitialDemoState());
      setDemoMode(true);
      setShowWorkspace(true);
      setActiveSection(targetSection);
      pushToast(
        "Guided Demo active",
        "Using isolated sample data only — no sign-in or real user data accessed.",
        "info"
      );
    } finally {
      setLaunchingSandbox(false);
    }
  };

  const handleExitDemo = () => {
    setDemoMode(false);
    setShowWorkspace(Boolean(user));
    setActiveSection("overview");
    if (typeof window !== "undefined" && window.location.search.includes("demo=1")) {
      router.replace("/");
    }
  };

  const handleExportActive = () => {
    const scan = effectiveActiveScan;
    const comp = effectiveComparison;
    if (!scan) {
      pushToast("Nothing to export", "Select or scan a file first.", "warning");
      return;
    }
    const content =
      comp?.fixed_code ||
      effectiveQueue
        .map((q) => {
          const patch = effectivePatchesByAlert[q.alert_id];
          return `// ${q.rule_id} (${q.cwe}) line ${q.line}\n${patch?.diff || q.code_snippet || ""}`;
        })
        .join("\n\n") ||
      "// Clean scan";
    const extIdx = scan.filename.lastIndexOf(".");
    const outName =
      extIdx > 0
        ? `${scan.filename.slice(0, extIdx)}.hardened${scan.filename.slice(extIdx)}`
        : `${scan.filename}.hardened`;
    triggerClientDownload(outName, content);
    if (demoMode) {
      setDemoState((prev) => ({
        ...prev,
        logs: [
          {
            log_id: Date.now(),
            scan_id: scan.scan_id,
            action: "DEMO_EXPORTED",
            category: "DEMO",
            details: `Exported patched sample file ${outName}.`,
            created_at: new Date().toISOString(),
          },
          ...prev.logs,
        ],
        steps: { ...prev.steps, export: true },
      }));
    }
    pushToast("Downloaded hardened source", `${outName} saved locally.`, "success");
  };

  const handleSeedSamples = async () => {
    if (demoMode) {
      setDemoState(createInitialDemoState());
      pushToast("Sample repositories reset", "Loaded isolated demo samples.", "success");
      return;
    }
    setSeedingSamples(true);
    try {
      const res = await api.seedSampleWorkspace();
      await loadWorkspaceData();
      pushToast(
        "Sample repositories scanned",
        `Loaded ${res.seeded_count} repositories with ML triage & patches.`,
        "success"
      );
    } catch (err) {
      pushToast("Sample load failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setSeedingSamples(false);
    }
  };

  const handleUploadFile = async (file: File) => {
    if (demoMode) {
      setScanning(true);
      try {
        const text = await file.text();
        const { nextState, alertsFound } = scanCodeInDemo(demoState, file.name, text);
        setDemoState(nextState);
        pushToast(
          `Demo scanned ${file.name}`,
          `${alertsFound} sample alerts detected locally (client-side only).`,
          alertsFound > 0 ? "warning" : "success"
        );
      } finally {
        setScanning(false);
      }
      return;
    }
    setScanning(true);
    try {
      const res = await api.uploadScan(file);
      await loadWorkspaceData(res.scan_id);
      pushToast(
        res.cache_hit ? `Cache hit · ${res.filename}` : `Scanned ${res.filename}`,
        `${res.alerts_found} alerts (${res.language.language}) in ${res.latency_ms}ms`,
        res.alerts_found > 0 ? "warning" : "success"
      );
    } catch (err) {
      pushToast("Scan failed", err instanceof Error ? err.message : "Upload error", "error");
    } finally {
      setScanning(false);
    }
  };

  const handleScanSnippet = async (filename: string, code: string) => {
    if (demoMode) {
      setScanning(true);
      try {
        const { nextState, alertsFound } = scanCodeInDemo(demoState, filename, code);
        setDemoState(nextState);
        pushToast(
          `Demo scanned ${filename}`,
          `${alertsFound} sample alerts detected locally.`,
          alertsFound > 0 ? "info" : "success"
        );
      } finally {
        setScanning(false);
      }
      return;
    }
    setScanning(true);
    try {
      const res = await api.scanSnippet(filename, code);
      await loadWorkspaceData(res.scan_id);
      pushToast(
        res.cache_hit ? `Cache hit · ${res.filename}` : `Scanned ${res.filename}`,
        `${res.alerts_found} alerts · Posture ${res.security_score}/100 (${res.latency_ms}ms)`,
        res.alerts_found > 0 ? "info" : "success"
      );
    } catch (err) {
      pushToast("Snippet scan failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setScanning(false);
    }
  };

  const handleFixWithAI = async (alertId: number, force = false) => {
    if (demoMode) {
      setDemoState((prev) => ({
        ...prev,
        steps: { ...prev.steps, review: true },
        logs: [
          {
            log_id: Date.now(),
            scan_id: effectiveActiveScan?.scan_id ?? null,
            action: "DEMO_PATCH_REVIEWED",
            category: "DEMO",
            details: `Prepared rule-based demo fix for alert #${alertId}.`,
            created_at: new Date().toISOString(),
          },
          ...prev.logs,
        ],
      }));
      pushToast("Demo patch ready", "Rule-based sample patch validated (PASS).", "success");
      return;
    }
    setLoadingId(alertId);
    try {
      const gen = await api.generatePatch(alertId, force);
      const val = await api.validatePatch(gen.patch_id);
      setPatchesByAlert((prev) => ({
        ...prev,
        [alertId]: {
          patch_id: gen.patch_id,
          diff: gen.diff,
          generation_method: gen.generation_method,
          explanation: gen.explanation,
          lint_result: val.lint_result,
          status: val.final_status || "Validated_Ready_For_Review",
        },
      }));
      await refreshTelemetry(true);
      const methodLabel =
        gen.generation_method === "Google_Gemini_AI"
          ? "AI-generated (Gemini)"
          : "Rule-based fallback fix";
      pushToast("Patch ready", `${methodLabel} · ${val.lint_result || "PENDING"}`, "success");
    } catch (err) {
      pushToast("Patch generation failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const handleCustomPatch = async (alertId: number, replacementCode: string) => {
    if (demoMode) {
      const target = demoState.findings.find((f) => f.alert_id === alertId);
      if (!target) return;
      const oldLine = target.code_snippet || "";
      setDemoState((prev) => ({
        ...prev,
        findings: prev.findings.map((f) =>
          f.alert_id === alertId
            ? {
                ...f,
                patch: {
                  patch_id: f.patch?.patch_id || Date.now(),
                  diff: `- ${oldLine}\n+ ${replacementCode}`,
                  status: "Validated_Ready_For_Review",
                  generation_method: "Analyst_Custom_Edit",
                  explanation: "Edited interactively in Demo mode.",
                  lint_result: "PASS",
                },
              }
            : f
        ),
        steps: { ...prev.steps, review: true },
      }));
      pushToast("Demo custom patch saved", "Marked Validated_Ready_For_Review in demo state.", "success");
      return;
    }
    try {
      const res = await api.applyCustomPatch(alertId, replacementCode);
      setPatchesByAlert((prev) => ({ ...prev, [alertId]: res.patch }));
      await refreshTelemetry(true);
      pushToast("Custom patch saved", `Sandbox: ${res.patch.lint_result}`, "success");
    } catch (err) {
      pushToast("Custom patch error", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const applyDiffToBuffer = (source: string, diff?: string): string => {
    if (!diff) return source;
    const lines = diff.split(/\r?\n/);
    const minus = lines.find((l) => l.startsWith("- "))?.slice(2);
    const plus = lines.find((l) => l.startsWith("+ "))?.slice(2);
    if (minus && plus !== undefined && source.includes(minus)) {
      return source.replace(minus, plus);
    }
    return source;
  };

  const handleFixAll = async () => {
    if (demoMode && effectiveActiveScan) {
      const scanId = effectiveActiveScan.scan_id;
      setDemoState((prev) => {
        let updatedCode = prev.sourceByScan[scanId]?.fixed || prev.sourceByScan[scanId]?.original || "";
        const nextFindings = prev.findings.map((f) => {
          if (f.scan_id !== scanId || !f.patch) return f;
          updatedCode = applyDiffToBuffer(updatedCode, f.patch.diff);
          return { ...f, patch: { ...f.patch, status: "Approved_By_Human" } };
        });
        const fixedTotal = nextFindings.filter(
          (f) => f.scan_id === scanId && f.patch?.status === "Approved_By_Human"
        ).length;
        return {
          ...prev,
          findings: nextFindings,
          sourceByScan: {
            ...prev.sourceByScan,
            [scanId]: {
              original: prev.sourceByScan[scanId]?.original || "",
              fixed: updatedCode,
            },
          },
          scans: prev.scans.map((s) =>
            s.scan_id === scanId ? { ...s, fixed_count: fixedTotal, security_score: 100 } : s
          ),
          logs: [
            {
              log_id: Date.now(),
              scan_id: scanId,
              action: "DEMO_FIX_ALL_APPROVED",
              category: "DEMO",
              details: `Applied all validated demo fixes for ${effectiveActiveScan.filename}.`,
              created_at: new Date().toISOString(),
            },
            ...prev.logs,
          ],
          steps: { ...prev.steps, review: true, approve: true },
        };
      });
      pushToast("Demo fixes applied", "All validated sample patches applied locally.", "success");
      return;
    }
    if (!activeScan) return;
    setFixingAll(true);
    try {
      const res = await api.fixAll(activeScan.scan_id);
      if (res.patches) {
        const mapped: Record<number, PatchResult> = {};
        for (const [k, v] of Object.entries(res.patches)) mapped[Number(k)] = v;
        setPatchesByAlert(mapped);
      }
      await loadWorkspaceData(activeScan.scan_id);
      pushToast("Batch remediation complete", `Posture score: ${res.security_score}/100`, "success");
    } catch (err) {
      pushToast("Fix All failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setFixingAll(false);
    }
  };

  const handleDecision = async (alertId: number, decision: "approve" | "reject", explicitPatchId?: number) => {
    if (demoMode) {
      setSavingDecisionId(alertId);
      try {
        const nextStatus = decision === "approve" ? "Approved_By_Human" : "Rejected_By_Human";
        setDemoState((prev) => {
          const target = prev.findings.find((f) => f.alert_id === alertId);
          const scanId = target?.scan_id;
          let updatedFixed = scanId ? prev.sourceByScan[scanId]?.fixed || "" : "";
          if (decision === "approve" && target?.patch?.diff) {
            updatedFixed = applyDiffToBuffer(updatedFixed, target.patch.diff);
          }
          const nextFindings = prev.findings.map((f) =>
            f.alert_id === alertId && f.patch
              ? { ...f, patch: { ...f.patch, status: nextStatus } }
              : f
          );
          const nextScans = prev.scans.map((s) => {
            if (s.scan_id !== scanId) return s;
            const scanF = nextFindings.filter((f) => f.scan_id === s.scan_id);
            const fixedC = scanF.filter((f) => f.patch?.status === "Approved_By_Human").length;
            const remaining = scanF.filter(
              (f) => f.patch?.status !== "Approved_By_Human" && f.patch?.status !== "Rejected_By_Human"
            ).length;
            const score = remaining === 0 ? 100 : Math.min(100, Math.round(100 - remaining * 12));
            return { ...s, fixed_count: fixedC, security_score: score };
          });
          return {
            ...prev,
            findings: nextFindings,
            scans: nextScans,
            sourceByScan:
              scanId && prev.sourceByScan[scanId]
                ? {
                    ...prev.sourceByScan,
                    [scanId]: { ...prev.sourceByScan[scanId], fixed: updatedFixed },
                  }
                : prev.sourceByScan,
            logs: [
              {
                log_id: Date.now(),
                scan_id: scanId ?? null,
                action: decision === "approve" ? "DEMO_PATCH_APPROVED" : "DEMO_PATCH_REJECTED",
                category: "DEMO",
                details: `${decision === "approve" ? "Approved" : "Rejected"} demo alert #${alertId}.`,
                created_at: new Date().toISOString(),
              },
              ...prev.logs,
            ],
            steps: {
              ...prev.steps,
              review: true,
              approve: decision === "approve" ? true : prev.steps.approve,
            },
          };
        });
        pushToast(
          decision === "approve" ? "Demo patch applied" : "Demo patch rejected",
          "Updated in isolated sample workspace.",
          "success"
        );
      } finally {
        setSavingDecisionId(null);
      }
      return;
    }
    const patchId = explicitPatchId ?? patchesByAlert[alertId]?.patch_id;
    if (!patchId) return;
    setSavingDecisionId(alertId);
    try {
      const res = await api.reviewDecision(patchId, decision);
      setPatchesByAlert((prev) => ({
        ...prev,
        [alertId]: { ...prev[alertId], status: res.final_status },
      }));
      await loadWorkspaceData(activeScan?.scan_id);
      pushToast(
        decision === "approve" ? "Patch applied" : "Patch rejected",
        `Posture: ${res.security_score}/100`,
        "success"
      );
    } catch (err) {
      pushToast("Decision failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setSavingDecisionId(null);
    }
  };

  const handleDeleteScan = async (scanId: number) => {
    if (demoMode) {
      setDemoState((prev) => {
        const nextScans = prev.scans.filter((s) => s.scan_id !== scanId);
        return {
          ...prev,
          scans: nextScans,
          findings: prev.findings.filter((f) => f.scan_id !== scanId),
          activeScanId: prev.activeScanId === scanId ? nextScans[0]?.scan_id || 0 : prev.activeScanId,
        };
      });
      pushToast("Demo scan removed", "Removed from local session only.", "info");
      return;
    }
    try {
      await api.deleteScan(scanId);
      await loadWorkspaceData(scanId === activeScan?.scan_id ? undefined : activeScan?.scan_id);
      pushToast("Scan deleted", "Removed scan session and cloud objects.", "info");
    } catch (err) {
      pushToast("Delete failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleSelectScan = async (scanId: number) => {
    if (demoMode) {
      setDemoState((prev) => ({
        ...prev,
        activeScanId: scanId,
        steps: { ...prev.steps, scan: true },
      }));
      setActiveSection("workbench");
      pushToast("Demo scan loaded", "Sample code ready in Scanner.", "success");
      return;
    }
    try {
      setActiveSection("workbench");
      await api.activateScan(scanId);
      const loadedSource = await loadWorkspaceData(scanId);
      if (loadedSource) {
        pushToast("Scan loaded", "Source code ready in Scanner.", "success");
      }
    } catch (err) {
      pushToast("Load failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setOverview(null);
    setActiveSection("overview");
    router.replace("/");
  };

  if (!showWorkspace || (!user && !demoMode)) {
    return (
      <DevSecOpsLanding
        isAuthenticated={Boolean(user)}
        onOpenWorkspace={() => setShowWorkspace(true)}
        onLaunchSandbox={(section) => handleLaunchSandbox(section)}
        launching={launchingSandbox}
      />
    );
  }

  const fixedCount = effectiveQueue.filter(
    (q) => effectivePatchesByAlert[q.alert_id]?.status === "Approved_By_Human"
  ).length;
  const commands = [
    { id: "nav-ov", label: "Overview", hint: "Workspace", run: () => setActiveSection("overview") },
    { id: "nav-q", label: "Alerts", hint: "Workspace", run: () => setActiveSection("queue") },
    { id: "nav-rev", label: "Patches", hint: "Workspace", run: () => setActiveSection("review") },
    { id: "nav-wb", label: "Scanner", hint: "Tool", run: () => setActiveSection("workbench") },
    { id: "nav-hist", label: "History", hint: "Tool", run: () => setActiveSection("history") },
    { id: "nav-audit", label: "Audit", hint: "Tool", run: () => setActiveSection("console") },
    ...(!demoMode && user
      ? [{ id: "nav-set", label: "Settings", hint: "Config", run: () => setActiveSection("settings") }]
      : []),
    {
      id: "open-ai",
      label: "AI Guide",
      hint: "Help",
      run: () => window.dispatchEvent(new CustomEvent("aura:open-assistant")),
    },
    ...effectiveSamples.map((s) => ({
      id: `sample-${s.filename}`,
      label: `Scan Sample: ${s.filename}`,
      hint: s.language,
      run: () => {
        setActiveSection("workbench");
        void handleScanSnippet(s.filename, s.code);
      },
    })),
    ...(effectiveActiveScan
      ? [
          { id: "fix-all", label: "Fix All", hint: "Patch", run: () => void handleFixAll() },
          { id: "export-active", label: "Export Patched Source", hint: "Download", run: handleExportActive },
        ]
      : []),
  ];

  const isSignalView = activeSection === "overview" || activeSection === "queue" || activeSection === "review";

  return (
    <AppShell
      user={user}
      demoMode={demoMode}
      activeSection={isSignalView || user || demoMode ? activeSection : "overview"}
      onSectionChange={(sec) => {
        if (demoMode && sec === "settings") {
          pushToast("Sign in for Settings", "Account settings are disabled in Demo mode.", "info");
          return;
        }
        if (!user && !demoMode && sec !== "overview" && sec !== "queue" && sec !== "review") {
          router.push("/login");
          return;
        }
        setActiveSection(sec);
      }}
      activeScan={effectiveActiveScan}
      repositories={effectiveOverview?.repositories || []}
      duplicatesGrouped={effectiveOverview?.summary.duplicates_grouped ?? 0}
      waitingForReview={effectiveOverview?.summary.waiting_for_review ?? 0}
      alertsCount={effectiveQueue.length}
      fixedCount={fixedCount}
      scansCount={effectiveScans.length}
      auditLogs={effectiveAuditLogs}
      onFixAll={handleFixAll}
      onExportActive={handleExportActive}
      fixingAll={fixingAll}
      onLogout={user ? handleLogout : undefined}
      onExitDemo={demoMode ? handleExitDemo : undefined}
      onGoHome={() => {
        setShowWorkspace(false);
        if (demoMode) setDemoMode(false);
      }}
      onSelectRepository={(scanId) => void handleSelectScan(scanId)}
      commands={commands}
    >
      {demoMode && (
        <div
          role="region"
          aria-label="Guided demo workflow"
          className="mb-4 rounded-xl border border-blue-500/30 bg-blue-50/70 p-3.5 text-sm text-[var(--foreground)] dark:bg-blue-950/25"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center rounded-md bg-[var(--primary)] px-2 py-0.5 text-xs font-semibold text-white">
                Guided Demo · Sample Data Only
              </span>
              <span className="ml-2 text-xs text-[var(--muted-foreground)]">
                Isolated client-side workspace — never touches real user accounts or backend data.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveSection("workbench")}
                className={`rounded-md border px-2.5 py-1 font-medium transition ${
                  demoState.steps.scan
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]"
                }`}
              >
                {demoState.steps.scan ? "✓ " : "1. "}Scan
              </button>
              <button
                type="button"
                onClick={() => setActiveSection("review")}
                className={`rounded-md border px-2.5 py-1 font-medium transition ${
                  demoState.steps.review
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]"
                }`}
              >
                {demoState.steps.review ? "✓ " : "2. "}Review Diff
              </button>
              <button
                type="button"
                onClick={() => setActiveSection("review")}
                className={`rounded-md border px-2.5 py-1 font-medium transition ${
                  demoState.steps.approve
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]"
                }`}
              >
                {demoState.steps.approve ? "✓ " : "3. "}Approve Patch
              </button>
              <button
                type="button"
                onClick={handleExportActive}
                className={`rounded-md border px-2.5 py-1 font-medium transition ${
                  demoState.steps.export
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-blue-600/40 bg-blue-600/10 text-blue-700 hover:bg-blue-600/20 dark:text-blue-300"
                }`}
              >
                {demoState.steps.export ? "✓ " : "4. "}Export
              </button>
            </div>
          </div>
        </div>
      )}

      {isSignalView && (
        <SignalSiftWorkspace
          mode={activeSection}
          overview={effectiveOverview}
          isAuthenticated={Boolean(user || demoMode)}
          demoMode={demoMode}
          loadingWorkspace={!demoMode && loadingWorkspace}
          workspaceError={!demoMode ? workspaceError : null}
          loadingAlertId={loadingId}
          savingDecisionId={savingDecisionId}
          seedingSamples={seedingSamples}
          launchingSample={launchingSandbox}
          onSelectView={(v) => setActiveSection(v)}
          onSelectScan={(scanId) => void handleSelectScan(scanId)}
          onRetryWorkspace={() => loadWorkspaceData(activeScan?.scan_id).then(() => undefined)}
          onGenerateAndValidate={(alertId) => {
            if (demoMode) {
              setDemoState((prev) => ({ ...prev, steps: { ...prev.steps, review: true } }));
            }
            return handleFixWithAI(alertId, false);
          }}
          onDecision={(alertId, patchId, decision) => handleDecision(alertId, decision, patchId)}
          onSeedSamples={handleSeedSamples}
          onLaunchSample={handleLaunchSandbox}
          onExportActive={handleExportActive}
        />
      )}

      {!isSignalView && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 text-[var(--foreground)]">
          {activeSection === "workbench" && (
            <WorkbenchIDE
              scan={effectiveActiveScan}
              queue={effectiveQueue}
              patchesByAlert={effectivePatchesByAlert}
              comparison={effectiveComparison}
              samples={effectiveSamples}
              scanning={scanning || (!demoMode && loadingWorkspace)}
              fixingAll={fixingAll}
              loadingId={loadingId}
              savingDecisionId={savingDecisionId}
              loadError={!demoMode ? workspaceError : null}
              onRetryLoad={() => loadWorkspaceData(activeScan?.scan_id).then(() => undefined)}
              onUploadFile={handleUploadFile}
              onScanSnippet={handleScanSnippet}
              onFixWithAI={handleFixWithAI}
              onFixAll={handleFixAll}
              onDecision={(alertId, decision) => handleDecision(alertId, decision)}
              onCustomPatch={handleCustomPatch}
              onDeleteScan={() =>
                effectiveActiveScan ? handleDeleteScan(effectiveActiveScan.scan_id) : Promise.resolve()
              }
              onExportActive={handleExportActive}
            />
          )}

          {activeSection === "history" && (
            <ScanHistoryPanel
              scans={effectiveScans}
              activeScanId={effectiveActiveScan?.scan_id}
              onSelectScan={handleSelectScan}
              onDeleteScan={handleDeleteScan}
            />
          )}

          {activeSection === "console" && (
            <AuditConsole
              logs={effectiveAuditLogs}
              onRefresh={
                demoMode
                  ? async () => {
                      pushToast("Demo logs synced", "Showing client-side demo audit trail.", "info");
                    }
                  : refreshTelemetry
              }
            />
          )}

          {activeSection === "settings" && user && (
            <SettingsView user={user} onUserUpdated={setUser} />
          )}
        </div>
      )}
    </AppShell>
  );
}
