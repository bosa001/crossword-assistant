"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { PWAInstallButton } from "@/app/components/pwa/PWAInstallPrompt";

export function Footer() {
  const { user } = useAuth();
  const pathname = usePathname();
  const { t } = useI18n();
  const hasMobileBottomNav = Boolean(
    user && pathname !== "/login" && pathname !== "/signup"
  );

  return (
    <footer
      className={`border-t border-primary/20 dark:border-primary/15 bg-surface-light/70 dark:bg-surface-dark/70 backdrop-blur-sm ${
        hasMobileBottomNav
          ? "pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0"
          : ""
      }`}
    >
      <div className="mx-auto flex max-w-[1440px] flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4 px-4 sm:px-6 lg:px-8 py-6 text-xs sm:text-sm text-ink-light/65 dark:text-ink-dark/65">
        <div className="flex flex-wrap items-center justify-center gap-4">
          <Link
            href="/privacy"
            className="inline-flex min-h-12 sm:min-h-0 items-center hover:text-ink-light dark:hover:text-primary transition-colors"
          >
            {t.footer.privacy}
          </Link>
          <Link
            href="/terms"
            className="inline-flex min-h-12 sm:min-h-0 items-center hover:text-ink-light dark:hover:text-primary transition-colors"
          >
            {t.footer.terms}
          </Link>
          <PWAInstallButton variant="compact" />
        </div>
        <p className="font-medium text-ink-light/75 dark:text-ink-dark/75 text-center">
          {t.footer.builtFor}
        </p>
        <a
          href={`mailto:${t.footer.contact}`}
          className="inline-flex min-h-12 sm:min-h-0 items-center hover:text-ink-light dark:hover:text-primary transition-colors"
        >
          {t.footer.contact}
        </a>
      </div>
    </footer>
  );
}
