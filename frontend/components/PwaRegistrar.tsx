"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

declare global {
  interface Window {
    __devsecopsInstallPrompt?: BeforeInstallPromptEvent | null;
    __DEVSECOPS_IS_DESKTOP__?: boolean;
    __DEVSECOPS_DESKTOP_API__?: string;
  }
}

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.__DEVSECOPS_IS_DESKTOP__) return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__devsecopsInstallPrompt = e as BeforeInstallPromptEvent;
      window.dispatchEvent(new CustomEvent("devsecops:installable"));
    };

    const onInstalled = () => {
      window.__devsecopsInstallPrompt = null;
      window.dispatchEvent(new CustomEvent("devsecops:installed"));
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  return null;
}

export function InstallAppButton({ compact = false }: { compact?: boolean }) {
  const [installable, setInstallable] = useState(false);

  useEffect(() => {
    const sync = () => {
      const isDesktop = Boolean(window.__DEVSECOPS_IS_DESKTOP__);
      const isStandalone = window.matchMedia?.("(display-mode: standalone)").matches;
      setInstallable(!isDesktop && !isStandalone && Boolean(window.__devsecopsInstallPrompt));
    };
    const timer = setTimeout(sync, 0);
    const onInstalled = () => setInstallable(false);
    window.addEventListener("devsecops:installable", sync);
    window.addEventListener("devsecops:installed", onInstalled);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("devsecops:installable", sync);
      window.removeEventListener("devsecops:installed", onInstalled);
    };
  }, []);

  if (!installable) return null;

  const handleInstall = async () => {
    const promptEvt = window.__devsecopsInstallPrompt;
    if (!promptEvt) return;
    await promptEvt.prompt();
    const choice = await promptEvt.userChoice;
    if (choice.outcome === "accepted") {
      window.__devsecopsInstallPrompt = null;
      setInstallable(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleInstall()}
      title="Install DevSecOps App"
      className={`inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] font-medium text-[var(--foreground)] transition hover:bg-[var(--hover-bg)] ${
        compact ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-xs"
      }`}
    >
      <Download className="h-3.5 w-3.5 text-[var(--primary)]" />
      <span>Install App</span>
    </button>
  );
}
