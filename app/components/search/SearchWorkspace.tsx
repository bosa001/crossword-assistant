"use client";

import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  Ban,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { HighlightedMeaning, HighlightedWord } from "./HighlightedSearchText";
import { ErrorRetryPanel } from "@/app/components/common/LoadingIndicators";
import { PullToRefresh } from "@/app/components/common/PullToRefresh";
import { SearchResultsSkeleton } from "@/app/components/common/Skeletons";
import { SwipeToDeleteRow } from "@/app/components/common/SwipeToDeleteRow";
import { UpgradePlanModal } from "@/app/components/dashboard/UpgradePlanModal";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useGlobalLoading } from "@/lib/loading/LoadingContext";
import {
  computeProgressPercent,
  estimateSearchOperationMs,
} from "@/lib/loading/progress";
import {
  getActiveLanguages,
  resolveLocaleSyncedDictionaryLanguage,
} from "@/lib/config/dictionaryConfig";
import { useDictionaryConfig } from "@/lib/config/useDictionaryConfig";
import {
  FREE_MONTHLY_SUBMISSION_LIMIT,
  getUserDailySearchStorageKey,
  incrementUserSearchMetrics,
} from "@/lib/dashboard/store";
import { notifyDictionaryPulseUpdated } from "@/lib/dictionary/pulseClient";
import { formatRelativeTimePair } from "@/lib/forum/store";
import { useLiveNowMs } from "@/lib/forum/useForumStore";
import {
  extractSuggestibleWord,
  getWordHighlightSegments,
  hasCombinedAndOperator,
  hasWildcard,
  inferPatternLength,
} from "@/lib/search/engine";
import {
  DEFAULT_SEARCH_PREFERENCES,
  removeSearchHistoryItemFromList,
  saveSearchHistory,
  saveSearchPreferences,
  upsertSearchHistoryItem,
} from "@/lib/search/preferences";
import { useSearchHistory } from "@/lib/search/useSearchHistory";
import {
  MAX_EXCLUDE_INPUT_LENGTH,
  MAX_SEARCH_QUERY_LENGTH,
  hasActiveSearchFilters,
  safeJsonParse,
  sanitizeTextInput,
  validateSearchFiltersInput,
  validateSearchQueryInput,
} from "@/lib/security/validation";
import type { UiLocale } from "@/lib/i18n/types";
import type {
  DictionaryPulseStats,
  FrequencyTier,
  MatchReason,
  SearchFilterPreferences,
  SearchHistoryItem,
  SearchResultItem,
} from "@/lib/types/domain";

const GUEST_STORAGE_KEY = "ca-demo-searches";
const PAGE_SIZE_KEY = "ca-search-page-size";

interface LiveSearchApiResponse {
  ok?: boolean;
  error?: string;
  results?: SearchResultItem[];
  totalCount?: number;
  pulseStats?: DictionaryPulseStats | null;
}

interface SubmissionsQuotaApiResponse {
  ok?: boolean;
  monthlyUsed?: number;
}

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

interface SearchWorkspaceProps {
  onLanguageChange?: (languageCode: string) => void;
}

