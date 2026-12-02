import * as path from "path";
import * as vscode from "vscode";

interface ScanAlert {
  alert_id: number;
  rule_id: string;
  cwe: string;
  line: number;
  severity: string;
  description: string;
  code_snippet?: string;
}

interface SnippetScanResponse {
  status: string;
  scan_id: number;
  filename: string;
  security_score: number;
  alerts_found: number;
}

interface QueueResponse {
  status: string;
  scan: {
    scan_id: number;
    filename: string;
    security_score: number;
    alerts_count: number;
  };
  queue: ScanAlert[];
}

interface CompareResponse {
  scan_id?: number;
  filename: string;
  original_code: string;
  fixed_code: string;
  language?: string;
}

class MemoryTextProvider implements vscode.TextDocumentContentProvider {
  private readonly store = new Map<string, string>();
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;

  setContent(uri: vscode.Uri, content: string): void {
    this.store.set(uri.toString(), content);
    this.emitter.fire(uri);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.store.get(uri.toString()) ?? "";
  }
}

const MEM_SCHEME = "devsecops-diff";
let lastScanId: number | undefined;
let lastFilename = "source.py";

function getConfig() {
  const cfg = vscode.workspace.getConfiguration("devsecops");
  return {
    apiBaseUrl: (cfg.get<string>("apiBaseUrl") || "http://127.0.0.1:8000").replace(/\/+$/, ""),
    webBaseUrl: (cfg.get<string>("webBaseUrl") || "http://127.0.0.1:3000").replace(/\/+$/, ""),
    authToken: (cfg.get<string>("authToken") || "").trim(),
  };
}

async function ensureToken(): Promise<string | undefined> {
  const { authToken } = getConfig();
  if (authToken) {
    return authToken;
  }
  const entered = await vscode.window.showInputBox({
    title: "DevSecOps Authentication Token",
    prompt: "Paste your DevSecOps Bearer token (or click 'VS Code' inside the web app to auto-link)",
    password: true,
    ignoreFocusOut: true,
  });
  if (!entered || !entered.trim()) {
    return undefined;
  }
  await vscode.workspace
    .getConfiguration("devsecops")
    .update("authToken", entered.trim(), vscode.ConfigurationTarget.Global);
  return entered.trim();
}

async function apiRequest<T>(
  endpoint: string,
  method: "GET" | "POST" | "DELETE" = "GET",
  body?: unknown
): Promise<T> {
  const { apiBaseUrl } = getConfig();
  const token = await ensureToken();
  if (!token) {
    throw new Error("DevSecOps auth token is required.");
  }

  const res = await fetch(`${apiBaseUrl}${endpoint}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status}: ${text}`);
  }
  return (await res.json()) as T;
}

function toSeverity(sev: string): vscode.DiagnosticSeverity {
  switch ((sev || "").toUpperCase()) {
    case "CRITICAL":
    case "HIGH":
      return vscode.DiagnosticSeverity.Error;
    case "MEDIUM":
      return vscode.DiagnosticSeverity.Warning;
    default:
      return vscode.DiagnosticSeverity.Information;
  }
}

function publishDiagnostics(
  collection: vscode.DiagnosticCollection,
  uri: vscode.Uri,
  doc: vscode.TextDocument,
  alerts: ScanAlert[]
) {
  const diags: vscode.Diagnostic[] = alerts.map((a) => {
    const lineIdx = Math.max(0, Math.min(doc.lineCount - 1, (a.line || 1) - 1));
    const lineText = doc.lineAt(lineIdx).text;
    const range = new vscode.Range(lineIdx, 0, lineIdx, Math.max(1, lineText.length));
    const d = new vscode.Diagnostic(
      range,
      `[${a.rule_id} · ${a.cwe}] ${a.description || "Security issue detected"}`,
      toSeverity(a.severity)
    );
    d.source = "DevSecOps AI";
    return d;
  });
  collection.set(uri, diags);
}

async function openSideBySideDiff(
  provider: MemoryTextProvider,
  filename: string,
  oldCode: string,
  newCode: string
) {
  const ext = path.extname(filename) || ".txt";
  const base = path.basename(filename, ext);
  const stamp = Date.now();
  const oldUri = vscode.Uri.parse(`${MEM_SCHEME}:/${base}_old_${stamp}${ext}`);
  const newUri = vscode.Uri.parse(`${MEM_SCHEME}:/${base}_new_${stamp}${ext}`);
  provider.setContent(oldUri, oldCode);
  provider.setContent(newUri, newCode);
  await vscode.commands.executeCommand(
    "vscode.diff",
    oldUri,
    newUri,
    `DevSecOps Old vs New: ${filename}`
  );
}

