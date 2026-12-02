"use client";

import { useEffect, useState } from "react";
import {
  BrainCircuit,
  Code2,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import type { CustomSecurityRuleItem } from "@/lib/types";
import { useToast } from "@/components/ToastProvider";

const RULE_TEMPLATES = [
  {
    label: "Unsafe eval() usage",
    rule_name: "CUSTOM_UNSAFE_EVAL",
    cwe: "CWE-95",
    severity: "CRITICAL",
    language: "all",
    pattern: "eval(",
    replacement_code: "JSON.parse(input)  # Replaced unsafe eval() with safe parser",
    description: "Detects dynamic eval() execution and replaces with safe parsing.",
  },
  {
    label: "Insecure HTTP endpoint",
    rule_name: "CUSTOM_INSECURE_HTTP",
    cwe: "CWE-319",
    severity: "HIGH",
    language: "all",
    pattern: "http://",
    replacement_code: "https://",
    description: "Flags plaintext HTTP URLs and enforces HTTPS transport.",
  },
  {
    label: "Weak Math.random token",
    rule_name: "CUSTOM_WEAK_RANDOM_TOKEN",
    cwe: "CWE-338",
    severity: "HIGH",
    language: "javascript",
    pattern: "Math.random()",
    replacement_code: "require('crypto').randomBytes(32).toString('hex')",
    description: "Replaces predictable Math.random() with cryptographically secure random bytes.",
  },
];

export function ModelTrainerPanel() {
  const { pushToast } = useToast();
  const [rules, setRules] = useState<CustomSecurityRuleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [ruleName, setRuleName] = useState("");
  const [cwe, setCwe] = useState("CWE-20");
  const [severity, setSeverity] = useState("HIGH");
  const [language, setLanguage] = useState("all");
  const [pattern, setPattern] = useState("");
  const [replacementCode, setReplacementCode] = useState("");
  const [description, setDescription] = useState("");

  const loadRules = async () => {
    setLoading(true);
    try {
      const res = await api.listModelRules();
      setRules(res.rules || []);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Failed to load trained rules", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    api
      .listModelRules()
      .then((res) => {
        if (active) setRules(res.rules || []);
      })
      .catch((err) => {
        if (active) {
          pushToast(err instanceof Error ? err.message : "Failed to load trained rules", "error");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTrain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim() || !pattern.trim() || !replacementCode.trim()) {
      pushToast("Rule name, pattern, and secure replacement are required.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await api.trainModelRule({
        rule_name: ruleName.trim(),
        cwe: cwe.trim() || "CWE-20",
        severity,
        language,
        pattern,
        replacement_code: replacementCode,
        description: description.trim() || undefined,
      });
      pushToast(`Trained rule ${res.rule.rule_name} — active in scanner & patcher.`, "success");
      setRuleName("");
      setPattern("");
      setReplacementCode("");
      setDescription("");
      await loadRules();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Training failed", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number, name: string) => {
    try {
      await api.deleteModelRule(id);
      setRules((prev) => prev.filter((r) => r.custom_rule_id !== id));
      pushToast(`Removed trained rule ${name}`, "info");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Delete failed", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-5 w-5 text-teal-400" />
            <h2 className="text-lg font-semibold text-white">Dynamic Model Trainer</h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Train custom vulnerability signatures and auto-remediation templates. Trained rules run live on every web scan and VS Code scan.
          </p>
        </div>

        <a
          href={api.getOpenInVsCodeUrl()}
          className="inline-flex items-center gap-1.5 rounded-md border border-teal-500/40 bg-teal-500/10 px-3 py-1.5 text-xs font-medium text-teal-300 transition hover:bg-teal-500/20"
        >
          <Code2 className="h-3.5 w-3.5" />
          Open in VS Code
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {/* Quick Templates */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          Quick presets:
        </span>
        {RULE_TEMPLATES.map((tpl) => (
          <button
            key={tpl.rule_name}
            type="button"
            onClick={() => {
              setRuleName(tpl.rule_name);
              setCwe(tpl.cwe);
              setSeverity(tpl.severity);
              setLanguage(tpl.language);
              setPattern(tpl.pattern);
              setReplacementCode(tpl.replacement_code);
              setDescription(tpl.description);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 transition hover:border-teal-500/50 hover:text-white"
          >
            <Sparkles className="h-3 w-3 text-teal-400" />
            {tpl.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Training Form */}
        <form
          onSubmit={handleTrain}
          className="space-y-3.5 rounded-xl border border-slate-800 bg-slate-950/70 p-4 lg:col-span-5"
        >
          <h3 className="text-sm font-semibold text-white">Train New Rule</h3>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">Rule ID</label>
              <input
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="CUSTOM_UNSAFE_EVAL"
                className="w-full rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white focus:border-teal-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">CWE</label>
              <input
                value={cwe}
                onChange={(e) => setCwe(e.target.value)}
                placeholder="CWE-95"
                className="w-full rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white focus:border-teal-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="w-full rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-teal-400 focus:outline-none"
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-teal-400 focus:outline-none"
              >
                <option value="all">All Languages</option>
                <option value="python">Python</option>
                <option value="javascript">JavaScript</option>
                <option value="typescript">TypeScript</option>
                <option value="java">Java</option>
                <option value="go">Go</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">
              Vulnerable Pattern (regex or literal snippet)
            </label>
            <input
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder="eval\(|pickle\.loads\("
              className="w-full rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 font-mono text-xs text-rose-300 focus:border-teal-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">
              Secure Replacement Code
            </label>
            <textarea
              rows={3}
              value={replacementCode}
              onChange={(e) => setReplacementCode(e.target.value)}
              placeholder="json.loads(payload)"
              className="w-full rounded-md border border-slate-800 bg-slate-900 p-2.5 font-mono text-xs text-emerald-300 focus:border-teal-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">
              Explanation (used in AI Guide &amp; Patch Review)
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain why this pattern is risky and how the fix resolves it."
              className="w-full rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-teal-400 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="aura-btn-primary flex w-full items-center justify-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {saving ? "Training Model..." : "Train Dynamic Model"}
          </button>
        </form>

        {/* Trained Rules List */}
        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              Active Trained Rules ({rules.length})
            </h3>
            <button
              type="button"
              onClick={() => void loadRules()}
              className="inline-flex items-center gap-1 rounded border border-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </button>
          </div>

          {loading ? (
            <p className="py-8 text-center text-xs text-slate-400">Loading trained rules...</p>
          ) : rules.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center">
              <ShieldAlert className="mx-auto mb-2 h-6 w-6 text-slate-500" />
              <p className="text-xs text-slate-400">
                No custom rules trained yet. Add one on the left or train directly from VS Code.
              </p>
            </div>
          ) : (
            <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
              {rules.map((r) => (
                <div
                  key={r.custom_rule_id}
                  className="rounded-lg border border-slate-800 bg-slate-900/70 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-teal-300">
                        {r.rule_name}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        {r.cwe}
                      </span>
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                        {r.severity}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        {r.language}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDelete(r.custom_rule_id, r.rule_name)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                      title="Delete trained rule"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {r.description && (
                    <p className="mt-1.5 text-xs text-slate-400">{r.description}</p>
                  )}

                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded bg-rose-950/30 px-2.5 py-1.5 font-mono text-[11px] text-rose-300">
                      <span className="block text-[9px] uppercase text-rose-400/70">Pattern</span>
                      {r.pattern}
                    </div>
                    <div className="rounded bg-emerald-950/30 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300">
                      <span className="block text-[9px] uppercase text-emerald-400/70">
                        Replacement
                      </span>
                      {r.replacement_code}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
