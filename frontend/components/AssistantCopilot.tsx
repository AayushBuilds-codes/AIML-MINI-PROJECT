"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { X, Send, CheckCircle2, MessageSquare, Compass } from "lucide-react";
import { api } from "@/lib/api";
import type { AssistantMessageItem } from "@/lib/types";
import { DevSecOpsLogo } from "@/components/BrandIcons";

const STARTER_PROMPTS = [
  "Which languages and vulnerabilities do you detect?",
  "How do I compare old and new code?",
  "How do I open my scan in VS Code?",
  "How does Google Sign-In work?",
];

const GUIDE_STEPS = [
  {
    step: "1. Sign in or Try Demo",
    desc: "Sign in with Google or Email/Password, or open the Demo Workspace directly from the home page.",
    prompt: "How does Google Sign-In work?",
  },
  {
    step: "2. Scan Source Code",
    desc: "Upload a file, paste code in the Live Editor, or load a sample in the Scanner.",
    prompt: "Which languages and vulnerabilities do you detect?",
  },
  {
    step: "3. Compare & Apply Patches",
    desc: "Generate a fix, click Compare to inspect Old vs New code side-by-side, and approve.",
    prompt: "How do I compare old and new code?",
  },
  {
    step: "4. Switch to VS Code",
    desc: "Click any VS Code button to open your scan, view inline diagnostics, and compare diffs in VS Code.",
    prompt: "How do I open my scan in VS Code?",
  },
];

function buildLocalFallbackAnswer(question: string): string {
  const q = question.toLowerCase();
  if (q.includes("language") || q.includes("detect") || q.includes("sast") || q.includes("vulnerab")) {
    return (
      "DevSecOps scans Python, JavaScript, TypeScript, Java, Go, PHP, Ruby, C/C++, C#, Rust, SQL, Shell, YAML, and JSON.\n\n" +
      "It detects SQL Injection (CWE-89), Hardcoded Secrets (CWE-798), Command Injection (CWE-78), Code Injection like eval/exec (CWE-95), Path Traversal (CWE-22), XSS (CWE-79), Weak Crypto (CWE-327), and Insecure Deserialization (CWE-502)."
    );
  }
  if (q.includes("compare") || q.includes("diff") || q.includes("patch") || q.includes("fix")) {
    return (
      "Select any finding in Overview, Alerts, or Patches and click 'Generate Patch'. " +
      "Then click 'Compare' for a side-by-side Old vs New diff view, or open 'Split Diff' inside the Scanner before approving."
    );
  }
  if (q.includes("vs code") || q.includes("vscode") || q.includes("extension")) {
    return (
      "Click any 'VS Code' button in the app to launch VS Code directly with your active scan. " +
      "The DevSecOps VS Code extension highlights issues inline, compares Old vs New code with native vscode.diff, and supports dynamic rule training."
    );
  }
  if (q.includes("google") || q.includes("login") || q.includes("sign") || q.includes("account") || q.includes("firebase")) {
    return (
      "DevSecOps uses Firebase Authentication (Email/Password and Google Sign-In). " +
      "Every user's scans, uploaded files, patches, and audit logs are isolated and stored per account in Firebase Firestore."
    );
  }
  return (
    "You can upload or paste source code in the Scanner, review deduplicated findings in Alerts, " +
    "compare Old vs New patches side-by-side, and open any scan directly in VS Code. " +
    "Ask about supported languages, patch comparison, VS Code, or authentication for more details."
  );
}

function getVisitorSession(): string {
  if (typeof window === "undefined") return "public";
  let id = window.localStorage.getItem("aura_visitor_session");
  if (!id) {
    id = "vis_" + Math.random().toString(36).slice(2, 10);
    window.localStorage.setItem("aura_visitor_session", id);
  }
  return id;
}

