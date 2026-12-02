"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  Bot, X, Send, ThumbsUp, ThumbsDown, BookOpen,
  GraduationCap, Compass, Plus, Trash2, CheckCircle2, MessageSquare,
} from "lucide-react";
import { api } from "@/lib/api";
import type { AssistantMessageItem, KnowledgeEntryItem } from "@/lib/types";
import { useToast } from "@/components/ToastProvider";

const STARTER_PROMPTS = [
  "How do I scan code and fix vulnerabilities?",
  "How do I enable Google Login?",
  "How do Cache Memory and Cloud Vault work?",
  "What is in my active scan right now?",
];

const GUIDE_STEPS = [
  { step: "1. Sign in or Launch Sandbox", desc: "Use Google Sign-In, Email/Password, or Sandbox Workspace for isolated Cloud Vault storage.", prompt: "How do accounts and Google Login work?" },
  { step: "2. Ingest Source Code", desc: "Upload a file, open the Live Editor in Workbench, or load one of the built-in samples.", prompt: "Which languages and vulnerabilities does Aura SAST detect?" },
  { step: "3. Remediate & Validate", desc: "Select a finding to generate an AI patch, edit inline, run AST checks, or click Fix All.", prompt: "How does AI Patching and Sandbox Validation work?" },
  { step: "4. Cache & Cloud Offload", desc: "Re-scans hit L1 Cache instantly. Cold blobs zlib-compress into your Cloud Vault.", prompt: "How does Cloud Vault save storage for cold data?" },
  { step: "5. Dynamic AI Training", desc: "Teach the AI custom policies or Q&As in Train AI—updates apply immediately.", prompt: "How can I train the AI assistant dynamically?" },
];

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
  const { pushToast } = useToast();
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"chat" | "guide" | "train">("chat");
  const [messages, setMessages] = useState<AssistantMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [teachingMsgId, setTeachingMsgId] = useState<number | null>(null);
  const [correctionText, setCorrectionText] = useState("");
  const [knowledge, setKnowledge] = useState<KnowledgeEntryItem[]>([]);
  const [trainTitle, setTrainTitle] = useState("");
  const [trainCategory, setTrainCategory] = useState("Website Guide");
  const [trainContent, setTrainContent] = useState("");
  const [training, setTraining] = useState(false);

  const syncData = useCallback(async () => {
    try {
      const [h, k] = await Promise.all([api.assistantHistory(getVisitorSession()), api.assistantKnowledge()]);
      setMessages(h.messages || []);
      setKnowledge(k.entries || []);
    } catch {
      // Backend warming up
    }
  }, []);

  useEffect(() => {
    const openHandler = () => {
      setOpen(true);
      void syncData();
    };
    window.addEventListener("aura:open-assistant", openHandler);
    return () => window.removeEventListener("aura:open-assistant", openHandler);
  }, [syncData]);

  useEffect(() => {
    if (open) void syncData();
  }, [open, syncData]);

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
      setMessages((prev) => [...prev, { msg_id: res.msg_id, role: "assistant", content: res.content, sources: res.sources, model_used: res.model_used }]);
    } catch (err) {
      setMessages((prev) => [...prev, { msg_id: Date.now() + 1, role: "assistant", content: err instanceof Error ? err.message : "Assistant unavailable." }]);
    } finally {
      setSending(false);
    }
  };

  const handleFeedback = async (msgId: number, rating: number, correction?: string) => {
    try {
      const res = await api.assistantFeedback(msgId, rating, correction);
      setMessages((prev) => prev.map((m) => (m.msg_id === msgId ? { ...m, feedback: rating } : m)));
      if (res.learned_entry_id) {
        pushToast("AI trained from feedback", "Indexed into dynamic knowledge base.", "success");
        await syncData();
      }
      setTeachingMsgId(null);
      setCorrectionText("");
    } catch (err) {
      pushToast("Feedback error", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleTrain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trainTitle.trim() || !trainContent.trim()) return;
    setTraining(true);
    try {
      await api.assistantTrain({ title: trainTitle, category: trainCategory, content: trainContent, keywords: trainTitle });
      setTrainTitle("");
      setTrainContent("");
      await syncData();
      pushToast("Knowledge indexed", "Aura AI learned your new entry immediately.", "success");
    } catch (err) {
      pushToast("Training failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setTraining(false);
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="aura-btn-primary fixed right-5 bottom-5 z-40 inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold text-white shadow-2xl"
      >
        <Bot className="h-4 w-4" />
        Aura AI Guide
      </button>
    );
  }

  return (
    <aside className="fixed right-4 bottom-4 z-50 flex h-[580px] max-h-[85vh] w-[calc(100vw-2rem)] max-w-[420px] flex-col overflow-hidden rounded-2xl border border-slate-700/90 bg-[#0b1120] text-slate-200 shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/85 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-teal-400/35 bg-teal-500/15">
            <Bot className="h-4 w-4 text-teal-300" />
          </div>
          <div>
            <h3 className="text-xs font-semibold text-white">Aura AI Guide</h3>
            <p className="font-mono text-[10px] text-teal-300/80">Dynamic RAG + LLM · {knowledge.length} docs</p>
          </div>
        </div>
        <button onClick={() => setOpen(false)} className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex border-b border-slate-800 bg-slate-950/50 p-1">
        {(
          [
            { id: "chat", label: "Ask AI", icon: <MessageSquare className="h-3.5 w-3.5" /> },
            { id: "guide", label: "Quick Guide", icon: <Compass className="h-3.5 w-3.5" /> },
            { id: "train", label: "Train AI", icon: <GraduationCap className="h-3.5 w-3.5" /> },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
              tab === t.id ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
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
              <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <p className="font-medium text-slate-200">Ask anything about Aura Security Platform or your active scan.</p>
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_PROMPTS.map((q) => (
                    <button
                      key={q}
                      onClick={() => void sendMessage(q)}
                      className="rounded-md border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-left text-[11px] text-slate-300 hover:border-teal-400/40 hover:text-white"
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
                    m.role === "user" ? "bg-teal-600/25 text-white ring-1 ring-teal-400/30" : "border border-slate-800 bg-slate-950/85 text-slate-200"
                  }`}
                >
                  {m.content}
                </div>

                {m.role === "assistant" && m.sources && m.sources.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {m.sources.slice(0, 2).map((s) => (
                      <span key={s.entry_id} className="inline-flex items-center gap-1 rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        <BookOpen className="h-2.5 w-2.5 text-teal-400" />
                        {s.title}
                      </span>
                    ))}
                  </div>
                )}

                {m.role === "assistant" && m.msg_id > 0 && (
                  <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-500">
                    <button onClick={() => void handleFeedback(m.msg_id, 1)} className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-slate-800 ${m.feedback === 1 ? "text-teal-300" : ""}`}>
                      <ThumbsUp className="h-3 w-3" /> Helpful
                    </button>
                    <button
                      onClick={() => {
                        setTeachingMsgId(teachingMsgId === m.msg_id ? null : m.msg_id);
                        setCorrectionText("");
                      }}
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-slate-800 ${m.feedback === -1 ? "text-amber-300" : ""}`}
                    >
                      <ThumbsDown className="h-3 w-3" /> Teach better
                    </button>
                  </div>
                )}

                {teachingMsgId === m.msg_id && (
                  <div className="mt-2 w-full space-y-2 rounded-lg border border-slate-700 bg-slate-950 p-2.5">
                    <textarea
                      rows={2}
                      value={correctionText}
                      onChange={(e) => setCorrectionText(e.target.value)}
                      placeholder="Enter the exact answer Aura AI should learn..."
                      className="w-full rounded border border-slate-800 bg-slate-900 p-2 text-[11px] text-white focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button onClick={() => void handleFeedback(m.msg_id, -1, correctionText)} className="aura-btn-primary rounded px-2.5 py-1 text-[11px] font-semibold text-white">
                        Save & Train
                      </button>
                      <button onClick={() => setTeachingMsgId(null)} className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-400">
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {sending && <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 font-mono text-[11px] text-teal-300">Thinking with Dynamic RAG + LLM...</div>}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex items-center gap-2 border-t border-slate-800 bg-slate-950/85 p-3"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about scans, patches, OAuth, cache, or cloud..."
              className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-teal-400/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="aura-btn-primary rounded-lg p-2 text-white disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </>
      )}

      {tab === "guide" && (
        <div className="flex-1 space-y-2.5 overflow-auto p-3.5 text-xs">
          {GUIDE_STEPS.map((g) => (
            <div key={g.step} className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-400" />
                {g.step}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">{g.desc}</p>
              <button
                onClick={() => {
                  setTab("chat");
                  void sendMessage(g.prompt);
                }}
                className="font-mono text-[10px] text-teal-300 hover:underline"
              >
                Ask AI about this →
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === "train" && (
        <div className="flex-1 space-y-3 overflow-auto p-3.5 text-xs">
          <form onSubmit={handleTrain} className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3">
            <p className="font-semibold text-white">Teach Aura AI Dynamically</p>
            <input
              required
              value={trainTitle}
              onChange={(e) => setTrainTitle(e.target.value)}
              placeholder="Topic or question"
              className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none"
            />
            <select
              value={trainCategory}
              onChange={(e) => setTrainCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
            >
              <option value="Website Guide">Website Guide</option>
              <option value="Security Policy">Security Policy</option>
              <option value="Remediation Standard">Remediation Standard</option>
              <option value="Custom FAQ">Custom FAQ</option>
            </select>
            <textarea
              required
              rows={3}
              value={trainContent}
              onChange={(e) => setTrainContent(e.target.value)}
              placeholder="Exact guidance or policy Aura AI should use..."
              className="w-full rounded-lg border border-slate-800 bg-slate-900 p-2.5 text-xs text-white placeholder-slate-500 focus:outline-none"
            />
            <button type="submit" disabled={training} className="aura-btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" />
              {training ? "Indexing..." : "Train Assistant Now"}
            </button>
          </form>

          <div className="space-y-2">
            <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">Knowledge Base ({knowledge.length})</p>
            {knowledge.map((k) => (
              <div key={k.entry_id} className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-slate-100">{k.title}</span>
                  <div className="flex items-center gap-1.5">
                    <span className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${k.source === "seeded" ? "bg-slate-800 text-slate-400" : "bg-teal-500/15 text-teal-300"}`}>
                      {k.source}
                    </span>
                    {k.source !== "seeded" && (
                      <button
                        onClick={() => api.assistantDeleteKnowledge(k.entry_id).then(() => syncData()).catch(() => {})}
                        aria-label={`Delete knowledge entry ${k.title}`}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">{k.content}</p>
                <p className="mt-1 font-mono text-[10px] text-slate-500">{k.category} · {k.hit_count} hits</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
