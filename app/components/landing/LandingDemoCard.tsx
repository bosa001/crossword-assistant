"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, MessageSquare, Search } from "lucide-react";
import {
  ErrorRetryPanel,
  OperationProgressBar,
} from "@/app/components/common/LoadingIndicators";
import {
  HighlightedMeaning,
  HighlightedWord,
} from "@/app/components/search/HighlightedSearchText";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  MOCK_WORDS,
  MOCK_WORD_OF_THE_DAY,
} from "@/lib/mocks/data";
import {
  filterWordsByDictionaryConfig,
  getActiveLanguages,
} from "@/lib/config/dictionaryConfig";
import { useDictionaryConfig } from "@/lib/config/useDictionaryConfig";
import { buildMergedSearchWords } from "@/lib/dashboard/store";
import { useSubmissionsStore } from "@/lib/dashboard/useSubmissionsStore";
import {
  computeProgressPercent,
  estimateSearchOperationMs,
} from "@/lib/loading/progress";
import { searchMockWords } from "@/lib/search/engine";
import {
  MAX_SEARCH_QUERY_LENGTH,
  safeJsonParse,
  validateSearchQueryInput,
} from "@/lib/security/validation";
import type { UiLocale } from "@/lib/i18n/types";
import type {
  FrequencyTier,
  MatchReason,
  SearchResultItem,
} from "@/lib/types/domain";

const MAX_DEMO_SEARCHES = 2;
const DEMO_STORAGE_KEY = "ca-demo-searches";
const DEMO_UPDATED_EVENT = "ca-demo-searches-updated";

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function subscribeDemoSearches(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === DEMO_STORAGE_KEY) {
      callback();
    }
  };
  const handleCustom = () => callback();

  window.addEventListener("storage", handleStorage);
  window.addEventListener(DEMO_UPDATED_EVENT, handleCustom);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(DEMO_UPDATED_EVENT, handleCustom);
  };
}

