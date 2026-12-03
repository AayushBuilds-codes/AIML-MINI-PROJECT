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
