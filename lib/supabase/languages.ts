import {
  DEFAULT_FUZZY_THRESHOLD,
  DEFAULT_ROLLING_WINDOW_DAYS,
  MAX_ROLLING_WINDOW_DAYS,
  MIN_ROLLING_WINDOW_DAYS,
  clampFuzzyThreshold,
  clampRollingWindowDays,
  normalizeLanguageCode,
} from "@/lib/config/dictionaryConfig";
import { lookupInternationalLanguage } from "@/lib/config/languageRegistry";
import { validateLanguageInput } from "@/lib/security/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { DictionarySystemConfig, Language } from "@/lib/types/domain";

export interface SupabaseLanguageRow {
  id: number;
  code: string;
  name: string;
  native_name: string;
  is_active: boolean;
  freq_med_threshold: number;
  freq_high_threshold: number;
  fuzzy_threshold?: number | null;
  deleted_at?: string | null;
}

export interface LanguageDependencyCounts {
  wordCount: number;
  submissionCount: number;
  wotdCount: number;
}

export interface LanguageRegistryPayload {
  languages: Language[];
  rollingWindowDays: number;
  countsByCode: Record<string, LanguageDependencyCounts>;
}

export type LanguageApiErrorCode =
  | "unauthorized"
  | "superadmin_required"
  | "forbidden_origin"
  | "supabase_not_configured"
  | "database_error"
  | "schema_mismatch"
  | "invalid_input"
  | "invalid_code"
  | "unrecognized_code"
  | "duplicate_code"
  | "invalid_fields"
  | "too_long"
  | "unsafe_input"
  | "invalid_thresholds"
  | "invalid_fuzzy_threshold"
  | "invalid_window"
  | "last_active"
  | "last_language"
  | "not_found";

type SupabaseClientInstance = Awaited<ReturnType<typeof createClient>>;

export const LANGUAGE_SELECT_COLUMNS =
  "id, code, name, native_name, is_active, freq_med_threshold, freq_high_threshold, fuzzy_threshold";

export const LANGUAGE_LEGACY_SELECT_COLUMNS =
  "id, code, name, native_name, is_active, freq_med_threshold, freq_high_threshold";

export function isMissingFuzzyColumnError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = (err.code ?? "").toUpperCase();
  const message = (err.message ?? "").toLowerCase();
  return (
    (code === "42703" || code === "PGRST204" || message.includes("column")) &&
    message.includes("fuzzy_threshold")
  );
}

export function mapSupabaseLanguageRow(row: SupabaseLanguageRow): Language {
  return {
    id: Number(row.id),
    code: row.code,
    name: row.name,
    nativeName: row.native_name,
    isActive: Boolean(row.is_active),
    freqMedThreshold: Number(row.freq_med_threshold),
    freqHighThreshold: Number(row.freq_high_threshold),
    fuzzyThreshold:
      row.fuzzy_threshold === undefined || row.fuzzy_threshold === null
        ? DEFAULT_FUZZY_THRESHOLD
        : clampFuzzyThreshold(row.fuzzy_threshold),
  };
}

