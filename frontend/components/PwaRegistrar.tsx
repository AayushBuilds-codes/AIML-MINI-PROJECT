"use client";

import { useEffect } from "react";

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
