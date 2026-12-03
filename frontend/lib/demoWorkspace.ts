import type {
  AuditLogItem,
  FileComparison,
  PatchResult,
  QueueItem,
  SampleFile,
  ScanSummary,
  WorkspaceFinding,
  WorkspaceOverviewResponse,
  WorkspaceRepository,
} from "./types";

export const DEMO_SAMPLE_FILES: SampleFile[] = [
  {
    filename: "auth_service.py",
    title: "Python Auth & SQL Demo",
    language: "Python",
    line_count: 8,
    code: [
      "import os",
      "import sqlite3",
      "",
      'API_KEY = "sk_live_demo_secret_98765"',
      "def find_user(conn, username):",
      '    query = f"SELECT * FROM users WHERE username = \'{username}\'"',
      "    return conn.execute(query).fetchall()",
      'def audit_user(conn, actor): return conn.execute("SELECT * FROM logs WHERE actor = \'" + actor + "\'")',
    ].join("\n"),
  },
  {
    filename: "payment-gateway-service.js",
    title: "Node.js Payment Gateway Demo",
    language: "JavaScript",
    line_count: 6,
    code: [
      "const crypto = require('crypto');",
      "const path = require('path');",
      "const fs = require('fs');",
      "function hashToken(v) { return crypto.createHash('md5').update(v).digest('hex'); }",
      "function readReceipt(req) { return fs.readFileSync(`/var/receipts/${req.query.file}`, 'utf8'); }",
    ].join("\n"),
  },
];

export type DemoState = {
  scans: ScanSummary[];
  activeScanId: number;
  sourceByScan: Record<number, { original: string; fixed: string }>;
  findings: WorkspaceFinding[];
  logs: AuditLogItem[];
  steps: {
    scan: boolean;
    review: boolean;
    approve: boolean;
    export: boolean;
  };
};