export function validateAndNormalizeLanguagePayload(
  input: {
    code?: unknown;
    name?: unknown;
    nativeName?: unknown;
    isActive?: unknown;
    freqMedThreshold?: unknown;
    freqHighThreshold?: unknown;
    fuzzyThreshold?: unknown;
  },
  options: { skipRegistryCheck?: boolean } = {}
):
  | {
      ok: true;
      value: {
        code: string;
        name: string;
        nativeName: string;
        isActive: boolean;
        freqMedThreshold: number;
        freqHighThreshold: number;
        fuzzyThreshold: number;
      };
    }
  | {
      ok: false;
      error:
        | "invalid_code"
        | "unrecognized_code"
        | "invalid_fields"
        | "too_long"
        | "unsafe_input"
        | "invalid_thresholds"
        | "invalid_fuzzy_threshold";
    } {
  const rawCode = typeof input.code === "string" ? input.code : "";
  const rawName = typeof input.name === "string" ? input.name : "";
  const rawNative = typeof input.nativeName === "string" ? input.nativeName : "";

  const validated = validateLanguageInput(
    {
      code: rawCode,
      name: rawName,
      nativeName: rawNative,
      freqMedThreshold: Number(input.freqMedThreshold),
      freqHighThreshold: Number(input.freqHighThreshold),
      fuzzyThreshold:
        input.fuzzyThreshold === undefined
          ? undefined
          : Number(input.fuzzyThreshold),
    },
    "api-admin-languages"
  );

  if (!validated.ok) {
    if (validated.errorCode === "unsafe_input") {
      return { ok: false, error: "unsafe_input" };
    }
    if (validated.errorCode === "too_long") {
      return { ok: false, error: "too_long" };
    }
    if (validated.errorCode === "invalid_thresholds") {
      return { ok: false, error: "invalid_thresholds" };
    }
    if (validated.errorCode === "invalid_fuzzy_threshold") {
      return { ok: false, error: "invalid_fuzzy_threshold" };
    }
    return { ok: false, error: "invalid_fields" };
  }

  const cleanCode = normalizeLanguageCode(validated.value.code);
  if (
    !cleanCode ||
    cleanCode.length < 2 ||
    cleanCode.length > 8 ||
    cleanCode !== validated.value.code
  ) {
    return { ok: false, error: "invalid_code" };
  }

  if (!options.skipRegistryCheck) {
    const registryMatch = lookupInternationalLanguage(cleanCode);
    if (!registryMatch.ok) {
      return {
        ok: false,
        error:
          registryMatch.reason === "invalid_format"
            ? "invalid_code"
            : "unrecognized_code",
      };
    }
  }

  return {
    ok: true,
    value: {
      code: cleanCode,
      name: validated.value.name,
      nativeName: validated.value.nativeName,
      isActive: input.isActive !== false,
      freqMedThreshold: validated.value.freqMedThreshold,
      freqHighThreshold: validated.value.freqHighThreshold,
      fuzzyThreshold: validated.value.fuzzyThreshold,
    },
  };
}

export async function requireSuperadminContext(): Promise<
  | {
      ok: true;
      supabase: SupabaseClientInstance;
      userId: string;
    }
  | {
      ok: false;
      error: "supabase_not_configured" | "unauthorized" | "superadmin_required";
      status: number;
    }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "supabase_not_configured", status: 500 };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { ok: false, error: "unauthorized", status: 401 };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, is_superadmin, deleted_at")
    .eq("id", user.id)
    .maybeSingle<{
      id: string;
      is_superadmin: boolean;
      deleted_at: string | null;
    }>();

  if (profileError || !profile || profile.deleted_at !== null) {
    return { ok: false, error: "unauthorized", status: 401 };
  }

  if (!profile.is_superadmin) {
    return { ok: false, error: "superadmin_required", status: 401 };
  }

  return { ok: true, supabase, userId: user.id };
}

export async function fetchPublicLanguagesConfig(
  supabase: SupabaseClientInstance
): Promise<DictionarySystemConfig> {
  const [initialLangsRes, settingsRes] = await Promise.all([
    supabase
      .from("languages")
      .select(LANGUAGE_SELECT_COLUMNS)
      .is("deleted_at", null)
      .eq("is_active", true)
      .order("id", { ascending: true }),
    supabase
      .from("dictionary_settings")
      .select("rolling_window_days")
      .eq("id", 1)
      .maybeSingle<{ rolling_window_days: number }>(),
  ]);

  let rawRows = initialLangsRes.data as SupabaseLanguageRow[] | null;
  let langsError = initialLangsRes.error;
  if (langsError && isMissingFuzzyColumnError(langsError)) {
    const legacyRes = await supabase
      .from("languages")
      .select(LANGUAGE_LEGACY_SELECT_COLUMNS)
      .is("deleted_at", null)
      .eq("is_active", true)
      .order("id", { ascending: true });
    rawRows = legacyRes.data as SupabaseLanguageRow[] | null;
    langsError = legacyRes.error;
  }

  if (langsError) {
    throw new Error(langsError.message);
  }

  const languages = (rawRows ?? []).map((row) => mapSupabaseLanguageRow(row));
  const rollingWindowDays = clampRollingWindowDays(
    settingsRes.data?.rolling_window_days ?? DEFAULT_ROLLING_WINDOW_DAYS
  );

  return {
    languages,
    rollingWindowDays,
    deletedLanguageCodes: [],
  };
}

