"use client";

import React from "react";
import { BarChart3, Megaphone } from "lucide-react";
import { MOCK_DICTIONARY_STATS } from "@/lib/mocks/data";
import { useDictionaryConfig } from "@/lib/config/useDictionaryConfig";
import { scaleRollingHitsForWindow } from "@/lib/search/engine";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useAuth } from "@/app/components/providers/AuthProvider";

export function StatsAndAdSidebar() {
  const { locale, t } = useI18n();
  const { user } = useAuth();
  const { rollingWindowDays } = useDictionaryConfig();
  const fmt = (n: number) =>
    n.toLocaleString(locale === "sl" ? "sl-SI" : "en-US");
  const showAds = user?.planTier !== "paid";
  const wordsAddedWindow = scaleRollingHitsForWindow(
    MOCK_DICTIONARY_STATS.wordsAdded30d,
    rollingWindowDays
  );
  const searchesWindow = scaleRollingHitsForWindow(
    MOCK_DICTIONARY_STATS.searches30d,
    rollingWindowDays
  );

  return (
    <aside className="hidden lg:block w-72 shrink-0 p-5 self-start sticky top-[69px]">
      <div className="flex flex-col gap-4">
        {/* Dictionary Stats Card */}
        <div className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 text-amber-700 dark:text-primary">
              <BarChart3 className="size-4" />
            </span>
            <h2 className="text-sm font-bold tracking-tight text-ink-light dark:text-ink-dark">
              {t.sidebar.dictionaryStats}
            </h2>
          </div>

          <div className="space-y-4 text-center">
            <div className="rounded-xl bg-bg-light dark:bg-bg-dark/70 p-3 border border-primary/10">
              <p className="text-xs font-medium text-ink-light/70 dark:text-ink-dark/70">
                {t.sidebar.wordsInDictionary}
              </p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-amber-700 dark:text-primary tabular-nums">
                {fmt(MOCK_DICTIONARY_STATS.totalWords)}
              </p>
            </div>

            <div className="rounded-xl bg-bg-light dark:bg-bg-dark/70 p-3 border border-primary/10">
              <p className="text-xs font-medium text-ink-light/70 dark:text-ink-dark/70">
                {t.sidebar.wordsAddedNd.replace(
                  "{days}",
                  String(rollingWindowDays)
                )}
              </p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-amber-700 dark:text-primary tabular-nums">
                {fmt(wordsAddedWindow)}
              </p>
            </div>

            <div className="rounded-xl bg-bg-light dark:bg-bg-dark/70 p-3 border border-primary/10">
              <p className="text-xs font-medium text-ink-light/70 dark:text-ink-dark/70">
                {t.sidebar.searchesNd.replace(
                  "{days}",
                  String(rollingWindowDays)
                )}
              </p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-amber-700 dark:text-primary tabular-nums">
                {fmt(searchesWindow)}
              </p>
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
