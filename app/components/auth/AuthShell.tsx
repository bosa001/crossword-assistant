"use client";

import React from "react";
import Link from "next/link";
import { Languages, Moon, Puzzle, Star, Sun } from "lucide-react";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useTheme } from "@/app/components/providers/ThemeProvider";

interface AuthShellProps {
  activeTab?: "login" | "signup";
  children: React.ReactNode;
}

const SAMPLE_GRID = [
  ["", "B", "D", "F", "I", ""],
  ["A", "C", "D", "E", "E", "F"],
  ["J", "K", "K", "M", "H", "P"],
  ["S", "Q", "P", "T", "N", "V"],
  ["S", "S", "N", "H", "U", "X"],
];

export function AuthShell({ activeTab, children }: AuthShellProps) {
  const { locale, toggleLocale, t } = useI18n();
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Left Branding Panel */}
      <div className="relative hidden lg:flex lg:w-1/2 flex-col justify-between overflow-hidden bg-[#1a160c] p-12 text-white">
        <div className="crossword-grid-bg pointer-events-none absolute inset-0 opacity-60" />

        {/* Subtle background letter grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-10"
        >
          <div className="grid grid-cols-6 gap-2">
            {SAMPLE_GRID.flat().map((ch, idx) => (
              <div
                key={idx}
                className="flex size-14 items-center justify-center rounded-lg border border-primary/40 text-xl font-bold tracking-wider"
              >
                {ch}
              </div>
            ))}
          </div>
        </div>

        <Link href="/" className="relative z-10 flex items-center gap-3 w-fit">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/20 p-1.5">
            <svg viewBox="0 0 48 48" fill="currentColor" className="size-full text-primary">
              <path d="M4 4H17.3334V17.3334H30.6666V30.6666H44V44H4V4Z" />
            </svg>
          </span>
          <span className="text-xl font-bold tracking-tight">{t.brand.name}</span>
        </Link>

        <div className="relative z-10 max-w-md space-y-6">
          <div className="inline-flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
            <Puzzle className="size-6" />
          </div>
          <h1 className="text-4xl font-bold leading-tight tracking-tight">
            {t.auth.heroHeadline}
          </h1>
          <p className="text-base leading-relaxed text-white/75">
            {t.auth.heroSubheadline}
          </p>

          <div className="flex items-center gap-3 pt-2">
            <div className="flex -space-x-2">
              {["MK", "DR", "EP"].map((init) => (
                <span
                  key={init}
                  className="flex size-9 items-center justify-center rounded-full border-2 border-[#1a160c] bg-primary/25 text-xs font-bold text-primary"
                >
                  {init}
                </span>
              ))}
            </div>
            <div>
              <div className="flex items-center gap-0.5 text-primary">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} className="size-3.5 fill-primary text-primary" />
                ))}
              </div>
              <p className="text-xs text-white/70 mt-0.5">{t.auth.heroSocialProof}</p>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-white/45">
          © 2026 {t.brand.name}
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="flex flex-1 flex-col bg-bg-light dark:bg-bg-dark">
        {/* Top bar */}
        <div className="flex items-center justify-between px-6 py-4">
          <Link
            href="/"
            className="lg:hidden flex items-center gap-2 text-ink-light dark:text-ink-dark font-bold"
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/20 p-1">
              <svg viewBox="0 0 48 48" fill="currentColor" className="size-full text-primary">
                <path d="M4 4H17.3334V17.3334H30.6666V30.6666H44V44H4V4Z" />
              </svg>
            </span>
            <span>{t.brand.name}</span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLocale}
              aria-label={t.nav.toggleLanguage}
              title={t.nav.toggleLanguage}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 sm:h-10 px-2.5 sm:px-3 border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <Languages className="size-4 text-primary" />
              <span>{locale.toUpperCase()}</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center justify-center rounded-xl size-11 sm:size-10 border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark hover:border-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              aria-label={t.nav.toggleTheme}
              title={t.nav.toggleTheme}
            >
              {theme === "dark" ? (
                <Sun className="size-4 text-primary" />
              ) : (
                <Moon className="size-4" />
              )}
            </button>
            <Link
              href="/forum"
              className="inline-flex min-h-12 sm:min-h-0 items-center px-2 text-xs font-medium text-ink-light/70 dark:text-ink-dark/70 hover:text-primary"
            >
              {t.auth.needHelp}
            </Link>
          </div>
        </div>

        {/* Center Card */}
        <div className="flex flex-1 items-center justify-center px-4 py-8">
          <div className="w-full max-w-md rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark shadow-lg overflow-hidden">
            {activeTab && (
              <div className="grid grid-cols-2 border-b border-primary/20">
                <Link
                  href="/signup"
                  className={`flex min-h-12 items-center justify-center py-3.5 text-center text-sm font-bold transition-colors ${
                    activeTab === "signup"
                      ? "border-b-2 border-primary text-ink-light dark:text-ink-dark bg-primary/8"
                      : "text-ink-light/55 dark:text-ink-dark/55 hover:text-ink-light dark:hover:text-ink-dark"
                  }`}
                >
                  {t.auth.signUpTab}
                </Link>
                <Link
                  href="/login"
                  className={`flex min-h-12 items-center justify-center py-3.5 text-center text-sm font-bold transition-colors ${
                    activeTab === "login"
                      ? "border-b-2 border-primary text-ink-light dark:text-ink-dark bg-primary/8"
                      : "text-ink-light/55 dark:text-ink-dark/55 hover:text-ink-light dark:hover:text-ink-dark"
                  }`}
                >
                  {t.auth.logInTab}
                </Link>
              </div>
            )}
            <div className="p-6 sm:p-8">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