export async function fetchAdminLanguagesRegistry(
  supabase: SupabaseClientInstance
): Promise<LanguageRegistryPayload> {
  const [initialLangsRes, settingsRes] = await Promise.all([
    supabase
      .from("languages")
      .select(LANGUAGE_SELECT_COLUMNS)
      .is("deleted_at", null)
      .order("id", { ascending: true }),
    supabase
      .from("dictionary_settings")
      .select("rolling_window_days")
      .eq("id", 1)
      .maybeSingle<{ rolling_window_days: number }>(),
  ]);

  let rawRows = initialLangsRes.data as SupabaseLanguageRow[] | null;
  let langsError = initialLangsRes.error;
  if (langsError && isMissingFuzzyColumnError(langsError)) {
    const legacyRes = await supabase
      .from("languages")
      .select(LANGUAGE_LEGACY_SELECT_COLUMNS)
      .is("deleted_at", null)
      .order("id", { ascending: true });
    rawRows = legacyRes.data as SupabaseLanguageRow[] | null;
    langsError = legacyRes.error;
  }

  if (langsError) {
    throw new Error(langsError.message);
  }

  const languages = (rawRows ?? []).map((row) => mapSupabaseLanguageRow(row));

  const countEntries = await Promise.all(
    languages.map(async (lang) => {
      const [wordsRes, subsRes, wotdRes] = await Promise.all([
        supabase
          .from("words")
          .select("id", { count: "exact", head: true })
          .eq("language_code", lang.code)
          .is("deleted_at", null),
        supabase
          .from("dictionary_submissions")
          .select("id", { count: "exact", head: true })
          .eq("language_code", lang.code),
        supabase
          .from("word_of_the_day")
          .select("id", { count: "exact", head: true })
          .eq("language_code", lang.code),
      ]);

      return [
        lang.code,
        {
          wordCount: wordsRes.count ?? 0,
          submissionCount: subsRes.count ?? 0,
          wotdCount: wotdRes.count ?? 0,
        },
      ] as const;
    })
  );

  const countsByCode: Record<string, LanguageDependencyCounts> = {};
  for (const [code, counts] of countEntries) {
    countsByCode[code] = counts;
  }

  const rollingWindowDays = clampRollingWindowDays(
    settingsRes.data?.rolling_window_days ?? DEFAULT_ROLLING_WINDOW_DAYS
  );

  return {
    languages,
    rollingWindowDays,
    countsByCode,
  };
}

export function mapPgLanguageError(
  err: { code?: string; message?: string } | null | undefined
): { error: LanguageApiErrorCode; status: number } {
  if (isMissingFuzzyColumnError(err)) {
    return { error: "schema_mismatch", status: 500 };
  }
  const message = (err?.message ?? "").toLowerCase();
  if (
    message.includes("last active") ||
    message.includes("at least one active")
  ) {
    return { error: "last_active", status: 409 };
  }
  if (err?.code === "23505") {
    return { error: "duplicate_code", status: 409 };
  }
  if (err?.code === "23514") {
    if (message.includes("fuzzy")) {
      return { error: "invalid_fuzzy_threshold", status: 400 };
    }
    if (message.includes("threshold")) {
      return { error: "invalid_thresholds", status: 400 };
    }
    if (message.includes("window")) {
      return { error: "invalid_window", status: 400 };
    }
    if (message.includes("code")) {
      return { error: "invalid_code", status: 400 };
    }
  }
  return { error: "database_error", status: 500 };
}

export function parseStrictPositiveInt(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

export function parseRollingWindowDays(raw: unknown): number | null {
  const n = parseStrictPositiveInt(raw);
  if (n === null) return null;
  if (n < MIN_ROLLING_WINDOW_DAYS || n > MAX_ROLLING_WINDOW_DAYS) {
    return null;
  }
  return n;
}
