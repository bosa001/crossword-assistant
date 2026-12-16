import {
  escapeIlikePattern,
  mapSupabaseWordRow,
  type SupabaseWordRow,
} from "@/lib/supabase/dictionary";
import { fetchPublicLanguagesConfig } from "@/lib/supabase/languages";
import { createClient } from "@/lib/supabase/server";
import {
  hasCombinedAndOperator,
  hasWildcard,
  parseSearchQueryTerms,
  searchMockWords,
} from "@/lib/search/engine";
import {
  MAX_EXCLUDE_TERMS,
  MAX_SEARCH_QUERY_LENGTH,
  hasActiveSearchFilters,
  sanitizeTextInput,
  validateSearchFiltersInput,
  validateSearchQueryInput,
} from "@/lib/security/validation";
import type {
  SearchResultItem,
  WordEntry,
  WordOfTheDay,
} from "@/lib/types/domain";

const LANGUAGE_CODE_REGEX = /^[a-z0-9-]{2,8}$/;

export function wildcardQueryToIlikePattern(query: string): string {
  const clean = sanitizeTextInput(query, {
    maxLength: MAX_SEARCH_QUERY_LENGTH,
  });
  let out = "";
  for (const ch of clean) {
    if (ch === "\\" || ch === "%" || ch === "_") {
      out += `\\${ch}`;
    } else if (ch === "*") {
      if (!out.endsWith("%")) out += "%";
    } else if (ch === "?") {
      out += "_";
    } else {
      out += ch;
    }
  }
  return out;
}

export function validatePublicSearchRequest(input: {
  query?: unknown;
  languageCode?: unknown;
  exactLength?: unknown;
  minFreq?: unknown;
  maxFreq?: unknown;
  excludeTerms?: unknown;
  includeFuzzy?: unknown;
  limit?: unknown;
}):
  | {
      ok: true;
      value: {
        query: string;
        languageCode: string;
        exactLength?: number;
        minFreq?: number;
        maxFreq?: number;
        excludeTerms: string[];
        includeFuzzy: boolean;
        limit: number;
      };
    }
  | {
      ok: false;
      error:
        | "empty_query"
        | "query_too_long"
        | "too_many_wildcards"
        | "unsafe_input"
        | "invalid_language"
        | "invalid_filters";
    } {
  const rawLang =
    typeof input.languageCode === "string" ? input.languageCode : "";
  const cleanLang = sanitizeTextInput(rawLang).toLowerCase();
  if (!LANGUAGE_CODE_REGEX.test(cleanLang)) {
    return { ok: false, error: "invalid_language" };
  }

  const excludeStr = Array.isArray(input.excludeTerms)
    ? input.excludeTerms
        .filter((item): item is string => typeof item === "string")
        .slice(0, MAX_EXCLUDE_TERMS)
        .join(", ")
    : typeof input.excludeTerms === "string"
    ? input.excludeTerms
    : "";

  const filtersCheck = validateSearchFiltersInput(
    {
      exactLengthStr:
        input.exactLength !== undefined && input.exactLength !== null
          ? String(input.exactLength)
          : "",
      minFreqStr:
        input.minFreq !== undefined && input.minFreq !== null
          ? String(input.minFreq)
          : "",
      maxFreqStr:
        input.maxFreq !== undefined && input.maxFreq !== null
          ? String(input.maxFreq)
          : "",
      excludeStr,
    },
    "api-dictionary-search-filters"
  );

  if (!filtersCheck.ok) {
    return {
      ok: false,
      error:
        filtersCheck.errorCode === "unsafe_input"
          ? "unsafe_input"
          : "invalid_filters",
    };
  }

  const rawQuery = typeof input.query === "string" ? input.query : "";
  const queryCheck = validateSearchQueryInput(
    rawQuery,
    "api-dictionary-search",
    { allowEmpty: hasActiveSearchFilters(filtersCheck.value) }
  );
  if (!queryCheck.ok) {
    return { ok: false, error: queryCheck.errorCode };
  }

  const rawLimit = Number(input.limit ?? 50);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(200, Math.max(1, Math.floor(rawLimit)))
    : 50;

  return {
    ok: true,
    value: {
      query: queryCheck.value,
      languageCode: cleanLang,
      exactLength: filtersCheck.value.exactLength,
      minFreq: filtersCheck.value.minFreq,
      maxFreq: filtersCheck.value.maxFreq,
      excludeTerms: filtersCheck.value.excludeTerms,
      includeFuzzy: hasCombinedAndOperator(queryCheck.value)
        ? false
        : input.includeFuzzy !== false,
      limit,
    },
  };
}

