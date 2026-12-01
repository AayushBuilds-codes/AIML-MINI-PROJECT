"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { CheckCircle2, AlertTriangle, XCircle, Sparkles, X } from "lucide-react";

type ToastKind = "success" | "error" | "info" | "warning";

type ToastItem = {
  id: number;
  title: string;
  description?: string;
  kind: ToastKind;
};

const ToastContext = createContext<{
  pushToast: (title: string, description?: string, kind?: ToastKind) => void;
} | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((title: string, description?: string, kind: ToastKind = "info") => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, title, description, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismiss = (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id));

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div className="fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5 px-2 sm:px-0">
        {toasts.map((toast) => {
          const icon =
            toast.kind === "success" ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--success)]" />
            ) : toast.kind === "error" ? (
              <XCircle className="h-5 w-5 shrink-0 text-[var(--destructive)]" />
            ) : toast.kind === "warning" ? (
              <AlertTriangle className="h-5 w-5 shrink-0 text-[var(--warning)]" />
            ) : (
              <Sparkles className="h-5 w-5 shrink-0 text-[var(--primary)]" />
            );

          const border =
            toast.kind === "success"
              ? "border-emerald-300 dark:border-emerald-500/40"
              : toast.kind === "error"
              ? "border-rose-300 dark:border-rose-500/40"
              : toast.kind === "warning"
              ? "border-amber-300 dark:border-amber-500/40"
              : "border-teal-300 dark:border-teal-500/40";

          return (
            <div
              key={toast.id}
              className={`bg-[var(--card)] border ${border} flex items-start gap-3 rounded-lg p-3.5 shadow-lg transition-all`}
            >
              {icon}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--foreground)]">{toast.title}</p>
                {toast.description && (
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">{toast.description}</p>
                )}
              </div>
              <button
                onClick={() => dismiss(toast.id)}
                className="rounded-md p-1 text-[var(--muted-foreground)] transition hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return { pushToast: () => {} };
  }
  return ctx;
}
