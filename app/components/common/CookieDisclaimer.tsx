"use client";

import React, { useCallback, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Cookie } from "lucide-react";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";

const COOKIE_CONSENT_STORAGE_KEY = "ca-cookie-consent-v1";
const consentListeners = new Set<() => void>();

function subscribeCookieConsent(listener: () => void) {
  consentListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === COOKIE_CONSENT_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    consentListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getCookieConsentSnapshot(): boolean {
  try {
    return window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY) === "accepted";
  } catch {
    return false;
  }
}

function getCookieConsentServerSnapshot(): boolean {
  return true;
}

export function CookieDisclaimer() {
  const { user } = useAuth();
  const pathname = usePathname();
  const { t } = useI18n();
  const [sessionAccepted, setSessionAccepted] = useState(false);

  const storedAccepted = useSyncExternalStore(
    subscribeCookieConsent,
    getCookieConsentSnapshot,
    getCookieConsentServerSnapshot
  );

  const handleAccept = useCallback(() => {
    setSessionAccepted(true);
    try {
      window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    } catch {
      // ignore storage errors in restricted environments
    }
    consentListeners.forEach((listener) => listener());
  }, []);

  if (storedAccepted || sessionAccepted) {
    return null;
  }

  const hasMobileBottomNav = Boolean(
    user && pathname !== "/login" && pathname !== "/signup"
  );

  return (
    <aside
      role="region"
      aria-label={t.cookieBanner.label}
      className={`fixed left-3 right-3 sm:left-5 sm:right-auto z-40 sm:max-w-md rounded-2xl border border-primary/35 bg-surface-light/95 dark:bg-surface-dark/95 backdrop-blur-md p-4 shadow-xl ${
        hasMobileBottomNav
          ? "bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
          : "bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
      }`}
    >
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-amber-800 dark:text-primary">
          <Cookie className="size-4" aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1 space-y-2.5">
          <p className="text-xs leading-relaxed text-ink-light/85 dark:text-ink-dark/85">
            {t.cookieBanner.message}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/privacy"
              className="text-xs font-semibold text-amber-700 dark:text-primary hover:underline"
            >
              {t.cookieBanner.learnMore}
            </Link>

            <button
              type="button"
              onClick={handleAccept}
              className="inline-flex h-10 sm:h-9 items-center justify-center rounded-xl bg-primary hover:bg-primary-hover px-4 text-xs font-bold text-primary-foreground shadow-xs transition-colors cursor-pointer whitespace-nowrap"
            >
              {t.cookieBanner.accept}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
