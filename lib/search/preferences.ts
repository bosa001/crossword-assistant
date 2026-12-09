import type {
  SearchFilterPreferences,
  SearchHistoryItem,
} from "@/lib/types/domain";
import {
  MAX_EXCLUDE_INPUT_LENGTH,
  MAX_SEARCH_QUERY_LENGTH,
  safeJsonParse,
  sanitizeTextInput,
} from "@/lib/security/validation";

export const SEARCH_PREFS_STORAGE_KEY = "ca-search-prefs-v1";
export const SEARCH_HISTORY_STORAGE_KEY = "ca-search-history-v1";
export const SEARCH_HISTORY_UPDATED_EVENT = "ca-search-history-updated";
export const MAX_RECENT_SEARCHES = 30;

export const DEFAULT_SEARCH_PREFERENCES: SearchFilterPreferences = {
  exactLength: "",
  minFreq: "",
  maxFreq: "",
  excludeInput: "",
  includeFuzzy: true,
};

export function buildSearchSignature(input: {
  query: string;
  languageCode: string;
  exactLength?: number;
  minFreq?: number;
  maxFreq?: number;
  excludeTerms: string[];
  includeFuzzy: boolean;
}): string {
  const normExclude = input.excludeTerms
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(",");

  return [
    input.languageCode,
    input.query.trim().toLowerCase(),
    input.exactLength ?? "",
    input.minFreq ?? "",
    input.maxFreq ?? "",
    normExclude,
    input.includeFuzzy ? "1" : "0",
  ].join("|");
}

export function upsertSearchHistoryItem(
  existing: SearchHistoryItem[],
  entry: Omit<SearchHistoryItem, "id">
): SearchHistoryItem[] {
  const sig = buildSearchSignature(entry);
  const match = existing.find((item) => buildSearchSignature(item) === sig);

  const nextItem: SearchHistoryItem = {
    id: match?.id ?? `sh-${entry.createdAt}-${Math.random().toString(36).slice(2, 7)}`,
    query: entry.query.trim(),
    languageCode: entry.languageCode,
    exactLength: entry.exactLength,
    minFreq: entry.minFreq,
    maxFreq: entry.maxFreq,
    excludeTerms: entry.excludeTerms,
    includeFuzzy: entry.includeFuzzy,
    resultCount: entry.resultCount,
    createdAt: entry.createdAt,
  };

  const withoutMatch = existing.filter(
    (item) => buildSearchSignature(item) !== sig
  );
  return [nextItem, ...withoutMatch]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_RECENT_SEARCHES);
}

export function removeSearchHistoryItemFromList(
  items: SearchHistoryItem[],
  id: string
): SearchHistoryItem[] {
  return items.filter((item) => item.id !== id);
}

export function loadSearchPreferences(): SearchFilterPreferences {
  if (typeof window === "undefined") return DEFAULT_SEARCH_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(SEARCH_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = safeJsonParse<Partial<SearchFilterPreferences>>(
        raw,
        "search-preferences"
      );
      if (parsed && typeof parsed === "object") {
        return {
          exactLength:
            typeof parsed.exactLength === "string"
              ? sanitizeTextInput(parsed.exactLength, { maxLength: 10 })
              : "",
          minFreq:
            typeof parsed.minFreq === "string"
              ? sanitizeTextInput(parsed.minFreq, { maxLength: 10 })
              : "",
          maxFreq:
            typeof parsed.maxFreq === "string"
              ? sanitizeTextInput(parsed.maxFreq, { maxLength: 10 })
              : "",
          excludeInput:
            typeof parsed.excludeInput === "string"
              ? sanitizeTextInput(parsed.excludeInput, {
                  maxLength: MAX_EXCLUDE_INPUT_LENGTH,
                })
              : "",
          includeFuzzy:
            typeof parsed.includeFuzzy === "boolean"
              ? parsed.includeFuzzy
              : true,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SEARCH_PREFERENCES;
}

export function saveSearchPreferences(prefs: SearchFilterPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEARCH_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function loadSearchHistory(): SearchHistoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = safeJsonParse<unknown>(raw, "search-history");
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (item): item is SearchHistoryItem =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof (item as SearchHistoryItem).id === "string" &&
              typeof (item as SearchHistoryItem).query === "string" &&
              typeof (item as SearchHistoryItem).languageCode === "string"
          )
          .slice(0, MAX_RECENT_SEARCHES)
          .map((item) => ({
            ...item,
            query: sanitizeTextInput(item.query, {
              maxLength: MAX_SEARCH_QUERY_LENGTH,
            }),
            excludeTerms: Array.isArray(item.excludeTerms)
              ? item.excludeTerms
                  .filter((ex): ex is string => typeof ex === "string")
                  .map((ex) => sanitizeTextInput(ex, { maxLength: 40 }))
                  .filter(Boolean)
              : [],
          }));
      }
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export function saveSearchHistory(items: SearchHistoryItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(SEARCH_HISTORY_UPDATED_EVENT));
  } catch {
    // ignore storage errors
  }
}
