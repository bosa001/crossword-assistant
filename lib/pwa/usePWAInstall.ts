"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const PWA_BANNER_DISMISSED_KEY = "ca-pwa-install-dismissed-v1";
const PWA_BANNER_DISMISSED_EVENT = "ca-pwa-install-dismissed";

function subscribeStandalone(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia("(display-mode: standalone)");
  const onChange = () => callback();
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onChange);
  }
  window.addEventListener("appinstalled", onChange);
  return () => {
    if (typeof mql.removeEventListener === "function") {
      mql.removeEventListener("change", onChange);
    }
    window.removeEventListener("appinstalled", onChange);
  };
}

function getStandaloneSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function subscribeNever(): () => void {
  return () => {};
}

function getIOSSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isTouchMac =
    ua.includes("macintosh") &&
    typeof window.navigator.maxTouchPoints === "number" &&
    window.navigator.maxTouchPoints > 1;
  return /iphone|ipad|ipod/.test(ua) || isTouchMac;
}

function getServerFalse(): boolean {
  return false;
}

function subscribeOnline(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  return window.navigator.onLine;
}

function getServerTrue(): boolean {
  return true;
}

function subscribeDismissed(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === PWA_BANNER_DISMISSED_KEY) {
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(PWA_BANNER_DISMISSED_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(PWA_BANNER_DISMISSED_EVENT, callback);
  };
}

function getDismissedSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PWA_BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribeOnline, getOnlineSnapshot, getServerTrue);
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [acceptedThisSession, setAcceptedThisSession] = useState(false);

  const isStandalone = useSyncExternalStore(
    subscribeStandalone,
    getStandaloneSnapshot,
    getServerFalse
  );
  const isIOS = useSyncExternalStore(
    subscribeNever,
    getIOSSnapshot,
    getServerFalse
  );
  const isBannerDismissed = useSyncExternalStore(
    subscribeDismissed,
    getDismissedSnapshot,
    getServerTrue
  );

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setAcceptedThisSession(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setAcceptedThisSession(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const dismissBanner = useCallback(() => {
    try {
      window.localStorage.setItem(PWA_BANNER_DISMISSED_KEY, "1");
      window.dispatchEvent(new Event(PWA_BANNER_DISMISSED_EVENT));
    } catch {
      // ignore storage errors
    }
  }, []);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled: isStandalone || acceptedThisSession,
    isIOS,
    isBannerDismissed,
    install,
    dismissBanner,
  };
}
