import {
  DEFAULT_ROLLING_WINDOW_DAYS,
  clampRollingWindowDays,
} from "@/lib/config/dictionaryConfig";
import {
  detectInjectionAttempt,
  sanitizeTextInput,
} from "@/lib/security/validation";
import { createClient } from "@/lib/supabase/server";
import type { DictionaryPulseStats } from "@/lib/types/domain";

const LANGUAGE_CODE_REGEX = /^[a-z0-9-]{2,8}$/;
export const PULSE_SEARCH_QUERY_MAX_LENGTH = 120;

export interface SupabaseDictionaryPulseRow {
  language_code: string;
  total_words: number | string;
  words_added_nd: number | string;
  searches_nd: number | string;
  rolling_window_days: number;
}

export interface DictionaryPulseResult {
  stats: DictionaryPulseStats;
  needsMigration?: boolean;
}

type SupabaseClientInstance = Awaited<ReturnType<typeof createClient>>;

export function parsePulseLanguageCode(
  raw: unknown
): { ok: true; languageCode: string } | { ok: false; error: "invalid_language" } {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, languageCode: "all" };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "invalid_language" };
  }
  const clean = sanitizeTextInput(raw).toLowerCase();
  if (!clean || clean === "all") {
    return { ok: true, languageCode: "all" };
  }
  if (!LANGUAGE_CODE_REGEX.test(clean)) {
    return { ok: false, error: "invalid_language" };
  }
  return { ok: true, languageCode: clean };
}

export function validatePulseSearchInput(input: {
  languageCode?: unknown;
  queryText?: unknown;
  resultCount?: unknown;
  pulseLanguageCode?: unknown;
}):
  | {
      ok: true;
      value: {
        languageCode: string;
        queryText: string;
        resultCount: number;
        pulseLanguageCode: string;
      };
    }
  | {
      ok: false;
      error: "invalid_input" | "invalid_language" | "unsafe_input";
    } {
  const rawLang = typeof input.languageCode === "string" ? input.languageCode : "";
  const cleanLang = sanitizeTextInput(rawLang).toLowerCase();
  if (!LANGUAGE_CODE_REGEX.test(cleanLang)) {
    return { ok: false, error: "invalid_language" };
  }

  const rawQuery = typeof input.queryText === "string" ? input.queryText : "";
  const cleanQuery = sanitizeTextInput(rawQuery, {
    maxLength: PULSE_SEARCH_QUERY_MAX_LENGTH,
  });
  if (!cleanQuery) {
    return { ok: false, error: "invalid_input" };
  }
  if (detectInjectionAttempt(cleanQuery)) {
    return { ok: false, error: "unsafe_input" };
  }

  const pulseLangParsed = parsePulseLanguageCode(
    input.pulseLanguageCode ?? cleanLang
  );
  if (!pulseLangParsed.ok) {
    return { ok: false, error: "invalid_language" };
  }

  const rawCount = Number(input.resultCount ?? 0);
  const resultCount =
    Number.isFinite(rawCount) && rawCount >= 0 ? Math.floor(rawCount) : 0;

  return {
    ok: true,
    value: {
      languageCode: cleanLang,
      queryText: cleanQuery,
      resultCount,
      pulseLanguageCode: pulseLangParsed.languageCode,
    },
  };
}

export function mapSupabasePulseRow(
  row: SupabaseDictionaryPulseRow | null | undefined,
  fallbackLanguageCode = "all",
  fallbackWindowDays = DEFAULT_ROLLING_WINDOW_DAYS
): DictionaryPulseStats {
  if (!row) {
    return {
      languageCode: fallbackLanguageCode,
      totalWords: 0,
      wordsAdded30d: 0,
      searches30d: 0,
      rollingWindowDays: clampRollingWindowDays(fallbackWindowDays),
    };
  }
  return {
    languageCode: String(row.language_code || fallbackLanguageCode),
    totalWords: Math.max(0, Number(row.total_words ?? 0) || 0),
    wordsAdded30d: Math.max(0, Number(row.words_added_nd ?? 0) || 0),
    searches30d: Math.max(0, Number(row.searches_nd ?? 0) || 0),
    rollingWindowDays: clampRollingWindowDays(
      Number(row.rolling_window_days ?? fallbackWindowDays)
    ),
  };
}