function getClientUsedSearchesSnapshot(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = safeJsonParse<{ date?: unknown; count?: unknown }>(
        raw,
        "landing-demo-quota"
      );
      if (
        parsed &&
        parsed.date === getTodayKey() &&
        typeof parsed.count === "number" &&
        Number.isFinite(parsed.count) &&
        parsed.count >= 0
      ) {
        return parsed.count;
      }
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

function getServerUsedSearchesSnapshot(): number {
  return 0;
}

export function LandingDemoCard() {
  const { locale, t } = useI18n();
  const dictConfig = useDictionaryConfig();
  const submissions = useSubmissionsStore();
  const activeLanguages = getActiveLanguages(dictConfig);
  const [manualLangOverride, setManualLangOverride] = useState<{
    forLocale: UiLocale;
    code: string;
  } | null>(null);
  const desiredDictLang =
    manualLangOverride && manualLangOverride.forLocale === locale
      ? manualLangOverride.code
      : locale;
  const effectiveDictLang = activeLanguages.some((l) => l.code === desiredDictLang)
    ? desiredDictLang
    : (activeLanguages[0]?.code ?? desiredDictLang);
  const [query, setQuery] = useState<string>("");
  const usedSearches = useSyncExternalStore(
    subscribeDemoSearches,
    getClientUsedSearchesSnapshot,
    getServerUsedSearchesSnapshot
  );
  const [results, setResults] = useState<SearchResultItem[] | null>(null);
  const [executedDemoQuery, setExecutedDemoQuery] = useState<string>("");
  const [demoError, setDemoError] = useState<string>("");
  const [demoLoadError, setDemoLoadError] = useState<string | null>(null);
  const [isSearchingDemo, setIsSearchingDemo] = useState<boolean>(false);
  const [demoProgress, setDemoProgress] = useState<number>(0);
  const [demoRemainingMs, setDemoRemainingMs] = useState<number>(0);
  const timerRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    };
  }, []);

  const remaining = Math.max(0, MAX_DEMO_SEARCHES - usedSearches);

  const executeDemoSearch = (rawQuery: string, chargeQuota: boolean) => {
    if (chargeQuota && remaining <= 0) return;

    const queryCheck = validateSearchQueryInput(rawQuery, "landing-demo");
    if (!queryCheck.ok) {
      if (queryCheck.errorCode === "empty_query") return;
      if (queryCheck.errorCode === "query_too_long") {
        setDemoError(t.searchPage.validationQueryTooLong);
      } else if (queryCheck.errorCode === "too_many_wildcards") {
        setDemoError(t.searchPage.validationTooManyWildcards);
      } else {
        setDemoError(t.searchPage.validationUnsafeInput);
      }
      return;
    }

    setDemoError("");
    setDemoLoadError(null);
    const trimmed = queryCheck.value;
    const baseWords = filterWordsByDictionaryConfig(MOCK_WORDS, dictConfig);
    const searchableWords = buildMergedSearchWords(baseWords, submissions);
    const estimatedMs = estimateSearchOperationMs({
      query: trimmed,
      includeFuzzy: true,
      hasFilters: false,
      dictionarySize: searchableWords.length,
    });

    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    if (intervalRef.current !== null) window.clearInterval(intervalRef.current);

    setIsSearchingDemo(true);
    setDemoProgress(15);
    setDemoRemainingMs(estimatedMs);
    let elapsed = 0;

    intervalRef.current = window.setInterval(() => {
      elapsed += 60;
      setDemoProgress(computeProgressPercent(elapsed, estimatedMs));
      setDemoRemainingMs(Math.max(0, estimatedMs - elapsed));
    }, 60);

    timerRef.current = window.setTimeout(() => {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      try {
        const found = searchMockWords(searchableWords, dictConfig.languages, {
          query: trimmed,
          languageCode: effectiveDictLang,
          includeFuzzy: true,
          rollingWindowDays: dictConfig.rollingWindowDays,
        });

        setResults(found.slice(0, 5));
        setExecutedDemoQuery(trimmed);
        setDemoProgress(100);
        setDemoRemainingMs(0);
        setIsSearchingDemo(false);

        if (chargeQuota) {
          const nextUsed = usedSearches + 1;
          try {
            window.localStorage.setItem(
              DEMO_STORAGE_KEY,
              JSON.stringify({ date: getTodayKey(), count: nextUsed })
            );
            window.dispatchEvent(new Event(DEMO_UPDATED_EVENT));
          } catch {
            // ignore storage errors
          }
        }
      } catch {
        setIsSearchingDemo(false);
        setDemoLoadError(t.loading.searchLoadError);
      }
    }, estimatedMs);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    executeDemoSearch(query, true);
  };

  const matchLabel = (reason: MatchReason): string => {
    switch (reason) {
      case "pattern":
        return t.matchReason.pattern;
      case "word":
        return t.matchReason.word;
      case "meaning":
        return t.matchReason.meaning;
      case "word_and_meaning":
        return t.matchReason.wordAndMeaning;
      case "fuzzy":
        return t.matchReason.fuzzy;
    }
  };

  const matchBadgeClass = (reason: MatchReason): string => {
    if (reason === "fuzzy") {
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25";
    }
    return "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 border-emerald-500/25";
  };

  const freqLabel = (tier: FrequencyTier): string => {
    switch (tier) {
      case "high":
        return t.freqBadge.high;
      case "med":
        return t.freqBadge.med;
      case "low":
        return t.freqBadge.low;
    }
  };

  const freqClass = (tier: FrequencyTier): string => {
    switch (tier) {
      case "high":
        return "bg-primary/25 text-amber-900 dark:text-primary";
      case "med":
        return "bg-zinc-200/80 dark:bg-zinc-700/60 text-zinc-700 dark:text-zinc-200";
      case "low":
        return "bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400";
    }
  };

  return (
    <div
      id="demo-search"
      className="relative z-10 mx-auto -mt-14 w-full max-w-2xl rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 sm:p-8 shadow-[0_20px_50px_-15px_rgba(28,24,13,0.14)] dark:shadow-[0_20px_50px_-15px_rgba(0,0,0,0.5)]"
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <h2 className="text-base sm:text-lg font-bold text-ink-light dark:text-ink-dark leading-snug">
          {t.landing.demoTitle}
        </h2>
        <div className="inline-flex shrink-0 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark p-0.5">
          {activeLanguages.map((lang) => (
            <button
              key={lang.code}
              type="button"
              onClick={() =>
                setManualLangOverride({ forLocale: locale, code: lang.code })
              }
              aria-pressed={effectiveDictLang === lang.code}
              className={`min-h-12 min-w-12 sm:min-h-0 sm:min-w-0 rounded-lg px-3 py-1 sm:px-2.5 sm:py-1 text-xs font-bold transition-colors cursor-pointer ${
                effectiveDictLang === lang.code
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-ink-light/70 dark:text-ink-dark/70 hover:text-ink-light dark:hover:text-ink-dark"
              }`}
            >
              {lang.code.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setDemoError("");
            }}
            maxLength={MAX_SEARCH_QUERY_LENGTH + 20}
            placeholder={t.landing.demoPlaceholder}
            disabled={remaining <= 0}
            className="w-full h-12 rounded-xl border border-primary/25 dark:border-primary/20 bg-bg-light dark:bg-bg-dark pl-10 pr-4 text-sm sm:text-base text-ink-light dark:text-ink-dark placeholder:text-ink-light/45 dark:placeholder:text-ink-dark/45 focus:outline-none focus:ring-2 focus:ring-primary/60 disabled:opacity-55"
          />
        </div>
        <button
          type="submit"
          disabled={remaining <= 0 || !query.trim()}
          className="h-12 px-6 rounded-xl bg-primary hover:bg-primary-hover text-primary-foreground text-sm sm:text-base font-bold shadow-sm hover:shadow transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
        >
          {t.landing.demoButton}
        </button>
      </form>

      {demoError && (
        <p
          role="alert"
          className="mt-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300"
        >
          {demoError}
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-light/65 dark:text-ink-dark/65">
        <span>
          {t.landing.searchesRemaining}:{" "}
          <strong className="text-ink-light dark:text-ink-dark tabular-nums">
            {remaining} / {MAX_DEMO_SEARCHES}
          </strong>
        </span>
        <Link
          href="/search"
          className="inline-flex min-h-12 sm:min-h-0 items-center gap-1 font-bold text-amber-700 dark:text-primary hover:underline"
        >
          <span>{t.landing.openFullSearch}</span>
          <ArrowRight className="size-3.5" />
        </Link>
      </div>

      {remaining <= 0 && (
        <div className="mt-4 rounded-xl border border-primary/35 bg-primary/10 p-3.5 text-xs sm:text-sm">
          <p className="font-bold text-ink-light dark:text-ink-dark">
            {t.landing.demoLimitReached}
          </p>
          <p className="mt-1 text-ink-light/75 dark:text-ink-dark/75">
            {t.landing.demoLimitHint}
          </p>
        </div>
      )}

      {/* Demo Loading / Error / Results */}
      {demoLoadError ? (
        <div className="mt-4">
          <ErrorRetryPanel
            message={demoLoadError}
            onRetry={() => executeDemoSearch(query, false)}
            onDismiss={() => setDemoLoadError(null)}
          />
        </div>
      ) : isSearchingDemo ? (
        <div
          role="status"
          aria-busy="true"
          aria-live="polite"
          className="mt-4 rounded-xl border border-primary/20 bg-bg-light/70 dark:bg-bg-dark/70 overflow-hidden"
        >
          <div className="border-b border-primary/15 px-3.5 py-2.5">
            <OperationProgressBar
              label={t.loading.searchingWords}
              progress={demoProgress}
              estimatedRemainingMs={demoRemainingMs}
              compact
            />
          </div>
          <div aria-hidden="true" className="divide-y divide-primary/12">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="p-3.5 space-y-2 animate-pulse motion-reduce:animate-none"
              >
                <div className="flex items-center gap-2">
                  <div className="h-4 w-20 rounded bg-primary/25" />
                  <div className="h-4 w-12 rounded bg-primary/15" />
                </div>
                <div className="h-3 w-3/4 rounded bg-primary/12" />
              </div>
            ))}
          </div>
          <span className="sr-only">{t.loading.searchingWords}</span>
        </div>
      ) : results !== null && (
        <div className="mt-4 rounded-xl border border-primary/20 bg-bg-light/70 dark:bg-bg-dark/70 overflow-hidden">
          {results.length === 0 ? (
            <p className="p-4 text-center text-sm text-ink-light/70 dark:text-ink-dark/70">
              {t.landing.demoNoResults}
            </p>
          ) : (
            <ul className="divide-y divide-primary/15">
              {results.map((item) => {
                const matchText =
                  item.matchReason === "fuzzy" &&
                  item.similarityScore !== undefined
                    ? `${matchLabel(item.matchReason)} · ${t.searchPage.fuzzySimilarity.replace(
                        "{pct}",
                        String(Math.round(item.similarityScore * 100))
                      )}`
                    : matchLabel(item.matchReason);

                return (
                  <li key={item.id} className="p-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-base tracking-wide text-ink-light dark:text-ink-dark">
                        <HighlightedWord
                          word={item.word}
                          query={executedDemoQuery}
                          matchReason={item.matchReason}
                        />
                      </span>
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${freqClass(
                          item.frequencyTier
                        )}`}
                      >
                        {freqLabel(item.frequencyTier)}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${matchBadgeClass(
                          item.matchReason
                        )}`}
                      >
                        {matchText}
                      </span>
                    </div>
                    <div className="mt-1 space-y-1">
                      {item.meanings.map((meaning, idx) => (
                        <p
                          key={idx}
                          className="text-xs sm:text-sm text-ink-light/75 dark:text-ink-dark/75 line-clamp-2"
                        >
                          <HighlightedMeaning
                            text={meaning}
                            query={executedDemoQuery}
                            matchReason={item.matchReason}
                          />
                        </p>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Word of the Day */}
      {(() => {
        const wotdWord = MOCK_WORD_OF_THE_DAY.word;
        if (!wotdWord) return null;
        const wotdLetters = Array.from(wotdWord);
        const wotdMeaning =
          locale === "sl"
            ? MOCK_WORD_OF_THE_DAY.meaningSl
            : MOCK_WORD_OF_THE_DAY.meaningEn;

        return (
          <div className="mt-6 pt-6 border-t border-primary/15 text-center">
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-ink-light/65 dark:text-ink-dark/65">
              <span className="font-bold text-amber-800 dark:text-primary">
                {t.landing.wordOfTheDay}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {MOCK_WORD_OF_THE_DAY.languageCode.toUpperCase()}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {t.landing.lettersCount.replace(
                  "{count}",
                  String(wotdLetters.length)
                )}
              </span>
            </div>

            <div
              role="group"
              aria-label={`${t.landing.wordOfTheDay}: ${wotdWord}`}
              className="mt-3.5 flex flex-wrap items-center justify-center gap-1 sm:gap-1.5"
            >
              <span className="sr-only">{wotdWord}</span>
              {wotdLetters.map((letter, idx) => (
                <span
                  key={`${letter}-${idx}`}
                  aria-hidden="true"
                  className="relative inline-flex size-8 sm:size-10 items-center justify-center rounded-md border border-primary/45 dark:border-primary/40 bg-bg-light dark:bg-bg-dark text-sm sm:text-lg font-bold text-ink-light dark:text-primary shadow-[0_2px_0_0_rgba(247,209,85,0.35)] dark:shadow-[0_2px_0_0_rgba(247,209,85,0.2)] transition-transform duration-150 hover:-translate-y-0.5 motion-reduce:transition-none select-none"
                >
                  {idx === 0 && (
                    <span className="absolute top-0.5 left-1 text-[8px] sm:text-[9px] font-semibold leading-none text-ink-light/45 dark:text-primary/60 tabular-nums">
                      1
                    </span>
                  )}
                  {letter}
                </span>
              ))}
            </div>

            <p className="mt-3.5 text-xs sm:text-sm leading-relaxed text-ink-light/75 dark:text-ink-dark/75 max-w-md mx-auto">
              {wotdMeaning}
            </p>

            <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
              <Link
                href={`/search?q=${encodeURIComponent(
                  wotdWord
                )}&lang=${encodeURIComponent(
                  MOCK_WORD_OF_THE_DAY.languageCode
                )}`}
                className="inline-flex min-h-12 sm:min-h-10 items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-4 py-2 text-xs sm:text-sm font-bold text-primary-foreground shadow-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
              >
                <Search className="size-4 shrink-0" />
                <span>{t.landing.tryInSolver}</span>
              </Link>
              <Link
                href={`/forum?discuss=${encodeURIComponent(
                  wotdWord
                )}&lang=${encodeURIComponent(
                  MOCK_WORD_OF_THE_DAY.languageCode
                )}`}
                className="inline-flex min-h-12 sm:min-h-10 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark hover:border-primary hover:bg-primary/10 px-4 py-2 text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
              >
                <MessageSquare className="size-4 shrink-0 text-amber-700 dark:text-primary" />
                <span>{t.landing.discussInForum}</span>
              </Link>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
