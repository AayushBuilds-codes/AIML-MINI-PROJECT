"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Shield } from "lucide-react";
import { api, clientCache, getStoredToken } from "@/lib/api";
import type {
  UserProfile,
  QueueItem,
  PatchResult,
  ScanSummary,
  FileComparison,
  CacheStats,
  CloudStats,
  CloudArtifactItem,
  AuditLogItem,
  SampleFile,
  WorkspaceOverviewResponse,
} from "@/lib/types";
import { useToast } from "@/components/ToastProvider";
import { AppShell, type NavSection } from "@/components/AppShell";
import { DevSecOpsLanding } from "@/components/DevSecOpsLanding";
import { SignalSiftWorkspace } from "@/components/SignalSiftWorkspace";
import { WorkbenchIDE } from "@/components/WorkbenchIDE";
import { ModelTrainerPanel } from "@/components/ModelTrainerPanel";
import { CacheAndCloudPanel } from "@/components/CacheAndCloudPanel";
import { ScanHistoryPanel } from "@/components/ScanHistoryPanel";
import { AuditConsole } from "@/components/AuditConsole";
import { SettingsView } from "@/components/SettingsView";

export default function DashboardPage() {
  const router = useRouter();
  const { pushToast } = useToast();

  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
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
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [cloudStats, setCloudStats] = useState<CloudStats | null>(null);
  const [artifacts, setArtifacts] = useState<CloudArtifactItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  const [scanning, setScanning] = useState(false);
  const [fixingAll, setFixingAll] = useState(false);
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [savingDecisionId, setSavingDecisionId] = useState<number | null>(null);

  const refreshTelemetry = useCallback(async () => {
    try {
      const [overviewRes, cacheRes, cloudRes, scansRes, logsRes] = await Promise.all([
        api.getWorkspaceOverview(),
        api.getCacheStats(),
        api.getCloudArtifacts(),
        api.listScans(),
        api.getAuditLogs(40),
      ]);
      setOverview(overviewRes);
      setCacheStats(cacheRes.cache);
      setCloudStats(cloudRes.stats);
      setArtifacts(cloudRes.artifacts);
      setScans(scansRes.scans);
      setAuditLogs(logsRes.logs);
    } catch {
      // ignore transient polling errors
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
      await refreshTelemetry();
    },
    [refreshTelemetry]
  );

  const initAuthenticatedSession = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me.user);
      setCloudStats(me.cloud_stats);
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
    Promise.resolve(getStoredToken()).then((token) => {
      if (!active) return;
      if (!token) {
        setBooting(false);
        return;
      }
      void initAuthenticatedSession();
    });
    return () => {
      active = false;
    };
  }, [initAuthenticatedSession]);

  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => void refreshTelemetry(), 15_000);
    return () => clearInterval(timer);
  }, [user, refreshTelemetry]);

  const handleLaunchSandbox = async () => {
    setLaunchingSandbox(true);
    try {
      const res = await api.loginDemo();
      setUser(res.user);
      await initAuthenticatedSession();
      pushToast("Sample workspace ready", "Connected to live DevSecOps backend.", "success");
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
      await refreshTelemetry();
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
      await refreshTelemetry();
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

  const handleOffloadScan = async () => {
    if (!activeScan) return;
    try {
      const res = await api.offloadScan(activeScan.scan_id);
      setCloudStats(res.cloud);
      await refreshTelemetry();
      pushToast("Offloaded to Cloud Vault", `${res.cloud.compression_savings_pct}% compression savings`, "success");
    } catch (err) {
      pushToast("Offload failed", err instanceof Error ? err.message : "Error", "error");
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
      pushToast("Scan loaded", "Restored from Cache / Cloud Vault.", "success");
    } catch (err) {
      pushToast("Load failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleClearCache = async () => {
    try {
      const res = await api.clearCache();
      setCacheStats(res.cache);
      pushToast("Cache cleared", `Cleared ${res.removed_entries} backend keys.`, "info");
    } catch (err) {
      pushToast("Clear failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleDeleteArtifact = async (artifactId: number) => {
    try {
      await api.deleteCloudArtifact(artifactId);
      await refreshTelemetry();
      pushToast("Artifact deleted", "Removed from account Cloud Vault.", "info");
    } catch (err) {
      pushToast("Delete failed", err instanceof Error ? err.message : "Error", "error");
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
          <Shield className="h-4 w-4 animate-pulse text-[var(--primary)]" />
          Initializing DevSecOps Workspace...
        </div>
      </main>
    );
  }

  if (!user) {
    return <DevSecOpsLanding onLaunchSandbox={handleLaunchSandbox} launching={launchingSandbox} />;
  }

  const fixedCount = queue.filter((q) => patchesByAlert[q.alert_id]?.status === "Approved_By_Human").length;
  const commands = [
    { id: "nav-ov", label: "Go to Security Overview", hint: "Workspace", run: () => setActiveSection("overview") },
    { id: "nav-q", label: "Go to Alert Queue", hint: "Workspace", run: () => setActiveSection("queue") },
    { id: "nav-rev", label: "Go to Patch Review", hint: "Workspace", run: () => setActiveSection("review") },
    { id: "nav-wb", label: "Go to Code Scanner", hint: "Tool", run: () => setActiveSection("workbench") },
    { id: "nav-hist", label: "Go to Scan History", hint: "Tool", run: () => setActiveSection("history") },
    { id: "nav-vault", label: "Go to Cache & Cloud Vault", hint: "Tool", run: () => setActiveSection("vault") },
    { id: "nav-audit", label: "Go to Audit & Telemetry", hint: "Tool", run: () => setActiveSection("console") },
    { id: "nav-set", label: "Go to Settings & Checks", hint: "Config", run: () => setActiveSection("settings") },
    {
      id: "open-ai",
      label: "Open AI Guide & Dynamic Trainer",
      hint: "LLM",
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
          { id: "fix-all", label: "Fix All Vulnerabilities", hint: "AI Patch", run: () => void handleFixAll() },
          { id: "offload", label: "Offload Scan to Cloud Vault", hint: "Cloud", run: () => void handleOffloadScan() },
        ]
      : []),
    ...(user ? [{ id: "purge-cache", label: "Purge Hybrid Cache Memory", hint: "Cache", run: () => void handleClearCache() }] : []),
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
      duplicatesGrouped={overview?.summary.duplicates_grouped ?? 33}
      waitingForReview={overview?.summary.waiting_for_review ?? 4}
      alertsCount={queue.length}
      fixedCount={fixedCount}
      scansCount={scans.length}
      cacheStats={cacheStats}
      cloudStats={cloudStats}
      auditLogs={auditLogs}
      onFixAll={handleFixAll}
      fixingAll={fixingAll}
      onLogout={user ? handleLogout : undefined}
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
              onOffloadScan={handleOffloadScan}
              onDeleteScan={() => (activeScan ? handleDeleteScan(activeScan.scan_id) : Promise.resolve())}
            />
          )}

          {activeSection === "trainer" && <ModelTrainerPanel />}

          {activeSection === "history" && (
            <ScanHistoryPanel
              scans={scans}
              activeScanId={activeScan?.scan_id}
              onSelectScan={handleSelectScan}
              onDeleteScan={handleDeleteScan}
            />
          )}

          {activeSection === "vault" && (
            <CacheAndCloudPanel
              cacheStats={cacheStats}
              cloudStats={cloudStats}
              artifacts={artifacts}
              activeScanId={activeScan?.scan_id}
              clientCacheStats={clientCache.getStats()}
              onClearCache={handleClearCache}
              onOffloadActive={handleOffloadScan}
              onDeleteArtifact={handleDeleteArtifact}
              onRefresh={refreshTelemetry}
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