export function createInitialDemoState(): DemoState {
  const nowIso = new Date().toISOString();
  const authSample = DEMO_SAMPLE_FILES[0];
  const paySample = DEMO_SAMPLE_FILES[1];

  const scans: ScanSummary[] = [
    {
      scan_id: 9001,
      filename: authSample.filename,
      language: "Python",
      file_hash: "demo9001auth",
      line_count: authSample.line_count,
      byte_size: authSample.code.length,
      security_score: 52,
      alerts_count: 3,
      fixed_count: 0,
      scanner_used: "Demo SAST",
      cache_hit: false,
      cloud_offloaded: false,
      status: "Demo",
      created_at: nowIso,
    },
    {
      scan_id: 9002,
      filename: paySample.filename,
      language: "JavaScript",
      file_hash: "demo9002pay",
      line_count: paySample.line_count,
      byte_size: paySample.code.length,
      security_score: 79,
      alerts_count: 2,
      fixed_count: 0,
      scanner_used: "Demo SAST",
      cache_hit: false,
      cloud_offloaded: false,
      status: "Demo",
      created_at: nowIso,
    },
  ];

  const findings: WorkspaceFinding[] = [
    {
      alert_id: 9101,
      scan_id: 9001,
      finding_code: "DEMO-01",
      scanner: "Demo SAST",
      rule_id: "SQL_INJECTION_FORMAT",
      cwe: "CWE-89",
      repository: authSample.filename,
      file_path: authSample.filename,
      language: "Python",
      line: 6,
      severity: "CRITICAL",
      confidence: "HIGH",
      description: "SQL query built via string formatting allows SQL injection.",
      code_snippet: 'query = f"SELECT * FROM users WHERE username = \'{username}\'"',
      priority_score: 20.8,
      duplicate_count: 1,
      duplicates_count: 1,
      is_duplicate: false,
      cluster_status: "Primary_Vector",
      rationale: "1 similar SQL string pattern grouped from auth_service.py.",
      created_at: nowIso,
      patch: {
        patch_id: 9201,
        diff: '- query = f"SELECT * FROM users WHERE username = \'{username}\'"\n+ query = ("SELECT * FROM users WHERE username = ?", (username,))',
        status: "Validated_Ready_For_Review",
        generation_method: "Aura_Security_Engine",
        explanation: "Parameterize the SQLite query with a ? placeholder and bound tuple.",
        lint_result: "PASS",
      },
    },
    {
      alert_id: 9102,
      scan_id: 9001,
      finding_code: "DEMO-02",
      scanner: "Demo SAST",
      rule_id: "HARDCODED_CREDENTIAL",
      cwe: "CWE-798",
      repository: authSample.filename,
      file_path: authSample.filename,
      language: "Python",
      line: 4,
      severity: "HIGH",
      confidence: "HIGH",
      description: "Hardcoded secret token committed in source code.",
      code_snippet: 'API_KEY = "sk_live_demo_secret_98765"',
      priority_score: 14.5,
      duplicate_count: 0,
      duplicates_count: 0,
      is_duplicate: false,
      cluster_status: "Primary_Vector",
      rationale: "Credential literal detected outside environment lookup.",
      created_at: nowIso,
      patch: {
        patch_id: 9202,
        diff: '- API_KEY = "sk_live_demo_secret_98765"\n+ API_KEY = os.getenv("API_KEY", "")',
        status: "Validated_Ready_For_Review",
        generation_method: "Aura_Security_Engine",
        explanation: "Load the API secret from an environment variable instead of hardcoding it.",
        lint_result: "PASS",
      },
    },
    {
      alert_id: 9103,
      scan_id: 9001,
      finding_code: "DEMO-03",
      scanner: "Demo SAST",
      rule_id: "SQL_INJECTION_FORMAT",
      cwe: "CWE-89",
      repository: authSample.filename,
      file_path: authSample.filename,
      language: "Python",
      line: 8,
      severity: "CRITICAL",
      confidence: "HIGH",
      description: "Concatenated SQL query allows arbitrary query manipulation.",
      code_snippet: 'return conn.execute("SELECT * FROM logs WHERE actor = \'" + actor + "\'")',
      priority_score: 19.6,
      duplicate_count: 0,
      duplicates_count: 0,
      is_duplicate: true,
      cluster_status: "Clustered_Sibling",
      rationale: "Grouped with DEMO-01 (SQL injection pattern).",
      created_at: nowIso,
      patch: {
        patch_id: 9203,
        diff: '- return conn.execute("SELECT * FROM logs WHERE actor = \'" + actor + "\'")\n+ return conn.execute("SELECT * FROM logs WHERE actor = ?", (actor,))',
        status: "Validated_Ready_For_Review",
        generation_method: "Aura_Security_Engine",
        explanation: "Use bound SQL parameters instead of string concatenation.",
        lint_result: "PASS",
      },
    },
    {
      alert_id: 9104,
      scan_id: 9002,
      finding_code: "DEMO-04",
      scanner: "Demo SAST",
      rule_id: "PATH_TRAVERSAL_FS",
      cwe: "CWE-22",
      repository: paySample.filename,
      file_path: paySample.filename,
      language: "JavaScript",
      line: 5,
      severity: "HIGH",
      confidence: "HIGH",
      description: "Unsanitized request parameter used in filesystem path.",
      code_snippet: "return fs.readFileSync(`/var/receipts/${req.query.file}`, 'utf8');",
      priority_score: 14.0,
      duplicate_count: 0,
      duplicates_count: 0,
      is_duplicate: false,
      cluster_status: "Primary_Vector",
      rationale: "Direct interpolation of req.query into fs.readFileSync.",
      created_at: nowIso,
      patch: {
        patch_id: 9204,
        diff: "- return fs.readFileSync(`/var/receipts/${req.query.file}`, 'utf8');\n+ return fs.readFileSync(path.resolve('/var/receipts', path.basename(String(req.query.file || ''))), 'utf8');",
        status: "Validated_Ready_For_Review",
        generation_method: "Aura_Security_Engine",
        explanation: "Strip directory segments with path.basename() before resolving.",
        lint_result: "PASS",
      },
    },
    {
      alert_id: 9105,
      scan_id: 9002,
      finding_code: "DEMO-05",
      scanner: "Demo SAST",
      rule_id: "WEAK_HASH_CRYPTO",
      cwe: "CWE-327",
      repository: paySample.filename,
      file_path: paySample.filename,
      language: "JavaScript",
      line: 4,
      severity: "MEDIUM",
      confidence: "HIGH",
      description: "MD5 is cryptographically broken; replace with SHA-256.",
      code_snippet: "return crypto.createHash('md5').update(v).digest('hex');",
      priority_score: 7.2,
      duplicate_count: 0,
      duplicates_count: 0,
      is_duplicate: false,
      cluster_status: "Primary_Vector",
      rationale: "MD5 hash primitive detected.",
      created_at: nowIso,
      patch: {
        patch_id: 9205,
        diff: "- return crypto.createHash('md5').update(v).digest('hex');\n+ return crypto.createHash('sha256').update(v).digest('hex');",
        status: "Validated_Ready_For_Review",
        generation_method: "Aura_Security_Engine",
        explanation: "Upgrade MD5 digest call to SHA-256.",
        lint_result: "PASS",
      },
    },
  ];

  return {
    scans,
    activeScanId: 9001,
    sourceByScan: {
      9001: { original: authSample.code, fixed: authSample.code },
      9002: { original: paySample.code, fixed: paySample.code },
    },
    findings,
    logs: [
      {
        log_id: 1,
        scan_id: 9001,
        action: "DEMO_LOADED",
        category: "DEMO",
        details: "Loaded isolated client-side sample repositories (auth_service.py, payment-gateway-service.js).",
        created_at: nowIso,
      },
    ],
    steps: {
      scan: true,
      review: false,
      approve: false,
      export: false,
    },
  };
}

