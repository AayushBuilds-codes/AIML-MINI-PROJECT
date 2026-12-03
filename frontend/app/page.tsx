"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, getStoredToken } from "@/lib/api";
import { getCurrentFirebaseIdToken } from "@/lib/firebase";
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
import { DevSecOpsLogo } from "@/components/BrandIcons";

export default function DashboardPage() {
  const router = useRouter();
  const { pushToast } = useToast();

  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [showWorkspace, setShowWorkspace] = useState(false);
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
  const [fixingAll, setFixingAll] = useState(false);
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [savingDecisionId, setSavingDecisionId] = useState<number | null>(null);
  const refreshInFlightRef = useRef(false);
  const telemetrySeqRef = useRef(0);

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

      if (qData.scan) {
        const comp = await api.getComparison(qData.scan.scan_id);
        setComparison(comp.filename ? comp : null);
      } else {
        setComparison(null);
      }
      await refreshTelemetry(true);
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
    } finally {
      setBooting(false);
    }
  }, [loadWorkspaceData]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (typeof window !== "undefined" && window.location.search.includes("workspace=1")) {
        setShowWorkspace(true);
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
      if (active) setBooting(false);
    })();
    return () => {
      active = false;
    };
  }, [initAuthenticatedSession]);

  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void refreshTelemetry();
      }
    }, 45_000);
    return () => clearInterval(timer);
  }, [user, refreshTelemetry]);

  const handleLaunchSandbox = async () => {
    setLaunchingSandbox(true);
    try {
      const res = await api.loginDemo();
      setUser(res.user);
      await initAuthenticatedSession();
      setShowWorkspace(true);
      pushToast("Sample workspace ready", "Connected to DevSecOps backend.", "success");
    } catch (err) {
      pushToast("Backend unreachable", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setLaunchingSandbox(false);
    }
  };

  const handleSeedSamples = async () => {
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
      pushToast("Patch ready", `${gen.generation_method || "AI"} · ${val.lint_result}`, "success");
    } catch (err) {
      pushToast("Patch generation failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const handleCustomPatch = async (alertId: number, replacementCode: string) => {
    try {
      const res = await api.applyCustomPatch(alertId, replacementCode);
      setPatchesByAlert((prev) => ({ ...prev, [alertId]: res.patch }));
      await refreshTelemetry(true);
      pushToast("Custom patch saved", `Sandbox: ${res.patch.lint_result}`, "success");
    } catch (err) {
      pushToast("Custom patch error", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleFixAll = async () => {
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
    try {
      await api.deleteScan(scanId);
      await loadWorkspaceData(scanId === activeScan?.scan_id ? undefined : activeScan?.scan_id);
      pushToast("Scan deleted", "Removed scan session and cloud objects.", "info");
    } catch (err) {
      pushToast("Delete failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleSelectScan = async (scanId: number) => {
    try {
      await api.activateScan(scanId);
      await loadWorkspaceData(scanId);
      setActiveSection("workbench");
      pushToast("Scan loaded", "Ready in scanner.", "success");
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

  if (booting) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--background)]">
        <div className="flex items-center gap-2.5 font-mono text-xs text-[var(--muted-foreground)]">
          <DevSecOpsLogo className="h-5 w-5 animate-pulse" />
          Loading...
        </div>
      </main>
    );
  }

  if (!showWorkspace || !user) {
    return (
      <DevSecOpsLanding
        isAuthenticated={Boolean(user)}
        onOpenWorkspace={() => setShowWorkspace(true)}
        onLaunchSandbox={handleLaunchSandbox}
        launching={launchingSandbox}
      />
    );
  }

  const fixedCount = queue.filter((q) => patchesByAlert[q.alert_id]?.status === "Approved_By_Human").length;
  const commands = [
    { id: "nav-ov", label: "Overview", hint: "Workspace", run: () => setActiveSection("overview") },
    { id: "nav-q", label: "Alerts", hint: "Workspace", run: () => setActiveSection("queue") },
    { id: "nav-rev", label: "Patches", hint: "Workspace", run: () => setActiveSection("review") },
    { id: "nav-wb", label: "Scanner", hint: "Tool", run: () => setActiveSection("workbench") },
    { id: "nav-hist", label: "History", hint: "Tool", run: () => setActiveSection("history") },
    { id: "nav-audit", label: "Audit", hint: "Tool", run: () => setActiveSection("console") },
    { id: "nav-set", label: "Settings", hint: "Config", run: () => setActiveSection("settings") },
    {
      id: "open-ai",
      label: "AI Guide",
      hint: "Help",
      run: () => window.dispatchEvent(new CustomEvent("aura:open-assistant")),
    },
    ...samples.map((s) => ({
      id: `sample-${s.filename}`,
      label: `Scan Sample: ${s.filename}`,
      hint: s.language,
      run: () => {
        setActiveSection("workbench");
        void handleScanSnippet(s.filename, s.code);
      },
    })),
    ...(activeScan
      ? [
          { id: "fix-all", label: "Fix All", hint: "Patch", run: () => void handleFixAll() },
        ]
      : []),
  ];

  const isSignalView = activeSection === "overview" || activeSection === "queue" || activeSection === "review";

  return (
    <AppShell
      user={user}
      activeSection={isSignalView || user ? activeSection : "overview"}
      onSectionChange={(sec) => {
        if (!user && sec !== "overview" && sec !== "queue" && sec !== "review") {
          router.push("/login");
          return;
        }
        setActiveSection(sec);
      }}
      activeScan={activeScan}
      repositories={overview?.repositories || []}
      duplicatesGrouped={overview?.summary.duplicates_grouped ?? 0}
      waitingForReview={overview?.summary.waiting_for_review ?? 0}
      alertsCount={queue.length}
      fixedCount={fixedCount}
      scansCount={scans.length}
      auditLogs={auditLogs}
      onFixAll={handleFixAll}
      fixingAll={fixingAll}
      onLogout={user ? handleLogout : undefined}
      onGoHome={() => setShowWorkspace(false)}
      onSelectRepository={(scanId) => void handleSelectScan(scanId)}
      commands={commands}
    >
      {isSignalView && (
        <SignalSiftWorkspace
          mode={activeSection}
          overview={overview}
          isAuthenticated={true}
          loadingAlertId={loadingId}
          savingDecisionId={savingDecisionId}
          seedingSamples={seedingSamples}
          launchingSample={launchingSandbox}
          onSelectView={(v) => setActiveSection(v)}
          onGenerateAndValidate={(alertId) => handleFixWithAI(alertId, false)}
          onDecision={(alertId, patchId, decision) => handleDecision(alertId, decision, patchId)}
          onSeedSamples={handleSeedSamples}
          onLaunchSample={handleLaunchSandbox}
        />
      )}

      {!isSignalView && (
        <div className="dark-workbench rounded-lg border border-[var(--border)] bg-[#0b1120] p-4 text-slate-200">
          {activeSection === "workbench" && (
            <WorkbenchIDE
              scan={activeScan}
              queue={queue}
              patchesByAlert={patchesByAlert}
              comparison={comparison}
              samples={samples}
              scanning={scanning}
              fixingAll={fixingAll}
              loadingId={loadingId}
              savingDecisionId={savingDecisionId}
              onUploadFile={handleUploadFile}
              onScanSnippet={handleScanSnippet}
              onFixWithAI={handleFixWithAI}
              onFixAll={handleFixAll}
              onDecision={(alertId, decision) => handleDecision(alertId, decision)}
              onCustomPatch={handleCustomPatch}
              onDeleteScan={() => (activeScan ? handleDeleteScan(activeScan.scan_id) : Promise.resolve())}
            />
          )}

          {activeSection === "history" && (
            <ScanHistoryPanel
              scans={scans}
              activeScanId={activeScan?.scan_id}
              onSelectScan={handleSelectScan}
              onDeleteScan={handleDeleteScan}
            />
          )}

          {activeSection === "console" && (
            <AuditConsole logs={auditLogs} onRefresh={refreshTelemetry} />
          )}

          {activeSection === "settings" && (
            <SettingsView user={user} onUserUpdated={setUser} />
          )}
        </div>
      )}
    </AppShell>
  );
}
