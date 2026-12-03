export function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseUtcDate(iso?: string | null): Date | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const parsed = new Date(hasTz ? trimmed : `${trimmed}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatIndiaTime(iso?: string | null): string {
  const date = parseUtcDate(iso);
  if (!date) return "--:--";
  const timeStr = date.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return `${timeStr} IST`;
}

export function formatIndiaDateTime(iso?: string | null): string {
  const date = parseUtcDate(iso);
  if (!date) return "--";
  return `${date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })} IST`;
}

/**
 * Computes changed line indices between original and updated source arrays using LCS.
 */
export function getChangedLineIndices(originalLines: string[], updatedLines: string[]) {
  const original = new Set<number>();
  const updated = new Set<number>();
  const m = originalLines.length;
  const n = updatedLines.length;

  // Trim matching prefix/suffix first to keep DP compact
  let start = 0;
  while (start < m && start < n && originalLines[start] === updatedLines[start]) start++;
  let endM = m - 1;
  let endN = n - 1;
  while (endM >= start && endN >= start && originalLines[endM] === updatedLines[endN]) {
    endM--;
    endN--;
  }

  const subM = endM - start + 1;
  const subN = endN - start + 1;
  if (subM <= 0 && subN <= 0) return { original, updated };

  const dp: number[][] = Array.from({ length: subM + 1 }, () => Array(subN + 1).fill(0));
  for (let i = subM - 1; i >= 0; i--) {
    for (let j = subN - 1; j >= 0; j--) {
      dp[i][j] =
        originalLines[start + i] === updatedLines[start + j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  let i = 0;
  let j = 0;
  while (i < subM && j < subN) {
    if (originalLines[start + i] === updatedLines[start + j]) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      original.add(start + i++);
    } else {
      updated.add(start + j++);
    }
  }
  while (i < subM) original.add(start + i++);
  while (j < subN) updated.add(start + j++);

  return { original, updated };
}

export type FindingLifecycleStatus = "open" | "suggested" | "approved" | "applied" | "rejected";

export function isSyntaxVerified(lintResult?: string | null): boolean {
  const norm = (lintResult || "").trim().toUpperCase();
  return norm === "PASS" || norm === "OK" || norm.startsWith("PASS:");
}

export function isSyntaxPending(lintResult?: string | null): boolean {
  const norm = (lintResult || "").trim().toUpperCase();
  return !norm || norm === "PENDING" || norm === "UNCHECKED" || norm.includes("PENDING");
}

export function getFindingStatus(patch?: { status?: string | null; diff?: string | null; lint_result?: string | null } | null): FindingLifecycleStatus {
  if (!patch) return "open";
  const raw = (patch.status || "").trim();
  if (raw === "Rejected_By_Human" || raw === "rejected") return "rejected";
  if (raw === "Approved_By_Human" || raw === "applied") {
    return isSyntaxVerified(patch.lint_result) ? "applied" : "approved";
  }
  if (raw === "approved") return "approved";
  if ((patch.diff || "").trim().length > 0 && (raw === "Validated_Ready_For_Review" || raw === "Pending_Validation" || raw === "Validation_Failed" || raw === "suggested")) {
    return "suggested";
  }
  return "open";
}

export function formatFindingStatusLabel(status: FindingLifecycleStatus): string {
  switch (status) {
    case "open":
      return "Open";
    case "suggested":
      return "Suggested";
    case "approved":
      return "Approved";
    case "applied":
      return "Applied";
    case "rejected":
      return "Rejected";
  }
}

const PLAIN_RULE_NAMES: Record<string, string> = {
  HARDCODED_CREDENTIAL: "Hardcoded secret or credential",
  SQL_INJECTION_FORMAT: "Unsafe SQL query construction",
  COMMAND_INJECTION_EXEC: "Unsafe OS command execution",
  CODE_INJECTION_EVAL: "Unsafe dynamic code execution",
  REFLECTED_XSS_HTML: "Cross-site scripting (XSS)",
  PATH_TRAVERSAL_FS: "Unsafe file path",
  WEAK_HASH_CRYPTO: "Weak cryptographic hash",
  WEAK_PRNG_SECURITY: "Predictable random generator",
  TIMING_UNSAFE_COMPARE: "Timing-unsafe secret comparison",
  JWT_UNVERIFIED_DECODE: "Unverified JWT signature check",
  INSECURE_DESERIALIZATION: "Unsafe object deserialization",
  XXE_UNSAFE_XML: "Unsafe XML entity parsing",
  INSECURE_TEMPFILE_MKTEMP: "Insecure temporary file creation",
  ASSERT_SECURITY_CHECK: "Security check using assert",
  MASS_ASSIGNMENT_SETATTR: "Unfiltered object attribute assignment",
  BIND_ALL_INTERFACES: "Server bound to all network interfaces",
  TLS_VERIFICATION_DISABLED: "Disabled TLS certificate check",
};

export function formatRuleTitle(ruleId?: string | null, fallbackDescription?: string | null): string {
  const key = (ruleId || "").trim();
  if (!key) return fallbackDescription || "Security finding";
  if (PLAIN_RULE_NAMES[key]) return PLAIN_RULE_NAMES[key];
  if (key.includes(" ")) return key;
  return key
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatPatchSourceLabel(generationMethod?: string | null): string {
  const m = (generationMethod || "").trim();
  if (m === "Google_Gemini_AI") return "AI-generated (Gemini)";
  if (m === "Trained_Custom_Model") return "Local rule template";
  if (m === "Analyst_Custom_Edit") return "Custom manual edit";
  if (m === "Sample_Preview") return "Rule-based demo fix";
  return "Rule-based fallback fix";
}

export function formatUniqueScanLabel(scan: {
  scan_id: number;
  filename: string;
  file_hash?: string | null;
  created_at?: string | null;
}, duplicateFilenames: Set<string>): string {
  if (!duplicateFilenames.has(scan.filename)) return scan.filename;
  const shortHash = scan.file_hash ? scan.file_hash.slice(0, 6) : null;
  const time = formatIndiaTime(scan.created_at);
  return `${scan.filename} · #${scan.scan_id}${shortHash ? ` (${shortHash})` : time !== "--:--" ? ` (${time})` : ""}`;
}