type SupabaseClientInstance = Awaited<ReturnType<typeof createClient>>;

export async function searchSupabaseApprovedWords(
  supabase: SupabaseClientInstance,
  params: {
    query: string;
    languageCode: string;
    exactLength?: number;
    minFreq?: number;
    maxFreq?: number;
    excludeTerms?: string[];
    includeFuzzy?: boolean;
    limit?: number;
  }
): Promise<
  | {
      ok: true;
      results: SearchResultItem[];
      totalCount: number;
      rollingWindowDays: number;
    }
  | { ok: false; error: "invalid_language" }
> {
  const dictConfig = await fetchPublicLanguagesConfig(supabase);
  const targetLang = dictConfig.languages.find(
    (l) => l.code.toLowerCase() === params.languageCode.toLowerCase() && l.isActive
  );
  if (!targetLang) {
    return { ok: false, error: "invalid_language" };
  }

  const entriesById = new Map<number, WordEntry>();
  const addRows = (rows: SupabaseWordRow[] | null | undefined) => {
    for (const row of rows ?? []) {
      const mapped = mapSupabaseWordRow(row);
      if (mapped.status === "approved") {
        entriesById.set(mapped.id, mapped);
      }
    }
  };

  const wordSelect =
    "id, word, length, language_code, status, rolling_hits_30d, deleted_at, word_meanings(id, word_id, meaning, status, deleted_at)";

  const cleanQuery = params.query.trim();
  const parsedQuery = parseSearchQueryTerms(cleanQuery);
  const useWildcard =
    Boolean(cleanQuery) && !parsedQuery.isCombined && hasWildcard(cleanQuery);
  const includeFuzzy = parsedQuery.isCombined
    ? false
    : (params.includeFuzzy ?? true);

  if (!cleanQuery) {
    let filterOnlyQuery = supabase
      .from("words")
      .select(wordSelect)
      .eq("language_code", targetLang.code)
      .eq("status", "approved")
      .is("deleted_at", null)
      .order("rolling_hits_30d", { ascending: false })
      .limit(400);

    if (params.exactLength && params.exactLength > 0) {
      filterOnlyQuery = filterOnlyQuery.eq("length", params.exactLength);
    }

    const { data: filterRows, error: filterErr } = await filterOnlyQuery;
    if (filterErr) {
      throw new Error(filterErr.message);
    }
    addRows(filterRows as SupabaseWordRow[]);
  } else if (parsedQuery.isCombined) {
    if (parsedQuery.terms.length === 0) {
      return {
        ok: true,
        results: [],
        totalCount: 0,
        rollingWindowDays: dictConfig.rollingWindowDays,
      };
    }

    const wildcardTerms = parsedQuery.terms.filter((t) => t.isWildcard);
    const plainTerms = parsedQuery.terms.filter((t) => !t.isWildcard);
    const anchorPlain = [...plainTerms].sort(
      (a, b) => b.term.length - a.term.length
    )[0];

    const buildFilteredWordsBase = () => {
      let qBuilder = supabase
        .from("words")
        .select(wordSelect)
        .eq("language_code", targetLang.code)
        .eq("status", "approved")
        .is("deleted_at", null);
      for (const wt of wildcardTerms) {
        qBuilder = qBuilder.ilike("word", wildcardQueryToIlikePattern(wt.term));
      }
      if (params.exactLength && params.exactLength > 0) {
        qBuilder = qBuilder.eq("length", params.exactLength);
      }
      return qBuilder;
    };

    if (wildcardTerms.length > 0) {
      const wildcardCandidateQuery = buildFilteredWordsBase()
        .order("rolling_hits_30d", { ascending: false })
        .limit(500);

      if (anchorPlain) {
        const anchorPattern = `%${escapeIlikePattern(anchorPlain.term)}%`;
        const plainWordCandidateQuery = buildFilteredWordsBase()
          .ilike("word", anchorPattern)
          .order("rolling_hits_30d", { ascending: false })
          .limit(250);

        const [wildcardRes, plainWordRes, meaningRes] = await Promise.all([
          wildcardCandidateQuery,
          plainWordCandidateQuery,
          supabase
            .from("word_meanings")
            .select("word_id")
            .eq("status", "approved")
            .is("deleted_at", null)
            .ilike("meaning", anchorPattern)
            .limit(400),
        ]);

        if (wildcardRes.error) {
          throw new Error(wildcardRes.error.message);
        }
        if (plainWordRes.error) {
          throw new Error(plainWordRes.error.message);
        }
        if (meaningRes.error) {
          throw new Error(meaningRes.error.message);
        }

        addRows(wildcardRes.data as SupabaseWordRow[]);
        addRows(plainWordRes.data as SupabaseWordRow[]);

        const missingWordIds = Array.from(
          new Set(
            (meaningRes.data ?? [])
              .map((m) => Number(m.word_id))
              .filter(
                (id) =>
                  Number.isSafeInteger(id) && id > 0 && !entriesById.has(id)
              )
          )
        );

        if (missingWordIds.length > 0) {
          const extraWordsQuery = buildFilteredWordsBase().in(
            "id",
            missingWordIds
          );
          const { data: extraRows, error: extraErr } = await extraWordsQuery;
          if (extraErr) {
            throw new Error(extraErr.message);
          }
          addRows(extraRows as SupabaseWordRow[]);
        }
      } else {
        const { data: wildcardRows, error: wildcardErr } =
          await wildcardCandidateQuery;
        if (wildcardErr) {
          throw new Error(wildcardErr.message);
        }
        addRows(wildcardRows as SupabaseWordRow[]);
      }
    } else if (anchorPlain) {
      const anchorPattern = `%${escapeIlikePattern(anchorPlain.term)}%`;
      let wordMatchQuery = supabase
        .from("words")
        .select(wordSelect)
        .eq("language_code", targetLang.code)
        .eq("status", "approved")
        .is("deleted_at", null)
        .ilike("word", anchorPattern)
        .order("rolling_hits_30d", { ascending: false })
        .limit(250);

      if (params.exactLength && params.exactLength > 0) {
        wordMatchQuery = wordMatchQuery.eq("length", params.exactLength);
      }

      const [wordRes, meaningRes] = await Promise.all([
        wordMatchQuery,
        supabase
          .from("word_meanings")
          .select("word_id")
          .eq("status", "approved")
          .is("deleted_at", null)
          .ilike("meaning", anchorPattern)
          .limit(400),
      ]);

      if (wordRes.error) {
        throw new Error(wordRes.error.message);
      }
      if (meaningRes.error) {
        throw new Error(meaningRes.error.message);
      }

      addRows(wordRes.data as SupabaseWordRow[]);

      const missingWordIds = Array.from(
        new Set(
          (meaningRes.data ?? [])
            .map((m) => Number(m.word_id))
            .filter(
              (id) =>
                Number.isSafeInteger(id) && id > 0 && !entriesById.has(id)
            )
        )
      );

      if (missingWordIds.length > 0) {
        let meaningWordsQuery = supabase
          .from("words")
          .select(wordSelect)
          .in("id", missingWordIds)
          .eq("language_code", targetLang.code)
          .eq("status", "approved")
          .is("deleted_at", null);

        if (params.exactLength && params.exactLength > 0) {
          meaningWordsQuery = meaningWordsQuery.eq("length", params.exactLength);
        }

        const { data: extraRows, error: extraErr } = await meaningWordsQuery;
        if (extraErr) {
          throw new Error(extraErr.message);
        }
        addRows(extraRows as SupabaseWordRow[]);
      }
    }
  } else if (useWildcard) {
    const ilikePattern = wildcardQueryToIlikePattern(cleanQuery);
    let wildcardQuery = supabase
      .from("words")
      .select(wordSelect)
      .eq("language_code", targetLang.code)
      .eq("status", "approved")
      .is("deleted_at", null)
      .ilike("word", ilikePattern)
      .order("rolling_hits_30d", { ascending: false })
      .limit(200);

    if (params.exactLength && params.exactLength > 0) {
      wildcardQuery = wildcardQuery.eq("length", params.exactLength);
    }

    const { data: wildcardRows, error: wildcardErr } = await wildcardQuery;
    if (wildcardErr) {
      throw new Error(wildcardErr.message);
    }
    addRows(wildcardRows as SupabaseWordRow[]);
  } else {
    const substringPattern = `%${escapeIlikePattern(cleanQuery)}%`;
    let wordMatchQuery = supabase
      .from("words")
      .select(wordSelect)
      .eq("language_code", targetLang.code)
      .eq("status", "approved")
      .is("deleted_at", null)
      .ilike("word", substringPattern)
      .order("rolling_hits_30d", { ascending: false })
      .limit(150);

    if (params.exactLength && params.exactLength > 0) {
      wordMatchQuery = wordMatchQuery.eq("length", params.exactLength);
    }

    const [wordRes, meaningRes] = await Promise.all([
      wordMatchQuery,
      supabase
        .from("word_meanings")
        .select("word_id")
        .eq("status", "approved")
        .is("deleted_at", null)
        .ilike("meaning", substringPattern)
        .limit(150),
    ]);

    if (wordRes.error) {
      throw new Error(wordRes.error.message);
    }
    if (meaningRes.error) {
      throw new Error(meaningRes.error.message);
    }

    addRows(wordRes.data as SupabaseWordRow[]);

    const missingWordIds = Array.from(
      new Set(
        (meaningRes.data ?? [])
          .map((m) => Number(m.word_id))
          .filter((id) => Number.isSafeInteger(id) && id > 0 && !entriesById.has(id))
      )
    );

    if (missingWordIds.length > 0) {
      let meaningWordsQuery = supabase
        .from("words")
        .select(wordSelect)
        .in("id", missingWordIds)
        .eq("language_code", targetLang.code)
        .eq("status", "approved")
        .is("deleted_at", null);

      if (params.exactLength && params.exactLength > 0) {
        meaningWordsQuery = meaningWordsQuery.eq("length", params.exactLength);
      }

      const { data: extraRows, error: extraErr } = await meaningWordsQuery;
      if (extraErr) {
        throw new Error(extraErr.message);
      }
      addRows(extraRows as SupabaseWordRow[]);
    }
  }

  // Supplement with bounded approved words pool for client-parity fuzzy similarity matching
  const cleanForFuzzy = params.query.replace(/[?*]/g, "").trim();
  if (includeFuzzy && cleanForFuzzy.length >= 2) {
    let fuzzyPoolQuery = supabase
      .from("words")
      .select(wordSelect)
      .eq("language_code", targetLang.code)
      .eq("status", "approved")
      .is("deleted_at", null)
      .order("rolling_hits_30d", { ascending: false })
      .limit(400);

    if (params.exactLength && params.exactLength > 0) {
      fuzzyPoolQuery = fuzzyPoolQuery.eq("length", params.exactLength);
    }

    const { data: poolRows, error: poolErr } = await fuzzyPoolQuery;
    if (poolErr) {
      throw new Error(poolErr.message);
    }
    addRows(poolRows as SupabaseWordRow[]);
  }

  const ranked = searchMockWords(
    Array.from(entriesById.values()),
    dictConfig.languages,
    {
      query: params.query,
      languageCode: targetLang.code,
      exactLength: params.exactLength,
      minFreq: params.minFreq,
      maxFreq: params.maxFreq,
      excludeTerms: params.excludeTerms,
      includeFuzzy,
      rollingWindowDays: dictConfig.rollingWindowDays,
    }
  );

  const boundedLimit = params.limit ? Math.max(1, params.limit) : ranked.length;
  return {
    ok: true,
    results: ranked.slice(0, boundedLimit),
    totalCount: ranked.length,
    rollingWindowDays: dictConfig.rollingWindowDays,
  };
}