export function activate(context: vscode.ExtensionContext) {
  const diagnostics = vscode.languages.createDiagnosticCollection("devsecops");
  const memProvider = new MemoryTextProvider();
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.text = "$(shield) DevSecOps AI";
  statusBar.tooltip = "Click to scan active file with DevSecOps AI";
  statusBar.command = "devsecops.scanCurrentFile";
  statusBar.show();

  context.subscriptions.push(
    diagnostics,
    statusBar,
    vscode.workspace.registerTextDocumentContentProvider(MEM_SCHEME, memProvider)
  );

  // URI Handler: vscode://devsecops-ai.devsecops-vscode/open?scan_id=...&token=...&api=...
  context.subscriptions.push(
    vscode.window.registerUriHandler({
      async handleUri(uri: vscode.Uri) {
        const params = new URLSearchParams(uri.query);
        const token = params.get("token");
        const api = params.get("api");
        const scanIdRaw = params.get("scan_id");
        const filename = params.get("filename") || "source.py";

        const cfg = vscode.workspace.getConfiguration("devsecops");
        if (token) {
          await cfg.update("authToken", token, vscode.ConfigurationTarget.Global);
        }
        if (api) {
          await cfg.update("apiBaseUrl", api, vscode.ConfigurationTarget.Global);
        }

        if (scanIdRaw) {
          const scanId = Number(scanIdRaw);
          if (!Number.isNaN(scanId)) {
            lastScanId = scanId;
            lastFilename = filename;
            try {
              const cmp = await apiRequest<CompareResponse>(`/files/compare?scan_id=${scanId}`);
              await openSideBySideDiff(
                memProvider,
                cmp.filename || filename,
                cmp.original_code,
                cmp.fixed_code
              );
              vscode.window.showInformationMessage(
                `DevSecOps linked scan #${scanId} (${cmp.filename}).`
              );
              return;
            } catch (err) {
              vscode.window.showErrorMessage(
                err instanceof Error ? err.message : "Failed to load scan from DevSecOps"
              );
            }
          }
        }
        vscode.window.showInformationMessage("DevSecOps VS Code session linked.");
      },
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("devsecops.scanCurrentFile", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage("Open a source file first to scan.");
        return;
      }
      const doc = editor.document;
      const filename = path.basename(doc.fileName) || "snippet.py";
      try {
        statusBar.text = "$(sync~spin) DevSecOps Scanning...";
        const res = await apiRequest<SnippetScanResponse>("/scan/snippet", "POST", {
          filename,
          code: doc.getText(),
        });
        const queueRes = await apiRequest<QueueResponse>(`/alerts/queue?scan_id=${res.scan_id}`);
        lastScanId = res.scan_id;
        lastFilename = res.filename;
        publishDiagnostics(diagnostics, doc.uri, doc, queueRes.queue || []);
        statusBar.text = `$(shield) Score ${res.security_score}/100`;
        vscode.window.showInformationMessage(
          `DevSecOps Scan #${res.scan_id}: ${res.alerts_found} finding(s), Score ${res.security_score}/100.`
        );
      } catch (err) {
        statusBar.text = "$(shield) DevSecOps AI";
        vscode.window.showErrorMessage(err instanceof Error ? err.message : "Scan failed");
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("devsecops.fixCurrentFile", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage("Open a source file first.");
        return;
      }
      const doc = editor.document;
      const filename = path.basename(doc.fileName) || "snippet.py";
      const oldCode = doc.getText();
      try {
        statusBar.text = "$(sync~spin) DevSecOps Patching...";
        const scanRes = await apiRequest<SnippetScanResponse>("/scan/snippet", "POST", {
          filename,
          code: oldCode,
        });
        lastScanId = scanRes.scan_id;
        lastFilename = scanRes.filename;

        await apiRequest(`/patches/fix-all?scan_id=${scanRes.scan_id}`, "POST");
        const cmp = await apiRequest<CompareResponse>(
          `/files/compare?scan_id=${scanRes.scan_id}`
        );

        await openSideBySideDiff(
          memProvider,
          filename,
          cmp.original_code,
          cmp.fixed_code
        );
        const choice = await vscode.window.showInformationMessage(
          `Hardened ${filename}. Apply changes to editor?`,
          "Apply to File",
          "Keep Diff Only"
        );
        if (choice === "Apply to File") {
          const fullRange = new vscode.Range(
            doc.positionAt(0),
            doc.positionAt(doc.getText().length)
          );
          await editor.edit((eb) => eb.replace(fullRange, cmp.fixed_code));
          diagnostics.delete(doc.uri);
        }
        statusBar.text = `$(shield) Hardened`;
      } catch (err) {
        statusBar.text = "$(shield) DevSecOps AI";
        vscode.window.showErrorMessage(err instanceof Error ? err.message : "Auto-fix failed");
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("devsecops.compareOldNew", async () => {
      try {
        let targetScanId = lastScanId;
        const editor = vscode.window.activeTextEditor;
        if (!targetScanId && editor) {
          const scanRes = await apiRequest<SnippetScanResponse>("/scan/snippet", "POST", {
            filename: path.basename(editor.document.fileName) || "snippet.py",
            code: editor.document.getText(),
          });
          targetScanId = scanRes.scan_id;
          lastScanId = targetScanId;
          lastFilename = scanRes.filename;
        }
        if (!targetScanId) {
          vscode.window.showWarningMessage("Run a DevSecOps scan first to compare Old vs New.");
          return;
        }
        const cmp = await apiRequest<CompareResponse>(`/files/compare?scan_id=${targetScanId}`);
        await openSideBySideDiff(
          memProvider,
          cmp.filename || lastFilename,
          cmp.original_code,
          cmp.fixed_code
        );
      } catch (err) {
        vscode.window.showErrorMessage(err instanceof Error ? err.message : "Comparison failed");
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("devsecops.trainModel", async () => {
      const editor = vscode.window.activeTextEditor;
      const selected = editor ? editor.document.getText(editor.selection).trim() : "";
      const language = editor ? editor.document.languageId : "all";

      const ruleName = await vscode.window.showInputBox({
        title: "Train DevSecOps Model (1/5): Rule ID",
        prompt: "Enter a rule identifier (e.g. CUSTOM_UNSAFE_EVAL)",
        value: "CUSTOM_SECURITY_RULE",
        ignoreFocusOut: true,
      });
      if (!ruleName) return;

      const pattern = await vscode.window.showInputBox({
        title: "Train DevSecOps Model (2/5): Vulnerable Pattern",
        prompt: "Regex or exact code snippet to detect",
        value: selected,
        ignoreFocusOut: true,
      });
      if (!pattern) return;

      const replacementCode = await vscode.window.showInputBox({
        title: "Train DevSecOps Model (3/5): Secure Replacement Code",
        prompt: "Enter the hardened replacement line(s)",
        ignoreFocusOut: true,
      });
      if (!replacementCode) return;

      const severity =
        (await vscode.window.showQuickPick(["CRITICAL", "HIGH", "MEDIUM", "LOW"], {
          title: "Train DevSecOps Model (4/5): Severity",
        })) || "HIGH";

      const cwe =
        (await vscode.window.showInputBox({
          title: "Train DevSecOps Model (5/5): CWE ID",
          value: "CWE-20",
          ignoreFocusOut: true,
        })) || "CWE-20";

      try {
        await apiRequest("/model/train", "POST", {
          rule_name: ruleName,
          cwe,
          severity,
          language,
          pattern,
          replacement_code: replacementCode,
          description: `Trained directly from VS Code (${language})`,
        });
        vscode.window.showInformationMessage(
          `Model trained with rule ${ruleName}. Re-scanning active file...`
        );
        if (editor) {
          await vscode.commands.executeCommand("devsecops.scanCurrentFile");
        }
      } catch (err) {
        vscode.window.showErrorMessage(err instanceof Error ? err.message : "Training failed");
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("devsecops.configureConnection", async () => {
      const cfg = vscode.workspace.getConfiguration("devsecops");
      const currentApi = cfg.get<string>("apiBaseUrl") || "http://127.0.0.1:8000";
      const apiUrl = await vscode.window.showInputBox({
        title: "DevSecOps API Base URL",
        value: currentApi,
        ignoreFocusOut: true,
      });
      if (apiUrl) {
        await cfg.update("apiBaseUrl", apiUrl.trim(), vscode.ConfigurationTarget.Global);
      }
      const token = await vscode.window.showInputBox({
        title: "DevSecOps Bearer Token",
        password: true,
        ignoreFocusOut: true,
      });
      if (token) {
        await cfg.update("authToken", token.trim(), vscode.ConfigurationTarget.Global);
      }
      vscode.window.showInformationMessage("DevSecOps VS Code connection updated.");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("devsecops.openDashboard", async () => {
      const { webBaseUrl } = getConfig();
      await vscode.env.openExternal(vscode.Uri.parse(webBaseUrl));
    })
  );
}

export function deactivate() {}