export type ParsedDiffLine = {
  type: "removed" | "added" | "context";
  oldLine: number | null;
  newLine: number | null;
  text: string;
};

export function parseDiffLines(diff?: string | null, startLine = 1): ParsedDiffLine[] {
  if (!diff) return [];
  const raw = diff.split(/\r?\n/);
  let oldLn = Math.max(1, startLine);
  let newLn = Math.max(1, startLine);
  const out: ParsedDiffLine[] = [];

  for (const line of raw) {
    if (line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("@@")) {
      continue;
    }
    if (line.startsWith("-")) {
      out.push({ type: "removed", oldLine: oldLn++, newLine: null, text: line.slice(1).trimStart() });
    } else if (line.startsWith("+")) {
      out.push({ type: "added", oldLine: null, newLine: newLn++, text: line.slice(1).trimStart() });
    } else {
      out.push({
        type: "context",
        oldLine: oldLn++,
        newLine: newLn++,
        text: line.startsWith(" ") ? line.slice(1) : line,
      });
    }
  }
  return out;
}

export function deriveFindingSummary(
  findings: Array<{
    is_duplicate?: boolean;
    cluster_status?: string | null;
    duplicates_count?: number;
    duplicate_count?: number;
    severity?: string | null;
    patch?: { status?: string | null; diff?: string | null; lint_result?: string | null } | null;
  }>,
  repositoriesCount: number
) {
  let groupedFindings = 0;
  let totalAlerts = 0;
  let openCount = 0;
  let suggestedCount = 0;
  let approvedCount = 0;
  let appliedCount = 0;
  let rejectedCount = 0;
  const severity = { critical: 0, high: 0, medium: 0, low: 0 };

  for (const f of findings) {
    const isGroupedChild = Boolean(f.is_duplicate) || f.cluster_status === "Clustered_Sibling";
    if (!isGroupedChild) groupedFindings += 1;

    const childCount = f.duplicates_count ?? f.duplicate_count ?? 0;
    totalAlerts += isGroupedChild ? 1 : 1 + Math.max(0, childCount);

    const sev = (f.severity || "MEDIUM").toUpperCase();
    if (sev === "CRITICAL") severity.critical += 1;
    else if (sev === "HIGH") severity.high += 1;
    else if (sev === "LOW") severity.low += 1;
    else severity.medium += 1;

    const st = getFindingStatus(f.patch);
    if (st === "open") openCount += 1;
    else if (st === "suggested") suggestedCount += 1;
    else if (st === "approved") approvedCount += 1;
    else if (st === "applied") appliedCount += 1;
    else if (st === "rejected") rejectedCount += 1;
  }

  // If clustered sibling records are also returned inside `findings`, keep totalAlerts coherent:
  const totalFromArray = findings.length;
  const effectiveTotalAlerts = Math.max(totalAlerts, totalFromArray);
  const duplicatesGrouped = Math.max(0, effectiveTotalAlerts - groupedFindings);

  return {
    totalAlerts: effectiveTotalAlerts,
    groupedFindings,
    duplicatesGrouped,
    openCount,
    suggestedCount,
    approvedCount,
    appliedCount,
    rejectedCount,
    waitingForReview: openCount + suggestedCount + approvedCount,
    repositoriesCount,
    severity,
  };
}