export function scanCodeInDemo(state: DemoState, filename: string, code: string): { nextState: DemoState; newScanId: number; alertsFound: number } {
  const cleanName = filename.split(/[/\\]/).pop() || "demo_snippet.py";
  const ext = cleanName.split(".").pop()?.toLowerCase() || "";
  const language =
    ext === "js" || ext === "jsx" ? "JavaScript" : ext === "ts" || ext === "tsx" ? "TypeScript" : "Python";
  const newScanId = Math.max(9000, ...state.scans.map((s) => s.scan_id)) + 1;
  const maxAlertId = Math.max(9100, ...state.findings.map((f) => f.alert_id));
  const maxPatchId = Math.max(9200, ...state.findings.map((f) => f.patch?.patch_id || 9200));
  const nowIso = new Date().toISOString();

  const lines = code.split(/\r?\n/);
  const rules: Array<{
    test: RegExp;
    rule_id: string;
    cwe: string;
    severity: "CRITICAL" | "HIGH" | "MEDIUM";
    score: number;
    desc: string;
    fix: (line: string) => { replaced: string; explanation: string };
  }> = [
    {
      test: /(SELECT|INSERT|UPDATE|DELETE).*(\{[^}]+\}|\+\s*[A-Za-z_])/i,
      rule_id: "SQL_INJECTION_FORMAT",
      cwe: "CWE-89",
      severity: "CRITICAL",
      score: 20.8,
      desc: "Dynamic SQL query string can allow SQL injection.",
      fix: (l) => ({
        replaced: l.replace(/f(["'])(.*)\{([^}]+)\}(.*)\1/, '("$2?$4", ($3,))'),
        explanation: "Parameterize query with bound placeholders.",
      }),
    },
    {
      test: /(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{4,}['"]/i,
      rule_id: "HARDCODED_CREDENTIAL",
      cwe: "CWE-798",
      severity: "HIGH",
      score: 14.5,
      desc: "Hardcoded credential or API key found in source code.",
      fix: (l) => ({
        replaced: l.replace(/(['"][^'"]{4,}['"])/, 'os.getenv("APP_SECRET", "")'),
        explanation: "Read credential from environment variable.",
      }),
    },
    {
      test: /\b(eval|os\.system)\s*\(/,
      rule_id: "COMMAND_INJECTION_EXEC",
      cwe: "CWE-78",
      severity: "CRITICAL",
      score: 21.2,
      desc: "Dangerous execution primitive may run untrusted commands or code.",
      fix: (l) => ({
        replaced: l.replace(/\beval\(/, "ast.literal_eval("),
        explanation: "Replace unsafe dynamic evaluation with literal parsing or argument arrays.",
      }),
    },
    {
      test: /(createHash\(['"](md5|sha1)['"]\)|hashlib\.(md5|sha1)\()/,
      rule_id: "WEAK_HASH_CRYPTO",
      cwe: "CWE-327",
      severity: "MEDIUM",
      score: 7.2,
      desc: "Deprecated MD5/SHA-1 hash algorithm.",
      fix: (l) => ({
        replaced: l.replace(/md5|sha1/gi, "sha256"),
        explanation: "Upgrade weak hash algorithm to SHA-256.",
      }),
    },
  ];

  const found: WorkspaceFinding[] = [];
  let aId = maxAlertId;
  let pId = maxPatchId;

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("//")) return;
    for (const r of rules) {
      if (r.test.test(rawLine)) {
        aId += 1;
        pId += 1;
        const { replaced, explanation } = r.fix(rawLine);
        const changed = replaced !== rawLine;
        found.push({
          alert_id: aId,
          scan_id: newScanId,
          finding_code: `DEMO-${aId - 9100}`,
          scanner: "Demo SAST",
          rule_id: r.rule_id,
          cwe: r.cwe,
          repository: cleanName,
          file_path: cleanName,
          language,
          line: idx + 1,
          severity: r.severity,
          confidence: "HIGH",
          description: r.desc,
          code_snippet: trimmed.slice(0, 200),
          priority_score: r.score,
          duplicate_count: 0,
          duplicates_count: 0,
          is_duplicate: false,
          cluster_status: "Primary_Vector",
          rationale: "Matched client-side Demo SAST pattern.",
          created_at: nowIso,
          patch: changed
            ? {
                patch_id: pId,
                diff: `- ${rawLine}\n+ ${replaced}`,
                status: "Validated_Ready_For_Review",
                generation_method: "Aura_Security_Engine",
                explanation,
                lint_result: "PASS",
              }
            : null,
        });
        break;
      }
    }
  });

  const scan: ScanSummary = {
    scan_id: newScanId,
    filename: cleanName,
    language,
    file_hash: `demo${newScanId}`,
    line_count: lines.length,
    byte_size: code.length,
    security_score: Math.max(20, 100 - found.length * 16),
    alerts_count: found.length,
    fixed_count: 0,
    scanner_used: "Demo SAST",
    cache_hit: false,
    cloud_offloaded: false,
    status: "Demo",
    created_at: nowIso,
  };

  return {
    newScanId,
    alertsFound: found.length,
    nextState: {
      ...state,
      scans: [scan, ...state.scans],
      activeScanId: newScanId,
      sourceByScan: {
        ...state.sourceByScan,
        [newScanId]: { original: code, fixed: code },
      },
      findings: [...found, ...state.findings],
      logs: [
        {
          log_id: Date.now(),
          scan_id: newScanId,
          action: "DEMO_SCAN_COMPLETED",
          category: "DEMO",
          details: `Scanned ${cleanName} (${found.length} demo alerts, client-side only).`,
          created_at: nowIso,
        },
        ...state.logs,
      ],
      steps: { ...state.steps, scan: true },
    },
  };
}

export function deriveDemoViews(state: DemoState): {
  overview: WorkspaceOverviewResponse;
  activeScan: ScanSummary | null;
  queue: QueueItem[];
  patchesByAlert: Record<number, PatchResult>;
  comparison: FileComparison | null;
} {
  const activeScan =
    state.scans.find((s) => s.scan_id === state.activeScanId) || state.scans[0] || null;
  const dupes = state.findings.filter((f) => f.is_duplicate).length;
  const ready = state.findings.filter(
    (f) => f.patch && (f.patch.status === "Validated_Ready_For_Review" || f.patch.status === "Approved_By_Human")
  ).length;
  const approved = state.findings.filter((f) => f.patch?.status === "Approved_By_Human").length;
  const waiting = state.findings.filter(
    (f) => !f.patch || (f.patch.status !== "Approved_By_Human" && f.patch.status !== "Rejected_By_Human")
  ).length;

  const repositories: WorkspaceRepository[] = state.scans.map((s) => ({
    scan_id: s.scan_id,
    filename: s.filename,
    language: s.language,
    alerts_count: s.alerts_count,
    fixed_count: s.fixed_count,
    security_score: s.security_score,
    updated_at: s.created_at,
  }));

  const overview: WorkspaceOverviewResponse = {
    status: "success",
    summary: {
      prioritized_findings: Math.max(0, state.findings.length - dupes),
      total_signals: state.findings.length,
      duplicates_grouped: dupes,
      patches_ready: ready,
      waiting_for_review: waiting,
      approved_count: approved,
      repositories_count: state.scans.length,
      security_score: activeScan?.security_score ?? 100,
    },
    repositories,
    findings: state.findings,
  };

  const scanFindings = activeScan
    ? state.findings.filter((f) => f.scan_id === activeScan.scan_id)
    : [];

  const queue: QueueItem[] = scanFindings.map((f) => ({
    alert_id: f.alert_id,
    scanner: f.scanner,
    rule_id: f.rule_id,
    cwe: f.cwe,
    line: f.line,
    language: f.language,
    severity: f.severity,
    confidence: f.confidence,
    priority_score: f.priority_score,
    description: f.description,
    code_snippet: f.code_snippet ?? null,
    rationale: f.rationale ?? null,
    cluster_status: f.cluster_status || "Unique",
    patch: f.patch,
  }));

  const patchesByAlert: Record<number, PatchResult> = Object.fromEntries(
    queue.filter((q) => q.patch).map((q) => [q.alert_id, q.patch as PatchResult])
  );

  const buffers = activeScan ? state.sourceByScan[activeScan.scan_id] : undefined;
  const comparison: FileComparison | null = activeScan
    ? {
        scan_id: activeScan.scan_id,
        filename: activeScan.filename,
        original_code: buffers?.original || "",
        fixed_code: buffers?.fixed || buffers?.original || "",
        language: activeScan.language,
      }
    : null;

  return { overview, activeScan, queue, patchesByAlert, comparison };
}

export function triggerClientDownload(filename: string, content: string, mime = "text/plain") {
  if (typeof window === "undefined") return;
  const blob = new Blob([content], { type: mime });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}
