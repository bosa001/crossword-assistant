"use client";

import React, { useEffect, useState } from "react";
import { BarChart3, Megaphone, RotateCcw } from "lucide-react";
import { useDictionaryConfig } from "@/lib/config/useDictionaryConfig";
import {
  DICTIONARY_PULSE_SYNC_KEY,
  DICTIONARY_PULSE_UPDATED_EVENT,
  type DictionaryPulseUpdatedDetail,
  fetchDictionaryPulse,
} from "@/lib/dictionary/pulseClient";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useAuth } from "@/app/components/providers/AuthProvider";
import type { DictionaryPulseStats } from "@/lib/types/domain";

interface StatsAndAdSidebarProps {
  searchLanguageCode?: string;
}

export function StatsAndAdSidebar({
  searchLanguageCode,
}: StatsAndAdSidebarProps = {}) {
  const { locale, t } = useI18n();
  const { user } = useAuth();
  const dictConfig = useDictionaryConfig();

  const targetLanguageCode =
    (searchLanguageCode || locale).trim().toLowerCase() || locale;

  const [pulseState, setPulseState] = useState<{
    lang: string;
    stats: DictionaryPulseStats;
  } | null>(null);
  const [hasError, setHasError] = useState<boolean>(false);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetchDictionaryPulse(targetLanguageCode, controller.signal)
      .then((stats) => {
        if (!active || !stats) return;
        setPulseState({ lang: targetLanguageCode, stats });
        setHasError(false);
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        setHasError(true);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [targetLanguageCode, dictConfig.rollingWindowDays, refreshNonce]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handlePulseUpdated = (event: Event) => {
      const custom = event as CustomEvent<DictionaryPulseUpdatedDetail>;
      const nextStats = custom.detail?.stats;
      if (
        nextStats &&
        nextStats.languageCode?.toLowerCase() === targetLanguageCode
      ) {
        setPulseState({ lang: targetLanguageCode, stats: nextStats });
        setHasError(false);
        return;
      }
      setRefreshNonce((prev) => prev + 1);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === DICTIONARY_PULSE_SYNC_KEY) {
        setRefreshNonce((prev) => prev + 1);
      }
    };

    window.addEventListener(DICTIONARY_PULSE_UPDATED_EVENT, handlePulseUpdated);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(
        DICTIONARY_PULSE_UPDATED_EVENT,
        handlePulseUpdated
      );
      window.removeEventListener("storage", handleStorage);
    };
  }, [targetLanguageCode]);

  const currentStats =
    pulseState && pulseState.lang === targetLanguageCode
      ? pulseState.stats
      : null;
  const isInitialLoading = currentStats === null && !hasError;
  const effectiveWindowDays =
    currentStats?.rollingWindowDays ?? dictConfig.rollingWindowDays;
  const fmt = (n: number) =>
    n.toLocaleString(locale === "sl" ? "sl-SI" : "en-US");
  const showAds = user?.planTier !== "paid";
  const activeLanguage = dictConfig.languages.find(
    (lang) => lang.code.toLowerCase() === targetLanguageCode
  );
  const activeLanguageLabel = activeLanguage
    ? `${activeLanguage.nativeName || activeLanguage.name} · ${activeLanguage.code.toUpperCase()}`
    : targetLanguageCode.toUpperCase();

  return (
    <aside className="hidden lg:block w-72 shrink-0 p-5 self-start sticky top-[69px]">
      <div className="flex flex-col gap-4">
        {/* Dictionary Stats Card */}
        <div className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-amber-700 dark:text-primary">
                <BarChart3 className="size-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-bold tracking-tight text-ink-light dark:text-ink-dark truncate">
                  {t.sidebar.dictionaryStats}
                </h2>
                <p className="text-[11px] font-medium text-ink-light/60 dark:text-ink-dark/60 truncate">
                  {activeLanguageLabel}
                </p>
              </div>
            </div>
            {hasError && (
              <button
                type="button"
                onClick={() => {
                  setHasError(false);
                  setRefreshNonce((prev) => prev + 1);
                }}
                aria-label={t.loading.retryAction}
                title={t.loading.retryAction}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/25 text-ink-light/70 dark:text-ink-dark/70 hover:border-primary hover:text-amber-700 dark:hover:text-primary transition-colors cursor-pointer"
              >
                <RotateCcw className="size-3.5" />
              </button>
            )}
          </div>

          <div className="space-y-4 text-center">
            <div className="rounded-xl bg-bg-light dark:bg-bg-dark/70 p-3 border border-primary/10">
              <p className="text-xs font-medium text-ink-light/70 dark:text-ink-dark/70">
                {t.sidebar.wordsInDictionary}
              </p>
              {isInitialLoading ? (
                <div
                  aria-hidden="true"
                  className="mx-auto mt-2 h-7 w-16 rounded-md bg-primary/15 animate-pulse motion-reduce:animate-none"
                />
              ) : (
                <p className="mt-1 text-2xl font-bold tracking-tight text-amber-700 dark:text-primary tabular-nums">
                  {fmt(currentStats?.totalWords ?? 0)}
                </p>
              )}
            </div>

            <div className="rounded-xl bg-bg-light dark:bg-bg-dark/70 p-3 border border-primary/10">
              <p className="text-xs font-medium text-ink-light/70 dark:text-ink-dark/70">
                {t.sidebar.wordsAddedNd.replace(
                  "{days}",
                  String(effectiveWindowDays)
                )}
              </p>
              {isInitialLoading ? (
                <div
                  aria-hidden="true"
                  className="mx-auto mt-2 h-7 w-16 rounded-md bg-primary/15 animate-pulse motion-reduce:animate-none"
                />
              ) : (
                <p className="mt-1 text-2xl font-bold tracking-tight text-amber-700 dark:text-primary tabular-nums">
                  {fmt(currentStats?.wordsAdded30d ?? 0)}
                </p>
              )}
            </div>

            <div className="rounded-xl bg-bg-light dark:bg-bg-dark/70 p-3 border border-primary/10">
              <p className="text-xs font-medium text-ink-light/70 dark:text-ink-dark/70">
                {t.sidebar.searchesNd.replace(
                  "{days}",
                  String(effectiveWindowDays)
                )}
              </p>
              {isInitialLoading ? (
                <div
                  aria-hidden="true"
                  className="mx-auto mt-2 h-7 w-16 rounded-md bg-primary/15 animate-pulse motion-reduce:animate-none"
                />
              ) : (
                <p className="mt-1 text-2xl font-bold tracking-tight text-amber-700 dark:text-primary tabular-nums">
                  {fmt(currentStats?.searches30d ?? 0)}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Ad Placeholder Card (hidden for paid tier) */}
        {showAds && (
          <div className="rounded-2xl border border-dashed border-primary/35 dark:border-primary/25 bg-surface-light/70 dark:bg-surface-dark/70 p-4 text-center">
            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-xl bg-primary/15 text-amber-700 dark:text-primary">
              <Megaphone className="size-5" />
            </div>
            <span className="inline-block rounded-md bg-primary/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-primary">
              {t.sidebar.adLabel}
            </span>
            <p className="mt-2 text-sm font-bold text-ink-light dark:text-ink-dark">
              {t.sidebar.adTitle}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-ink-light/65 dark:text-ink-dark/65">
              {t.sidebar.adDescription}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