export function AssistantCopilot() {
  const pathname = usePathname();
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"chat" | "guide">("chat");
  const [messages, setMessages] = useState<AssistantMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const syncHistory = useCallback(async () => {
    try {
      const h = await api.assistantHistory(getVisitorSession());
      if (h.messages && h.messages.length > 0) {
        setMessages(h.messages);
      }
    } catch {
      // Backend offline — local fallback still answers questions
    }
  }, []);

  useEffect(() => {
    const openHandler = () => {
      setOpen(true);
      void syncHistory();
    };
    window.addEventListener("aura:open-assistant", openHandler);
    return () => window.removeEventListener("aura:open-assistant", openHandler);
  }, [syncHistory]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    api
      .assistantHistory(getVisitorSession())
      .then((h) => {
        if (active && h.messages && h.messages.length > 0) {
          setMessages(h.messages);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending]);

  const sendMessage = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || sending) return;
    if (!override) setInput("");

    setMessages((prev) => [...prev, { msg_id: Date.now(), role: "user", content: text }]);
    setSending(true);
    try {
      const res = await api.assistantChat(text, getVisitorSession(), pathname || "/");
      setMessages((prev) => [
        ...prev,
        { msg_id: res.msg_id, role: "assistant", content: res.content, model_used: res.model_used },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { msg_id: Date.now() + 1, role: "assistant", content: buildLocalFallbackAnswer(text) },
      ]);
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        aria-label="Open DevSecOps Assistant"
        onClick={() => setOpen(true)}
        className="aura-btn-primary fixed right-4 bottom-4 z-40 inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold shadow-lg sm:right-5 sm:bottom-5 sm:px-4"
      >
        <DevSecOpsLogo className="h-4 w-4" />
        <span className="hidden sm:inline">DevSecOps Assistant</span>
        <span className="sm:hidden">Assistant</span>
      </button>
    );
  }

  return (
    <aside className="fixed right-4 bottom-4 z-50 flex h-[540px] max-h-[85vh] w-[calc(100vw-2rem)] max-w-[400px] flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--card-foreground)] shadow-2xl">
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--sidebar)] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <DevSecOpsLogo className="h-7 w-7" />
          <h3 className="text-sm font-semibold text-[var(--foreground)]">DevSecOps Assistant</h3>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-md p-1 text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex border-b border-[var(--border)] bg-[var(--muted)] p-1">
        {(
          [
            { id: "chat", label: "Ask", icon: <MessageSquare className="h-3.5 w-3.5" /> },
            { id: "guide", label: "Guide", icon: <Compass className="h-3.5 w-3.5" /> },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
              tab === t.id
                ? "bg-[var(--card)] text-[var(--foreground)] shadow-xs"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {tab === "chat" && (
        <>
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-auto p-3.5 text-xs">
            {messages.length === 0 && (
              <div className="space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] p-3.5">
                <p className="font-medium text-[var(--foreground)]">
                  How can I help with your security scan?
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendMessage(q)}
                      className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-left text-[11px] text-[var(--foreground)] transition hover:border-[var(--primary)]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.msg_id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[90%] rounded-xl px-3.5 py-2.5 leading-relaxed whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : "border border-[var(--border)] bg-[var(--muted)] text-[var(--foreground)]"
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}

            {sending && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-[11px] text-[var(--muted-foreground)]">
                Answering...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex items-center gap-2 border-t border-[var(--border)] bg-[var(--sidebar)] p-3"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about scans, patches, or VS Code..."
              className="flex-1 rounded-lg border border-[var(--input)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="aura-btn-primary rounded-lg p-2 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </>
      )}

      {tab === "guide" && (
        <div className="flex-1 space-y-2.5 overflow-auto p-3.5 text-xs">
          {GUIDE_STEPS.map((g) => (
            <div
              key={g.step}
              className="space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] p-3"
            >
              <div className="flex items-center gap-1.5 font-semibold text-[var(--foreground)]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--primary)]" />
                {g.step}
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">{g.desc}</p>
              <button
                type="button"
                onClick={() => {
                  setTab("chat");
                  void sendMessage(g.prompt);
                }}
                className="font-medium text-[11px] text-[var(--primary)] hover:underline"
              >
                Ask about this →
              </button>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