export function parseWotdLanguageCode(
  raw: unknown
):
  | { ok: true; languageCode: string }
  | { ok: false; error: "invalid_language" } {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, languageCode: "en" };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "invalid_language" };
  }
  const clean = sanitizeTextInput(raw).toLowerCase();
  if (!LANGUAGE_CODE_REGEX.test(clean)) {
    return { ok: false, error: "invalid_language" };
  }
  return { ok: true, languageCode: clean };
}

export function getDeterministicDailyIndex(
  dateKey: string,
  languageCode: string,
  totalCount: number
): number {
  if (totalCount <= 1) return 0;
  const seed = `${dateKey}:${languageCode.toLowerCase()}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % totalCount;
}

export async function fetchWordOfTheDayFromDb(
  supabase: SupabaseClientInstance,
  languageCode = "en",
  dateKey = new Date().toISOString().slice(0, 10)
): Promise<WordOfTheDay | null> {
  const parsedLang = parseWotdLanguageCode(languageCode);
  if (!parsedLang.ok) {
    return null;
  }

  const dictConfig = await fetchPublicLanguagesConfig(supabase);
  const targetLang = dictConfig.languages.find(
    (l) =>
      l.code.toLowerCase() === parsedLang.languageCode && l.isActive
  );
  if (!targetLang) {
    return null;
  }

  // Only show Word of the Day when at least one approved word exists in this language's dictionary.
  const { count: approvedCount, error: countError } = await supabase
    .from("words")
    .select("id", { count: "exact", head: true })
    .eq("language_code", targetLang.code)
    .eq("status", "approved")
    .is("deleted_at", null);

  if (countError) {
    throw new Error(countError.message);
  }

  const totalCount = approvedCount ?? 0;
  if (totalCount <= 0) {
    return null;
  }

  // Prefer an explicitly scheduled Word of the Day for today & this language if that word is still approved.
  const { data: pinnedRow, error: pinnedError } = await supabase
    .from("word_of_the_day")
    .select("word_id, word, language_code, meaning_en, meaning_sl")
    .eq("language_code", targetLang.code)
    .eq("active_date", dateKey)
    .limit(1)
    .maybeSingle<{
      word_id: number | null;
      word: string;
      language_code: string;
      meaning_en: string;
      meaning_sl: string;
    }>();

  if (!pinnedError && pinnedRow && pinnedRow.word?.trim()) {
    let pinnedWordValid = false;
    if (pinnedRow.word_id && Number.isSafeInteger(pinnedRow.word_id)) {
      const { data: linkedWord } = await supabase
        .from("words")
        .select("id")
        .eq("id", pinnedRow.word_id)
        .eq("language_code", targetLang.code)
        .eq("status", "approved")
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle<{ id: number }>();
      pinnedWordValid = Boolean(linkedWord?.id);
    } else {
      const { data: matchedWord } = await supabase
        .from("words")
        .select("id")
        .eq("language_code", targetLang.code)
        .eq("status", "approved")
        .is("deleted_at", null)
        .ilike("word", escapeIlikePattern(pinnedRow.word.trim()))
        .limit(1)
        .maybeSingle<{ id: number }>();
      pinnedWordValid = Boolean(matchedWord?.id);
    }

    if (pinnedWordValid) {
      return {
        word: pinnedRow.word.trim().toUpperCase(),
        languageCode: targetLang.code,
        meaningEn: pinnedRow.meaning_en ?? "",
        meaningSl: pinnedRow.meaning_sl ?? "",
      };
    }
  }

  // Deterministically pick one approved word from this language's dictionary for today.
  const dailyIndex = getDeterministicDailyIndex(
    dateKey,
    targetLang.code,
    totalCount
  );
  const { data: pickedWord, error: pickError } = await supabase
    .from("words")
    .select(
      "id, word, length, language_code, status, rolling_hits_30d, deleted_at, word_meanings(id, word_id, meaning, status, deleted_at)"
    )
    .eq("language_code", targetLang.code)
    .eq("status", "approved")
    .is("deleted_at", null)
    .order("id", { ascending: true })
    .range(dailyIndex, dailyIndex)
    .maybeSingle<SupabaseWordRow>();

  if (pickError) {
    throw new Error(pickError.message);
  }
  if (!pickedWord || !pickedWord.word?.trim()) {
    return null;
  }

  const mapped = mapSupabaseWordRow(pickedWord);
  const primaryMeaning = mapped.meanings[0]?.meaning ?? "";

  return {
    word: mapped.word,
    languageCode: mapped.languageCode,
    meaningEn: primaryMeaning,
    meaningSl: primaryMeaning,
  };
}