export function SearchWorkspace({
  onLanguageChange,
}: SearchWorkspaceProps = {}) {
  const { locale, t } = useI18n();
  const { user } = useAuth();
  const { startTask, updateTask, finishTask } = useGlobalLoading();
  const dictConfig = useDictionaryConfig();
  const activeLanguages = useMemo(
    () => getActiveLanguages(dictConfig),
    [dictConfig]
  );
  const historyItems = useSearchHistory();
  const nowMs = useLiveNowMs();
  const [monthlySubmissionsUsed, setMonthlySubmissionsUsed] = useState<
    number | null
  >(null);

  useEffect(() => {
    if (!user || user.planTier === "paid") {
      return;
    }
    const controller = new AbortController();
    let active = true;

    fetch("/api/dictionary/submissions", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const contentType = res.headers.get("content-type") ?? "";
        if (!res.ok || !contentType.includes("application/json")) return;
        const data = (await res.json()) as SubmissionsQuotaApiResponse;
        if (
          active &&
          !controller.signal.aborted &&
          data.ok &&
          typeof data.monthlyUsed === "number"
        ) {
          setMonthlySubmissionsUsed(data.monthlyUsed);
        }
      })
      .catch(() => {
        // Keep optimistic free quota if check is unavailable
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [user]);

  const canSubmit = useMemo(() => {
    if (!user) return false;
    if (user.planTier === "paid") return true;
    return (monthlySubmissionsUsed ?? 0) < FREE_MONTHLY_SUBMISSION_LIMIT;
  }, [user, monthlySubmissionsUsed]);

  const searchAbortRef = useRef<AbortController | null>(null);
  const progressIntervalRef = useRef<number | null>(null);
  const defaultLangRef = useRef<string>(user?.defaultLanguageCode || "en");
  const localeRef = useRef<UiLocale>(locale);
  const activeLanguagesRef = useRef(activeLanguages);

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialUrlRequest = useMemo(() => {
    const rawQ = searchParams.get("q");
    if (!rawQ) return null;
    const cleanedQuery = sanitizeTextInput(rawQ, {
      maxLength: MAX_SEARCH_QUERY_LENGTH,
    });
    if (!cleanedQuery) return null;
    const rawLang = searchParams.get("lang")?.trim().toLowerCase() || "";
    const resolvedLang = activeLanguages.some((l) => l.code === rawLang)
      ? rawLang
      : null;
    return {
      query: cleanedQuery,
      lang: resolvedLang,
    };
  }, [searchParams, activeLanguages]);

  const urlRequestKey = initialUrlRequest
    ? `${initialUrlRequest.lang ?? ""}:${initialUrlRequest.query}`
    : null;
  const [handledUrlKey, setHandledUrlKey] = useState<string | null>(
    urlRequestKey
  );

  const [dictLang, setDictLang] = useState<string>(() =>
    initialUrlRequest?.lang
      ? initialUrlRequest.lang
      : resolveLocaleSyncedDictionaryLanguage({
          activeLanguages,
          currentLanguageCode: user?.defaultLanguageCode || "en",
          websiteLocale: locale,
        })
  );
  const [lastSyncedLocale, setLastSyncedLocale] = useState<UiLocale>(locale);
  const effectiveDictLang = activeLanguages.some((l) => l.code === dictLang)
    ? dictLang
    : (activeLanguages[0]?.code ?? dictLang);

  useEffect(() => {
    onLanguageChange?.(effectiveDictLang);
  }, [effectiveDictLang, onLanguageChange]);
  const [query, setQuery] = useState<string>(
    () => initialUrlRequest?.query ?? ""
  );
  const [exactLength, setExactLength] = useState<string>(() => {
    const inferred = initialUrlRequest
      ? inferPatternLength(initialUrlRequest.query)
      : null;
    return inferred !== null ? String(inferred) : "";
  });
  const [isLengthAutoInferred, setIsLengthAutoInferred] = useState<boolean>(
    () =>
      initialUrlRequest
        ? inferPatternLength(initialUrlRequest.query) !== null
        : false
  );
  const [minFreq, setMinFreq] = useState<string>("");
  const [maxFreq, setMaxFreq] = useState<string>("");
  const [excludeInput, setExcludeInput] = useState<string>("");
  const [includeFuzzy, setIncludeFuzzy] = useState<boolean>(true);

  const [results, setResults] = useState<SearchResultItem[] | null>(null);
  const [executedQuery, setExecutedQuery] = useState<string>("");
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchProgress, setSearchProgress] = useState<number>(0);
  const [searchRemainingMs, setSearchRemainingMs] = useState<number>(0);
  const [searchPhaseText, setSearchPhaseText] = useState<string>("");
  const [searchLoadError, setSearchLoadError] = useState<string | null>(null);
  const [lastAttemptParams, setLastAttemptParams] = useState<{
    queryText: string;
    languageCode: string;
    exactLenStr: string;
    minFreqStr: string;
    maxFreqStr: string;
    excludeStr: string;
    fuzzy: boolean;
    chargeQuota: boolean;
    recordHistory: boolean;
  } | null>(null);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [usedToday, setUsedToday] = useState<number>(0);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string>("");

  const dailyLimit = !user ? 2 : user.planTier === "paid" ? Infinity : 10;
  const storageKey = user
    ? getUserDailySearchStorageKey(user.id)
    : GUEST_STORAGE_KEY;

  const [hasUrlLangOverride, setHasUrlLangOverride] = useState<boolean>(() =>
    Boolean(initialUrlRequest?.lang)
  );

  useEffect(() => {
    defaultLangRef.current = user?.defaultLanguageCode || "en";
  }, [user?.defaultLanguageCode]);

  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    activeLanguagesRef.current = activeLanguages;
  }, [activeLanguages]);

  if (initialUrlRequest && urlRequestKey !== handledUrlKey) {
    setHandledUrlKey(urlRequestKey);
    if (initialUrlRequest.lang) {
      setHasUrlLangOverride(true);
      setDictLang(initialUrlRequest.lang);
    }
    setQuery(initialUrlRequest.query);
    setSearchError("");
    const inferred = inferPatternLength(initialUrlRequest.query);
    if (inferred !== null) {
      setExactLength(String(inferred));
      setIsLengthAutoInferred(true);
    } else {
      setExactLength("");
      setIsLengthAutoInferred(false);
    }
  } else if (!initialUrlRequest && handledUrlKey !== null) {
    setHandledUrlKey(null);
  }

  if (locale !== lastSyncedLocale) {
    setLastSyncedLocale(locale);
    const nextLang = resolveLocaleSyncedDictionaryLanguage({
      activeLanguages,
      currentLanguageCode: dictLang,
      websiteLocale: locale,
    });
    if (nextLang !== dictLang) {
      setDictLang(nextLang);
    }
  }

  useEffect(() => {
    if (searchParams.get("q")) {
      router.replace(pathname, { scroll: false });
    }
  }, [searchParams, router, pathname]);

  // Hydrate user language preference (only when website locale is not an active dictionary language), daily search quota, and page size
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const websiteLocaleIsActive = activeLanguages.some(
        (l) => l.code.toLowerCase() === locale.toLowerCase()
      );
      if (
        !hasUrlLangOverride &&
        !websiteLocaleIsActive &&
        user?.defaultLanguageCode &&
        activeLanguages.some((l) => l.code === user.defaultLanguageCode)
      ) {
        setDictLang(user.defaultLanguageCode);
      }

      try {
        const rawQuota = window.localStorage.getItem(storageKey);
        if (rawQuota) {
          const parsed = safeJsonParse<{ date?: unknown; count?: unknown }>(
            rawQuota,
            "search-quota"
          );
          if (
            parsed &&
            parsed.date === getTodayKey() &&
            typeof parsed.count === "number" &&
            Number.isFinite(parsed.count) &&
            parsed.count >= 0
          ) {
            setUsedToday(parsed.count);
          } else {
            setUsedToday(0);
          }
        } else {
          setUsedToday(0);
        }

        const rawPageSize = window.localStorage.getItem(PAGE_SIZE_KEY);
        if (rawPageSize) {
          const n = Number(rawPageSize);
          if ([5, 10, 20, 50].includes(n)) setPageSize(n);
        }
      } catch {
        // ignore storage errors
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [
    storageKey,
    user?.defaultLanguageCode,
    hasUrlLangOverride,
    activeLanguages,
    locale,
  ]);

  // Reset search query, results, and filters when leaving /search (including Next.js <Activity> hide)
  useLayoutEffect(() => {
    return () => {
      if (searchAbortRef.current) {
        searchAbortRef.current.abort();
        searchAbortRef.current = null;
      }
      if (progressIntervalRef.current !== null) {
        window.clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
      finishTask("search-query");
      setDictLang(
        resolveLocaleSyncedDictionaryLanguage({
          activeLanguages: activeLanguagesRef.current,
          currentLanguageCode: defaultLangRef.current,
          websiteLocale: localeRef.current,
        })
      );
      setLastSyncedLocale(localeRef.current);
      setQuery("");
      setExecutedQuery("");
      setExactLength("");
      setIsLengthAutoInferred(false);
      setMinFreq("");
      setMaxFreq("");
      setExcludeInput("");
      setIncludeFuzzy(true);
      setResults(null);
      setIsSearching(false);
      setSearchProgress(0);
      setSearchRemainingMs(0);
      setSearchPhaseText("");
      setSearchLoadError(null);
      setLastAttemptParams(null);
      setPage(1);
      setShowAdvancedFilters(false);
      setUpgradeModalOpen(false);
      setSearchError("");
      setHandledUrlKey(null);
      setHasUrlLangOverride(false);
      saveSearchPreferences(DEFAULT_SEARCH_PREFERENCES);
    };
  }, [finishTask]);

  const persistPrefs = (patch: Partial<SearchFilterPreferences>) => {
    const next: SearchFilterPreferences = {
      exactLength: patch.exactLength ?? exactLength,
      minFreq: patch.minFreq ?? minFreq,
      maxFreq: patch.maxFreq ?? maxFreq,
      excludeInput: patch.excludeInput ?? excludeInput,
      includeFuzzy: patch.includeFuzzy ?? includeFuzzy,
    };
    saveSearchPreferences(next);
  };

  const remaining =
    dailyLimit === Infinity ? Infinity : Math.max(0, dailyLimit - usedToday);

  const hasFilterInput = useMemo(
    () =>
      (exactLength.trim() !== "" && Number(exactLength) !== 0) ||
      minFreq.trim() !== "" ||
      maxFreq.trim() !== "" ||
      excludeInput.split(",").some((term) => term.trim().length > 0),
    [exactLength, minFreq, maxFreq, excludeInput]
  );

  const triggerSearchExecution = async (opts: {
    queryText: string;
    languageCode: string;
    exactLenStr: string;
    minFreqStr: string;
    maxFreqStr: string;
    excludeStr: string;
    fuzzy: boolean;
    chargeQuota: boolean;
    recordHistory: boolean;
  }) => {
    const filterCheck = validateSearchFiltersInput(
      {
        exactLengthStr: opts.exactLenStr,
        minFreqStr: opts.minFreqStr,
        maxFreqStr: opts.maxFreqStr,
        excludeStr: opts.excludeStr,
      },
      "search-filters"
    );
    if (!filterCheck.ok) {
      setSearchError(
        filterCheck.errorCode === "unsafe_input"
          ? t.searchPage.validationUnsafeInput
          : t.searchPage.validationInvalidFilters
      );
      return;
    }

    const hasActiveFilters = hasActiveSearchFilters(filterCheck.value);
    const queryCheck = validateSearchQueryInput(opts.queryText, "search-page", {
      allowEmpty: hasActiveFilters,
    });
    if (!queryCheck.ok) {
      if (queryCheck.errorCode === "empty_query") {
        return;
      }
      if (queryCheck.errorCode === "query_too_long") {
        setSearchError(t.searchPage.validationQueryTooLong);
      } else if (queryCheck.errorCode === "too_many_wildcards") {
        setSearchError(t.searchPage.validationTooManyWildcards);
      } else {
        setSearchError(t.searchPage.validationUnsafeInput);
      }
      return;
    }

    if (opts.chargeQuota && remaining !== Infinity && remaining <= 0) return;

    setSearchError("");
    setSearchLoadError(null);
    setLastAttemptParams(opts);
    const trimmed = queryCheck.value;
    const effectiveFuzzy = opts.fuzzy && !hasCombinedAndOperator(trimmed);

    const estimatedMs = estimateSearchOperationMs({
      query: trimmed,
      includeFuzzy: effectiveFuzzy,
      hasFilters: hasActiveFilters,
      dictionarySize: 200,
    });

    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
    if (progressIntervalRef.current !== null) {
      window.clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }

    const controller = new AbortController();
    searchAbortRef.current = controller;

    setIsSearching(true);
    setSearchProgress(12);
    setSearchRemainingMs(estimatedMs);
    setSearchPhaseText(t.loading.searchingWords);
    startTask("search-query", t.loading.searchingWords, estimatedMs);

    let elapsed = 0;
    progressIntervalRef.current = window.setInterval(() => {
      elapsed += 60;
      const pct = computeProgressPercent(elapsed, estimatedMs);
      const rem = Math.max(0, estimatedMs - elapsed);
      setSearchProgress(pct);
      setSearchRemainingMs(rem);
      if (pct >= 72) {
        setSearchPhaseText(t.loading.loadingResults);
        updateTask("search-query", pct, t.loading.loadingResults);
      } else if (pct >= 38 && hasActiveFilters) {
        setSearchPhaseText(t.loading.filteringResults);
        updateTask("search-query", pct, t.loading.filteringResults);
      } else {
        updateTask("search-query", pct, t.loading.searchingWords);
      }
    }, 60);

    try {
      const res = await fetch("/api/dictionary/search", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        signal: controller.signal,
        body: JSON.stringify({
          query: trimmed,
          languageCode: opts.languageCode,
          exactLength: filterCheck.value.exactLength,
          minFreq: filterCheck.value.minFreq,
          maxFreq: filterCheck.value.maxFreq,
          excludeTerms: filterCheck.value.excludeTerms,
          includeFuzzy: effectiveFuzzy,
          limit: 200,
          logSearch: opts.chargeQuota,
          pulseLanguageCode: opts.languageCode,
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        throw new Error("invalid_response");
      }

      const data = (await res.json()) as LiveSearchApiResponse;
      if (!res.ok || !data.ok || !Array.isArray(data.results)) {
        throw new Error(data.error || "search_failed");
      }

      if (controller.signal.aborted) return;

      if (progressIntervalRef.current !== null) {
        window.clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }

      const found = data.results;
      setResults(found);
      setExecutedQuery(trimmed);
      setPage(1);
      setSearchProgress(100);
      setSearchRemainingMs(0);
      setIsSearching(false);
      finishTask("search-query");

      if (opts.recordHistory) {
        const nextHistory = upsertSearchHistoryItem(historyItems, {
          query: trimmed,
          languageCode: opts.languageCode,
          exactLength: filterCheck.value.exactLength,
          minFreq: filterCheck.value.minFreq,
          maxFreq: filterCheck.value.maxFreq,
          excludeTerms: filterCheck.value.excludeTerms,
          includeFuzzy: opts.fuzzy,
          resultCount: found.length,
          createdAt: new Date().toISOString(),
        });
        saveSearchHistory(nextHistory);
      }

      if (opts.chargeQuota) {
        notifyDictionaryPulseUpdated(data.pulseStats ?? undefined);

        if (user) {
          incrementUserSearchMetrics(user.id);
        }

        if (dailyLimit !== Infinity) {
          const nextUsed = usedToday + 1;
          setUsedToday(nextUsed);
          try {
            window.localStorage.setItem(
              storageKey,
              JSON.stringify({ date: getTodayKey(), count: nextUsed })
            );
          } catch {
            // ignore storage errors
          }
        }
      }
    } catch {
      if (controller.signal.aborted) return;
      if (progressIntervalRef.current !== null) {
        window.clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
      setIsSearching(false);
      setSearchProgress(0);
      setSearchRemainingMs(0);
      setSearchLoadError(t.loading.searchLoadError);
      finishTask("search-query");
    }
  };

  const runSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void triggerSearchExecution({
      queryText: query,
      languageCode: effectiveDictLang,
      exactLenStr: exactLength,
      minFreqStr: minFreq,
      maxFreqStr: maxFreq,
      excludeStr: excludeInput,
      fuzzy: includeFuzzy,
      chargeQuota: true,
      recordHistory: true,
    });
  };

  const handleQueryChange = (nextQuery: string) => {
    setQuery(nextQuery);
    setSearchError("");
    const inferred = inferPatternLength(nextQuery);
    if (inferred !== null && (exactLength === "" || isLengthAutoInferred)) {
      const nextLen = String(inferred);
      setExactLength(nextLen);
      setIsLengthAutoInferred(true);
      persistPrefs({ exactLength: nextLen });
    } else if (inferred === null && isLengthAutoInferred) {
      setExactLength("");
      setIsLengthAutoInferred(false);
      persistPrefs({ exactLength: "" });
    }
  };

  const handleExactLengthChange = (val: string) => {
    setExactLength(val);
    setSearchError("");
    setIsLengthAutoInferred(false);
    persistPrefs({ exactLength: val });
  };

  const handleMinFreqChange = (val: string) => {
    setMinFreq(val);
    setSearchError("");
    persistPrefs({ minFreq: val });
  };

  const handleMaxFreqChange = (val: string) => {
    setMaxFreq(val);
    setSearchError("");
    persistPrefs({ maxFreq: val });
  };

  const handleExcludeChange = (val: string) => {
    setExcludeInput(val);
    setSearchError("");
    persistPrefs({ excludeInput: val });
  };

  const handleIncludeFuzzyChange = (checked: boolean) => {
    setIncludeFuzzy(checked);
    setSearchError("");
    persistPrefs({ includeFuzzy: checked });
  };

  const reFilterIfResultsPresent = (nextFilters: {
    exactLenStr: string;
    minFreqStr: string;
    maxFreqStr: string;
    excludeStr: string;
    fuzzy: boolean;
  }) => {
    if (results === null) return;
    const nextHasFilters =
      (nextFilters.exactLenStr.trim() !== "" &&
        Number(nextFilters.exactLenStr) !== 0) ||
      nextFilters.minFreqStr.trim() !== "" ||
      nextFilters.maxFreqStr.trim() !== "" ||
      nextFilters.excludeStr.split(",").some((term) => term.trim().length > 0);
    if (query.trim() || nextHasFilters) {
      void triggerSearchExecution({
        queryText: query.trim(),
        languageCode: effectiveDictLang,
        exactLenStr: nextFilters.exactLenStr,
        minFreqStr: nextFilters.minFreqStr,
        maxFreqStr: nextFilters.maxFreqStr,
        excludeStr: nextFilters.excludeStr,
        fuzzy: nextFilters.fuzzy,
        chargeQuota: false,
        recordHistory: false,
      });
    } else {
      setResults(null);
      setExecutedQuery("");
      setPage(1);
    }
  };

  const handleResetFilters = () => {
    setExactLength("");
    setIsLengthAutoInferred(false);
    setMinFreq("");
    setMaxFreq("");
    setExcludeInput("");
    setIncludeFuzzy(true);
    setSearchError("");
    saveSearchPreferences(DEFAULT_SEARCH_PREFERENCES);
    reFilterIfResultsPresent({
      exactLenStr: "",
      minFreqStr: "",
      maxFreqStr: "",
      excludeStr: "",
      fuzzy: true,
    });
  };

  const handlePageSizeChange = (nextSize: number) => {
    setPageSize(nextSize);
    setPage(1);
    try {
      window.localStorage.setItem(PAGE_SIZE_KEY, String(nextSize));
    } catch {
      // ignore
    }
  };

  const handleApplyHistoryItem = (item: SearchHistoryItem) => {
    const nextExact = item.exactLength ? String(item.exactLength) : "";
    const nextMin = item.minFreq !== undefined ? String(item.minFreq) : "";
    const nextMax = item.maxFreq !== undefined ? String(item.maxFreq) : "";
    const nextExclude = item.excludeTerms.join(", ");

    setDictLang(item.languageCode);
    setQuery(item.query);
    setExactLength(nextExact);
    setIsLengthAutoInferred(
      inferPatternLength(item.query) !== null &&
        nextExact === String(inferPatternLength(item.query))
    );
    setMinFreq(nextMin);
    setMaxFreq(nextMax);
    setExcludeInput(nextExclude);
    setIncludeFuzzy(item.includeFuzzy);

    saveSearchPreferences({
      exactLength: nextExact,
      minFreq: nextMin,
      maxFreq: nextMax,
      excludeInput: nextExclude,
      includeFuzzy: item.includeFuzzy,
    });

    void triggerSearchExecution({
      queryText: item.query,
      languageCode: item.languageCode,
      exactLenStr: nextExact,
      minFreqStr: nextMin,
      maxFreqStr: nextMax,
      excludeStr: nextExclude,
      fuzzy: item.includeFuzzy,
      chargeQuota: true,
      recordHistory: true,
    });
  };

  const activeFilterChips = useMemo(() => {
    const chips: {
      id: "length" | "minFreq" | "maxFreq" | "exclude" | "noFuzzy";
      label: string;
    }[] = [];

    if (exactLength && Number(exactLength) > 0) {
      chips.push({
        id: "length",
        label: t.searchPage.filterChipLength.replace("{n}", exactLength),
      });
    }
    if (minFreq !== "") {
      chips.push({
        id: "minFreq",
        label: t.searchPage.filterChipMinFreq.replace("{n}", minFreq),
      });
    }
    if (maxFreq !== "") {
      chips.push({
        id: "maxFreq",
        label: t.searchPage.filterChipMaxFreq.replace("{n}", maxFreq),
      });
    }
    if (excludeInput.trim()) {
      chips.push({
        id: "exclude",
        label: t.searchPage.filterChipExclude.replace(
          "{terms}",
          excludeInput.trim()
        ),
      });
    }
    if (!includeFuzzy) {
      chips.push({
        id: "noFuzzy",
        label: t.searchPage.filterChipNoFuzzy,
      });
    }
    return chips;
  }, [exactLength, minFreq, maxFreq, excludeInput, includeFuzzy, t]);

  const handleRemoveFilterChip = (
    id: "length" | "minFreq" | "maxFreq" | "exclude" | "noFuzzy"
  ) => {
    if (id === "length") {
      setExactLength("");
      setIsLengthAutoInferred(false);
      persistPrefs({ exactLength: "" });
      reFilterIfResultsPresent({
        exactLenStr: "",
        minFreqStr: minFreq,
        maxFreqStr: maxFreq,
        excludeStr: excludeInput,
        fuzzy: includeFuzzy,
      });
      return;
    }
    if (id === "minFreq") {
      setMinFreq("");
      persistPrefs({ minFreq: "" });
      reFilterIfResultsPresent({
        exactLenStr: exactLength,
        minFreqStr: "",
        maxFreqStr: maxFreq,
        excludeStr: excludeInput,
        fuzzy: includeFuzzy,
      });
      return;
    }
    if (id === "maxFreq") {
      setMaxFreq("");
      persistPrefs({ maxFreq: "" });
      reFilterIfResultsPresent({
        exactLenStr: exactLength,
        minFreqStr: minFreq,
        maxFreqStr: "",
        excludeStr: excludeInput,
        fuzzy: includeFuzzy,
      });
      return;
    }
    if (id === "exclude") {
      setExcludeInput("");
      persistPrefs({ excludeInput: "" });
      reFilterIfResultsPresent({
        exactLenStr: exactLength,
        minFreqStr: minFreq,
        maxFreqStr: maxFreq,
        excludeStr: "",
        fuzzy: includeFuzzy,
      });
      return;
    }
    setIncludeFuzzy(true);
    persistPrefs({ includeFuzzy: true });
    reFilterIfResultsPresent({
      exactLenStr: exactLength,
      minFreqStr: minFreq,
      maxFreqStr: maxFreq,
      excludeStr: excludeInput,
      fuzzy: true,
    });
  };

  const totalResults = results?.length ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize));
  const safePage = Math.min(page, totalPages);

  const pagedResults = useMemo(() => {
    if (!results) return [];
    const start = (safePage - 1) * pageSize;
    return results.slice(start, start + pageSize);
  }, [results, safePage, pageSize]);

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

  const hasWildcardHighlights = pagedResults.some(
    (item) =>
      (item.matchReason === "pattern" ||
        (item.matchReason === "word_and_meaning" &&
          hasWildcard(executedQuery))) &&
      getWordHighlightSegments(item.word, executedQuery, item.matchReason).some(
        (seg) => seg.kind === "matched" || seg.kind === "wildcard"
      )
  );
  const hasFuzzyHighlights = pagedResults.some(
    (item) => item.matchReason === "fuzzy"
  );

  const fromIdx = totalResults === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const toIdx = Math.min(safePage * pageSize, totalResults);

  const handlePullRefresh = async () => {
    if (typeof window !== "undefined" && !window.navigator.onLine) {
      throw new Error(t.loading.offlineRefreshError);
    }
    startTask("search-refresh", t.loading.refreshing, 350);
    await new Promise((resolve) => window.setTimeout(resolve, 260));
    finishTask("search-refresh");
    if ((query.trim() || hasFilterInput) && results !== null) {
      void triggerSearchExecution({
        queryText: query,
        languageCode: effectiveDictLang,
        exactLenStr: exactLength,
        minFreqStr: minFreq,
        maxFreqStr: maxFreq,
        excludeStr: excludeInput,
        fuzzy: includeFuzzy,
        chargeQuota: false,
        recordHistory: false,
      });
    }
  };

  return (
    <PullToRefresh onRefresh={handlePullRefresh}>
      <div className="space-y-6">
      {/* Header + Quota */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-light dark:text-ink-dark flex items-center gap-2">
            <Search className="size-5 text-primary" />
            <span>{t.searchPage.title}</span>
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-ink-light/70 dark:text-ink-dark/70">
            {t.searchPage.subtitle}
          </p>
        </div>

        <div className="rounded-xl border border-primary/25 bg-surface-light dark:bg-surface-dark px-3.5 py-2 text-xs font-medium tabular-nums whitespace-nowrap">
          <span className="text-ink-light/65 dark:text-ink-dark/65">
            {t.searchPage.dailyQuotaLabel}:{" "}
          </span>
          <strong className="text-amber-700 dark:text-primary">
            {remaining === Infinity
              ? t.searchPage.unlimited
              : `${remaining} / ${dailyLimit}`}
          </strong>
        </div>
      </div>

      {/* Main Search Form */}
      <form
        onSubmit={runSearch}
        className="flex flex-col sm:flex-row gap-3 rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-4 shadow-sm"
      >
        <select
          value={effectiveDictLang}
          onChange={(e) => setDictLang(e.target.value)}
          aria-label="Dictionary language"
          className="h-12 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60 sm:w-44"
        >
          {activeLanguages.map((lang) => (
            <option key={lang.code} value={lang.code}>
              {lang.name} ({lang.code.toUpperCase()})
            </option>
          ))}
        </select>

        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
          <input
            type="text"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            maxLength={MAX_SEARCH_QUERY_LENGTH + 20}
            placeholder={t.searchPage.placeholder}
            disabled={remaining !== Infinity && remaining <= 0}
            className="w-full h-12 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-11 text-sm sm:text-base text-ink-light dark:text-ink-dark placeholder:text-ink-light/45 dark:placeholder:text-ink-dark/45 focus:outline-none focus:ring-2 focus:ring-primary/60 disabled:opacity-55"
          />
          {query.length > 0 && !(remaining !== Infinity && remaining <= 0) && (
            <button
              type="button"
              onClick={() => handleQueryChange("")}
              aria-label={t.searchPage.clearAllFilters}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-9 items-center justify-center rounded-lg text-ink-light/55 dark:text-ink-dark/55 hover:bg-primary/15 hover:text-ink-light dark:hover:text-ink-dark cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={
            (!query.trim() && !hasFilterInput) ||
            (remaining !== Infinity && remaining <= 0)
          }
          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-6 text-sm sm:text-base font-bold text-primary-foreground shadow-sm hover:shadow transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
        >
          <Search className="size-4" />
          <span>{t.searchPage.searchButton}</span>
        </button>
      </form>

      {searchError && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300"
        >
          {searchError}
        </div>
      )}

      {remaining !== Infinity && remaining <= 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/12 p-4 text-sm">
          <div className="min-w-0">
            <p className="font-bold text-ink-light dark:text-ink-dark">
              {t.searchPage.quotaReachedTitle}
            </p>
            <p className="mt-1 text-xs sm:text-sm text-ink-light/75 dark:text-ink-dark/75">
              {t.searchPage.quotaReachedDesc}
            </p>
          </div>
          {user ? (
            user.planTier === "free" && (
              <button
                type="button"
                onClick={() => setUpgradeModalOpen(true)}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary-hover px-4 text-xs sm:text-sm font-bold text-primary-foreground shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{t.dashboard.upgradeAction}</span>
                <ArrowUpRight className="size-4" />
              </button>
            )
          ) : (
            <Link
              href="/signup"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-primary hover:bg-primary-hover px-4 text-xs sm:text-sm font-bold text-primary-foreground shadow-sm transition-colors whitespace-nowrap"
            >
              {t.nav.signup}
            </Link>
          )}
        </div>
      )}

      {/* Advanced Filters */}
      <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark px-4 sm:px-5 py-2 sm:py-3.5 shadow-sm">
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setShowAdvancedFilters((prev) => !prev)}
            aria-expanded={showAdvancedFilters}
            aria-controls="advanced-filters-panel"
            className="flex min-h-12 sm:min-h-0 flex-1 items-center gap-2 py-1 text-left cursor-pointer group"
          >
            <SlidersHorizontal className="size-4 text-primary shrink-0" />
            <span className="text-sm font-bold text-ink-light dark:text-ink-dark group-hover:text-amber-700 dark:group-hover:text-primary transition-colors">
              {t.searchPage.advancedFilters}
            </span>
            {activeFilterChips.length > 0 && (
              <span className="text-xs font-bold text-amber-700 dark:text-primary tabular-nums">
                ({activeFilterChips.length})
              </span>
            )}
            <ChevronDown
              className={`size-4 text-ink-light/55 dark:text-ink-dark/55 transition-transform duration-200 ${
                showAdvancedFilters ? "rotate-180" : ""
              }`}
            />
          </button>
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex min-h-12 sm:min-h-0 items-center gap-1.5 px-2 text-xs font-semibold text-ink-light/70 dark:text-ink-dark/70 hover:text-amber-700 dark:hover:text-primary cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="size-3.5" />
            <span>{t.searchPage.resetFilters}</span>
          </button>
        </div>

        {showAdvancedFilters && (
          <div
            id="advanced-filters-panel"
            className="mt-3 sm:mt-4 pt-4 border-t border-primary/15"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-ink-light/80 dark:text-ink-dark/80">
                    {t.searchPage.wordLength}
                  </label>
                  {isLengthAutoInferred && (
                    <span className="text-[11px] font-semibold text-amber-700 dark:text-primary whitespace-nowrap">
                      {t.searchPage.autoLengthHint}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={exactLength}
                  onChange={(e) => handleExactLengthChange(e.target.value)}
                  placeholder={t.searchPage.wordLengthHint}
                  className="w-full h-12 sm:h-11 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1 text-ink-light/80 dark:text-ink-dark/80 tabular-nums">
                  {t.searchPage.freqRangeDynamic.replace(
                    "{days}",
                    String(dictConfig.rollingWindowDays)
                  )}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    min={0}
                    value={minFreq}
                    onChange={(e) => handleMinFreqChange(e.target.value)}
                    placeholder={t.searchPage.freqMin}
                    className="w-full h-12 sm:h-11 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                  <input
                    type="number"
                    min={0}
                    value={maxFreq}
                    onChange={(e) => handleMaxFreqChange(e.target.value)}
                    placeholder={t.searchPage.freqMax}
                    className="w-full h-12 sm:h-11 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold mb-1 text-ink-light/80 dark:text-ink-dark/80">
                  {t.searchPage.excludeLabel}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={excludeInput}
                    onChange={(e) => handleExcludeChange(e.target.value)}
                    maxLength={MAX_EXCLUDE_INPUT_LENGTH + 20}
                    placeholder={t.searchPage.excludePlaceholder}
                    className="w-full h-12 sm:h-11 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark pl-3 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                  <Ban className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 size-4 text-ink-light/35 dark:text-ink-dark/35" />
                </div>
              </div>

              <label className="flex min-h-12 sm:h-11 items-center gap-2.5 rounded-xl border border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 px-3.5 text-xs sm:text-sm font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeFuzzy}
                  onChange={(e) => handleIncludeFuzzyChange(e.target.checked)}
                  className="size-4 rounded border-primary/40 text-primary focus:ring-primary"
                />
                <span>{t.searchPage.includeFuzzy}</span>
              </label>
            </div>
          </div>
        )}

        {/* Active Interactive Filter Removal Controls */}
        {activeFilterChips.length > 0 && (
          <div className="mt-3.5 pt-3.5 border-t border-primary/15 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-ink-light/60 dark:text-ink-dark/60 mr-1">
              {t.searchPage.activeFiltersLabel}:
            </span>
            {activeFilterChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => handleRemoveFilterChip(chip.id)}
                className="inline-flex items-center gap-1.5 rounded-lg min-h-12 sm:min-h-8 px-3 sm:px-2.5 border border-primary/25 bg-bg-light dark:bg-bg-dark text-xs font-semibold text-ink-light dark:text-ink-dark hover:border-primary hover:bg-primary/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{chip.label}</span>
                <X className="size-3.5 text-ink-light/55 dark:text-ink-dark/55" />
              </button>
            ))}
            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-auto inline-flex min-h-12 sm:min-h-0 items-center px-2 text-xs font-bold text-amber-700 dark:text-primary hover:underline cursor-pointer whitespace-nowrap"
            >
              {t.searchPage.clearAllFilters}
            </button>
          </div>
        )}
      </section>

      {/* Results Area */}
      {searchLoadError ? (
        <ErrorRetryPanel
          message={searchLoadError}
          onRetry={() => {
            if (lastAttemptParams) {
              void triggerSearchExecution(lastAttemptParams);
            } else if (query.trim() || hasFilterInput) {
              void triggerSearchExecution({
                queryText: query,
                languageCode: effectiveDictLang,
                exactLenStr: exactLength,
                minFreqStr: minFreq,
                maxFreqStr: maxFreq,
                excludeStr: excludeInput,
                fuzzy: includeFuzzy,
                chargeQuota: false,
                recordHistory: false,
              });
            } else {
              setSearchLoadError(null);
            }
          }}
          onDismiss={() => setSearchLoadError(null)}
        />
      ) : isSearching ? (
        <SearchResultsSkeleton
          rows={Math.min(5, pageSize)}
          statusText={searchPhaseText || t.loading.searchingWords}
          progress={searchProgress}
          estimatedRemainingMs={searchRemainingMs}
        />
      ) : results === null ? (
        <div className="rounded-2xl border border-dashed border-primary/30 bg-surface-light/70 dark:bg-surface-dark/70 p-10 text-center">
          <p className="text-base font-bold text-ink-light dark:text-ink-dark">
            {t.searchPage.initialPromptTitle}
          </p>
          <p className="mt-1.5 text-sm text-ink-light/65 dark:text-ink-dark/65 max-w-md mx-auto">
            {t.searchPage.initialPromptDesc}
          </p>
        </div>
      ) : totalResults === 0 ? (
        (() => {
          const suggestedWord = extractSuggestibleWord(query);
          const suggestHref = suggestedWord
            ? `/dashboard/manage-dictionary?action=add&word=${encodeURIComponent(
                suggestedWord
              )}&lang=${encodeURIComponent(effectiveDictLang)}`
            : "";
          const targetHref = suggestedWord
            ? user
              ? suggestHref
              : `/login?next=${encodeURIComponent(suggestHref)}`
            : "";

          return (
            <div className="rounded-2xl border border-primary/25 bg-surface-light dark:bg-surface-dark p-10 text-center">
              <p className="text-base font-bold text-ink-light dark:text-ink-dark">
                {t.searchPage.noResultsTitle}
              </p>
              <p className="mt-1.5 text-sm text-ink-light/65 dark:text-ink-dark/65">
                {t.searchPage.noResultsDesc}
              </p>
              {suggestedWord && (
                <div className="mt-5 flex flex-col items-center gap-2">
                  {!user || canSubmit ? (
                    <Link
                      href={targetHref}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm transition-colors whitespace-nowrap"
                    >
                      <Plus className="size-4" />
                      <span>{t.searchPage.suggestWordAction}</span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-sm opacity-50 cursor-not-allowed whitespace-nowrap"
                    >
                      <Plus className="size-4" />
                      <span>{t.searchPage.suggestWordAction}</span>
                    </button>
                  )}
                  <p className="text-xs text-ink-light/60 dark:text-ink-dark/60">
                    {user && !canSubmit
                      ? t.dashboard.manageDictionary.quotaReached
                      : (user
                          ? t.searchPage.suggestWordHint
                          : t.searchPage.suggestWordGuestHint
                        ).replace("{word}", suggestedWord)}
                  </p>
                </div>
              )}
            </div>
          );
        })()
      ) : (
        <div className="overflow-hidden rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark shadow-sm">
          {(hasWildcardHighlights || hasFuzzyHighlights) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-primary/15 bg-bg-light/60 dark:bg-bg-dark/40 px-4 py-2.5 text-xs text-ink-light/75 dark:text-ink-dark/75">
              {hasWildcardHighlights && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="bg-primary/30 dark:bg-primary/25 px-1.5 font-bold text-ink-light dark:text-ink-dark">
                    A
                  </span>
                  <span>{t.searchPage.highlightWildcardHint}</span>
                </span>
              )}
              {hasFuzzyHighlights && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="bg-orange-500/25 dark:bg-orange-400/25 px-1.5 font-bold text-ink-light dark:text-ink-dark">
                    A
                  </span>
                  <span>{t.searchPage.highlightFuzzyHint}</span>
                </span>
              )}
            </div>
          )}

          {/* Mobile Compact Stacked Cards */}
          <div className="md:hidden space-y-3 p-3.5 bg-bg-light/40 dark:bg-bg-dark/30">
            {pagedResults.map((item) => {
              const matchText =
                item.matchReason === "fuzzy" && item.similarityScore !== undefined
                  ? `${matchLabel(item.matchReason)} · ${t.searchPage.fuzzySimilarity.replace(
                      "{pct}",
                      String(Math.round(item.similarityScore * 100))
                    )}`
                  : matchLabel(item.matchReason);

              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {canSubmit ? (
                        <Link
                          href={`/dashboard/manage-dictionary?action=add&word=${encodeURIComponent(
                            item.word
                          )}&lang=${encodeURIComponent(item.languageCode)}`}
                          className="inline-block text-lg font-bold tracking-wide text-amber-900 dark:text-ink-dark hover:underline focus:outline-none focus:ring-2 focus:ring-primary/60 rounded"
                        >
                          <HighlightedWord
                            word={item.word}
                            query={executedQuery}
                            matchReason={item.matchReason}
                          />
                        </Link>
                      ) : (
                        <p className="text-lg font-bold tracking-wide text-ink-light dark:text-ink-dark">
                          <HighlightedWord
                            word={item.word}
                            query={executedQuery}
                            matchReason={item.matchReason}
                          />
                        </p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${matchBadgeClass(
                            item.matchReason
                          )}`}
                        >
                          {matchText}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-bold ${freqClass(
                          item.frequencyTier
                        )}`}
                      >
                        {freqLabel(item.frequencyTier)}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-ink-light/55 dark:text-ink-dark/55">
                        {item.rollingHits30d} / {dictConfig.rollingWindowDays}d
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-primary/12 pt-2.5">
                    {item.meanings.map((meaning, idx) => (
                      <p
                        key={idx}
                        className={`text-sm leading-relaxed text-ink-light/85 dark:text-ink-dark/85 ${
                          idx > 0 ? "pt-2 border-t border-primary/10" : ""
                        }`}
                      >
                        <HighlightedMeaning
                          text={meaning}
                          query={executedQuery}
                          matchReason={item.matchReason}
                        />
                      </p>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop Results Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-primary text-primary-foreground">
                  <th className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider w-1/4">
                    {t.searchPage.tableWord}
                  </th>
                  <th className="px-4 py-3.5 text-xs font-bold uppercase tracking-wider w-28">
                    {t.searchPage.tableFreq}
                  </th>
                  <th className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider">
                    {t.searchPage.tableMeaning}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-primary/15">
                {pagedResults.map((item) => {
                  const matchText =
                    item.matchReason === "fuzzy" &&
                    item.similarityScore !== undefined
                      ? `${matchLabel(item.matchReason)} · ${t.searchPage.fuzzySimilarity.replace(
                          "{pct}",
                          String(Math.round(item.similarityScore * 100))
                        )}`
                      : matchLabel(item.matchReason);

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-primary/5 dark:hover:bg-primary/5 transition-colors"
                    >
                      <td className="px-5 py-4 align-top">
                        {canSubmit ? (
                          <Link
                            href={`/dashboard/manage-dictionary?action=add&word=${encodeURIComponent(
                              item.word
                            )}&lang=${encodeURIComponent(item.languageCode)}`}
                            className="block w-fit text-base font-bold tracking-wide text-amber-900 dark:text-ink-dark hover:underline focus:outline-none focus:ring-2 focus:ring-primary/60 rounded"
                          >
                            <HighlightedWord
                              word={item.word}
                              query={executedQuery}
                              matchReason={item.matchReason}
                            />
                          </Link>
                        ) : (
                          <p className="text-base font-bold tracking-wide text-ink-light dark:text-ink-dark">
                            <HighlightedWord
                              word={item.word}
                              query={executedQuery}
                              matchReason={item.matchReason}
                            />
                          </p>
                        )}
                        <span
                          className={`mt-1.5 inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${matchBadgeClass(
                            item.matchReason
                          )}`}
                        >
                          {matchText}
                        </span>
                      </td>
                      <td className="px-4 py-4 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-bold ${freqClass(
                              item.frequencyTier
                            )}`}
                          >
                            {freqLabel(item.frequencyTier)}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-ink-light/55 dark:text-ink-dark/55">
                            {item.rollingHits30d} / {dictConfig.rollingWindowDays}d
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-4 align-top">
                        <div className="space-y-2.5">
                          {item.meanings.map((meaning, idx) => (
                            <p
                              key={idx}
                              className={`text-sm leading-relaxed text-ink-light/85 dark:text-ink-dark/85 ${
                                idx > 0 ? "pt-2.5 border-t border-primary/15" : ""
                              }`}
                            >
                              <HighlightedMeaning
                                text={meaning}
                                query={executedQuery}
                                matchReason={item.matchReason}
                              />
                            </p>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 border-t border-primary/15 px-5 py-3.5 bg-bg-light/50 dark:bg-bg-dark/40 text-xs">
            <div className="flex flex-wrap items-center justify-between sm:justify-start gap-3">
              <span className="text-ink-light/70 dark:text-ink-dark/70 tabular-nums">
                {t.searchPage.showingResults
                  .replace("{from}", String(fromIdx))
                  .replace("{to}", String(toIdx))
                  .replace("{total}", String(totalResults))}
              </span>
              <label className="inline-flex items-center gap-1.5 text-ink-light/70 dark:text-ink-dark/70">
                <span>{t.searchPage.perPage}:</span>
                <select
                  value={pageSize}
                  onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                  className="h-12 sm:h-9 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 font-bold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                >
                  {[5, 10, 20, 50].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                aria-label={t.searchPage.previous}
                className="inline-flex size-12 sm:size-9 items-center justify-center rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <ChevronLeft className="size-4" />
              </button>
              {Array.from({ length: totalPages }).map((_, i) => {
                const pNum = i + 1;
                return (
                  <button
                    key={pNum}
                    type="button"
                    onClick={() => setPage(pNum)}
                    className={`inline-flex size-12 sm:size-9 items-center justify-center rounded-lg text-xs font-bold tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                      pNum === safePage
                        ? "bg-primary text-primary-foreground"
                        : "border border-primary/25 bg-surface-light dark:bg-surface-dark hover:border-primary"
                    }`}
                  >
                    {pNum}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                aria-label={t.searchPage.next}
                className="inline-flex size-12 sm:size-9 items-center justify-center rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recent Searches */}
      <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <div>
            <h2 className="inline-flex items-center gap-2 text-sm font-bold text-ink-light dark:text-ink-dark tabular-nums">
              <Clock className="size-4 text-primary" />
              <span>
                {t.searchPage.historyTabRecent} ({historyItems.length})
              </span>
            </h2>
            {historyItems.length > 0 && (
              <p className="sm:hidden mt-1 text-[11px] text-ink-light/55 dark:text-ink-dark/55">
                {t.searchPage.swipeDeleteHint}
              </p>
            )}
          </div>

          {historyItems.length > 0 && (
            <button
              type="button"
              onClick={() => saveSearchHistory([])}
              className="inline-flex min-h-12 sm:min-h-0 items-center gap-1.5 px-2 text-xs font-semibold text-ink-light/65 dark:text-ink-dark/65 hover:text-red-600 dark:hover:text-red-400 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="size-3.5" />
              <span>{t.searchPage.clearHistory}</span>
            </button>
          )}
        </div>

        {historyItems.length === 0 ? (
          <p className="text-xs sm:text-sm text-ink-light/65 dark:text-ink-dark/65 py-3">
            {t.searchPage.historyEmpty}
          </p>
        ) : (
          <div className="mt-2 divide-y divide-primary/12">
            {historyItems.slice(0, 12).map((item) => {
              const rel = formatRelativeTimePair(item.createdAt, nowMs);
              const metaParts: string[] = [
                item.languageCode.toUpperCase(),
                t.searchPage.resultsCountShort.replace(
                  "{count}",
                  String(item.resultCount)
                ),
                locale === "sl" ? rel.sl : rel.en,
              ];
              if (item.exactLength) {
                metaParts.push(
                  t.searchPage.filterChipLength.replace(
                    "{n}",
                    String(item.exactLength)
                  )
                );
              }
              if (item.minFreq !== undefined) {
                metaParts.push(
                  t.searchPage.filterChipMinFreq.replace(
                    "{n}",
                    String(item.minFreq)
                  )
                );
              }
              if (item.maxFreq !== undefined) {
                metaParts.push(
                  t.searchPage.filterChipMaxFreq.replace(
                    "{n}",
                    String(item.maxFreq)
                  )
                );
              }
              if (item.excludeTerms.length > 0) {
                metaParts.push(
                  t.searchPage.filterChipExclude.replace(
                    "{terms}",
                    item.excludeTerms.join(", ")
                  )
                );
              }

              const deleteItem = () =>
                saveSearchHistory(
                  removeSearchHistoryItemFromList(historyItems, item.id)
                );

              return (
                <SwipeToDeleteRow
                  key={item.id}
                  onDelete={deleteItem}
                  deleteLabel={t.searchPage.deleteAction}
                >
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => handleApplyHistoryItem(item)}
                      className="min-w-0 min-h-12 flex-1 text-left group cursor-pointer py-1.5 pr-1"
                    >
                      <p className="text-sm font-bold text-ink-light dark:text-ink-dark group-hover:text-amber-700 dark:group-hover:text-primary truncate">
                        {item.query || t.searchPage.advancedFilters}
                      </p>
                      <p className="text-xs text-ink-light/60 dark:text-ink-dark/60 truncate tabular-nums">
                        {metaParts.join(" · ")}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={deleteItem}
                      aria-label={t.searchPage.removeEntry}
                      title={t.searchPage.removeEntry}
                      className="inline-flex size-12 sm:size-9 shrink-0 items-center justify-center rounded-xl hover:bg-red-500/10 text-ink-light/45 dark:text-ink-dark/45 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                </SwipeToDeleteRow>
              );
            })}
          </div>
        )}
      </section>

      <UpgradePlanModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
      />
      </div>
    </PullToRefresh>
  );
}
