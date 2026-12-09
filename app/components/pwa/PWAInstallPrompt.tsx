"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Download, Share, Smartphone, WifiOff, X } from "lucide-react";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useOnlineStatus, usePWAInstall } from "@/lib/pwa/usePWAInstall";

function IOSInstallGuideDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      ariaLabelledBy="ios-pwa-guide-title"
      maxWidthClassName="sm:max-w-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-amber-800 dark:text-primary">
            <Smartphone className="size-5" />
          </span>
          <h2
            id="ios-pwa-guide-title"
            className="text-base sm:text-lg font-bold text-ink-light dark:text-ink-dark"
          >
            {t.pwa.iosGuideTitle}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t.pwa.closeGuide}
          className="inline-flex size-11 sm:size-9 shrink-0 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <X className="size-4" />
        </button>
      </div>

      <ol className="mt-4 space-y-3 border-y border-primary/15 py-4 text-sm text-ink-light/85 dark:text-ink-dark/85">
        <li className="flex items-start gap-2.5">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/20 text-xs font-bold text-amber-900 dark:text-primary tabular-nums">
            1
          </span>
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <span>{t.pwa.iosStep1}</span>
            <Share className="size-4 text-primary inline shrink-0" aria-hidden="true" />
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/20 text-xs font-bold text-amber-900 dark:text-primary tabular-nums">
            2
          </span>
          <span>{t.pwa.iosStep2}</span>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/20 text-xs font-bold text-amber-900 dark:text-primary tabular-nums">
            3
          </span>
          <span>{t.pwa.iosStep3}</span>
        </li>
      </ol>

      <div className="mt-5 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl bg-primary hover:bg-primary-hover px-6 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer"
        >
          {t.pwa.closeGuide}
        </button>
      </div>
    </ResponsiveDialog>
  );
}

interface PWAInstallButtonProps {
  variant?: "drawer" | "compact";
  onActionComplete?: () => void;
}

export function PWAInstallButton({
  variant = "compact",
  onActionComplete,
}: PWAInstallButtonProps) {
  const { t } = useI18n();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      onActionComplete?.();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          variant === "drawer"
            ? "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/12 px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:bg-primary/20 transition-colors cursor-pointer whitespace-nowrap"
            : "inline-flex min-h-12 sm:min-h-9 items-center gap-1.5 rounded-xl border border-primary/35 bg-primary/12 px-3.5 text-xs font-bold text-ink-light dark:text-ink-dark hover:bg-primary/20 transition-colors cursor-pointer whitespace-nowrap"
        }
      >
        <Download className="size-4 text-amber-700 dark:text-primary shrink-0" />
        <span>{t.pwa.installButton}</span>
      </button>

      <IOSInstallGuideDialog
        open={showIOSGuide}
        onClose={() => {
          setShowIOSGuide(false);
          onActionComplete?.();
        }}
      />
    </>
  );
}

export function PWAInstallBanner() {
  const { user } = useAuth();
  const pathname = usePathname();
  const { t } = useI18n();
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isBannerDismissed,
    install,
    dismissBanner,
  } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [dwellElapsed, setDwellElapsed] = useState(false);

  const hasMobileBottomNav = Boolean(
    user && pathname !== "/login" && pathname !== "/signup"
  );

  useEffect(() => {
    if (isInstalled || isBannerDismissed || (!isInstallable && !isIOS)) {
      return;
    }
    const timer = window.setTimeout(() => {
      setDwellElapsed(true);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [isInstalled, isBannerDismissed, isInstallable, isIOS]);

  if (
    isInstalled ||
    isBannerDismissed ||
    (!isInstallable && !isIOS) ||
    !dwellElapsed
  ) {
    return (
      <IOSInstallGuideDialog
        open={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
      />
    );
  }

  const handleInstall = async () => {
    if (isInstallable) {
      await install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <aside
        aria-label={t.pwa.installButton}
        className={`fixed left-3 right-3 sm:left-auto sm:right-5 z-40 sm:max-w-sm rounded-2xl border border-primary/35 bg-surface-light/95 dark:bg-surface-dark/95 backdrop-blur-md p-3.5 shadow-xl ${
          hasMobileBottomNav
            ? "bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
            : "bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
        }`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Download className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark leading-snug">
                {t.pwa.bannerTitle}
              </p>
              <p className="mt-0.5 text-[11px] sm:text-xs text-ink-light/70 dark:text-ink-dark/70 leading-snug">
                {t.pwa.bannerDesc}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={dismissBanner}
            aria-label={t.pwa.dismiss}
            className="inline-flex size-11 sm:size-9 -mt-1.5 -mr-1.5 shrink-0 items-center justify-center rounded-xl text-ink-light/60 dark:text-ink-dark/60 hover:bg-primary/15 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-3 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
          <button
            type="button"
            onClick={dismissBanner}
            className="inline-flex min-h-12 sm:min-h-9 items-center justify-center rounded-xl border border-primary/25 px-3.5 text-xs font-bold text-ink-light/80 dark:text-ink-dark/80 hover:border-primary cursor-pointer whitespace-nowrap"
          >
            {t.pwa.dismiss}
          </button>
          <button
            type="button"
            onClick={handleInstall}
            className="inline-flex min-h-12 sm:min-h-9 items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary-hover px-4 text-xs font-bold text-primary-foreground shadow-xs cursor-pointer whitespace-nowrap"
          >
            <Download className="size-3.5" />
            <span>{t.pwa.installAction}</span>
          </button>
        </div>
      </aside>

      <IOSInstallGuideDialog
        open={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
      />
    </>
  );
}

export function OfflineIndicator() {
  const { user } = useAuth();
  const pathname = usePathname();
  const { t } = useI18n();
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  const hasMobileBottomNav = Boolean(
    user && pathname !== "/login" && pathname !== "/signup"
  );

  return (
    <div
      role="status"
      className={`fixed left-3 right-3 sm:right-auto sm:left-5 z-40 inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500 px-3.5 py-2.5 text-xs font-bold text-primary-foreground shadow-lg ${
        hasMobileBottomNav
          ? "bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
          : "bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
      }`}
    >
      <WifiOff className="size-4 shrink-0" />
      <span>{t.pwa.offlineNotice}</span>
    </div>
  );
}

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in window.navigator)
    ) {
      return;
    }

    if ("caches" in window) {
      window.caches.delete("crossword-assistant-v1").catch(() => {
        // Ignore cache cleanup errors
      });
    }

    window.navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => registration.update().catch(() => undefined))
      .catch(() => {
        // Ignore registration errors in restricted preview sandboxes
      });
  }, []);

  return null;
}