export function isMissingPulseFunctionError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  const code = err?.code ?? "";
  const message = (err?.message ?? "").toLowerCase();
  return (
    code === "PGRST202" ||
    code === "42883" ||
    code === "42P01" ||
    message.includes("could not find the function") ||
    message.includes("does not exist")
  );
}

async function fetchPulseFallback(
  supabase: SupabaseClientInstance,
  languageCode: string
): Promise<DictionaryPulseStats> {
  const { data: settingsRow } = await supabase
    .from("dictionary_settings")
    .select("rolling_window_days")
    .eq("id", 1)
    .maybeSingle<{ rolling_window_days: number }>();

  const rollingWindowDays = clampRollingWindowDays(
    settingsRow?.rolling_window_days ?? DEFAULT_ROLLING_WINDOW_DAYS
  );

  const cutoffDate = new Date();
  cutoffDate.setUTCHours(0, 0, 0, 0);
  cutoffDate.setUTCDate(cutoffDate.getUTCDate() - (rollingWindowDays - 1));
  const cutoffIso = cutoffDate.toISOString();

  let wordsQuery = supabase
    .from("words")
    .select("id", { count: "exact", head: true })
    .eq("status", "approved")
    .is("deleted_at", null);

  let subsQuery = supabase
    .from("dictionary_submissions")
    .select("id", { count: "exact", head: true })
    .eq("type", "WORD")
    .eq("status", "approved")
    .gte("created_at", cutoffIso);

  let logsQuery = supabase
    .from("search_logs")
    .select("id", { count: "exact", head: true })
    .gte("created_at", cutoffIso);

  if (languageCode !== "all") {
    wordsQuery = wordsQuery.eq("language_code", languageCode);
    subsQuery = subsQuery.eq("language_code", languageCode);
    logsQuery = logsQuery.eq("language_code", languageCode);
  }

  const [wordsRes, subsRes, logsRes] = await Promise.all([
    wordsQuery,
    subsQuery,
    logsQuery,
  ]);

  return {
    languageCode,
    totalWords: wordsRes.count ?? 0,
    wordsAdded30d: subsRes.count ?? 0,
    searches30d: logsRes.count ?? 0,
    rollingWindowDays,
  };
}

export async function fetchDictionaryPulseFromDb(
  supabase: SupabaseClientInstance,
  languageCode: string
): Promise<DictionaryPulseResult> {
  const { data, error } = await supabase.rpc("get_dictionary_pulse", {
    p_language_code: languageCode,
  });

  if (error) {
    if (isMissingPulseFunctionError(error)) {
      const stats = await fetchPulseFallback(supabase, languageCode);
      return { stats, needsMigration: true };
    }
    throw new Error(error.message);
  }

  const rows = Array.isArray(data)
    ? (data as SupabaseDictionaryPulseRow[])
    : data
    ? [data as SupabaseDictionaryPulseRow]
    : [];

  return {
    stats: mapSupabasePulseRow(rows[0], languageCode),
  };
}

export async function recordDictionarySearchInDb(
  supabase: SupabaseClientInstance,
  input: {
    languageCode: string;
    queryText: string;
    resultCount: number;
    pulseLanguageCode: string;
    guestFingerprint: string | null;
  }
): Promise<DictionaryPulseResult & { recorded: boolean }> {
  const { data, error } = await supabase.rpc("record_dictionary_search", {
    p_language_code: input.languageCode,
    p_query_text: input.queryText,
    p_guest_fingerprint: input.guestFingerprint,
    p_result_count: input.resultCount,
    p_pulse_language_code: input.pulseLanguageCode,
  });

  if (error) {
    if (isMissingPulseFunctionError(error)) {
      const stats = await fetchPulseFallback(supabase, input.pulseLanguageCode);
      return { stats, recorded: false, needsMigration: true };
    }
    throw new Error(error.message);
  }

  const rows = Array.isArray(data)
    ? (data as SupabaseDictionaryPulseRow[])
    : data
    ? [data as SupabaseDictionaryPulseRow]
    : [];

  return {
    stats: mapSupabasePulseRow(rows[0], input.pulseLanguageCode),
    recorded: true,
  };
}
