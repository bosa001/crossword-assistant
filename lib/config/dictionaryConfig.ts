import { MOCK_DICTIONARY_STATS, MOCK_LANGUAGES } from "@/lib/mocks/data";
import { safeJsonParse, validateLanguageInput } from "@/lib/security/validation";
import type {
  DictionarySystemConfig,
  Language,
  WordEntry,
} from "@/lib/types/domain";

export const DICTIONARY_CONFIG_STORAGE_KEY = "ca-dictionary-config-v1";
export const DICTIONARY_CONFIG_UPDATED_EVENT = "ca-dictionary-config-updated";

export const MIN_ROLLING_WINDOW_DAYS = 1;
export const MAX_ROLLING_WINDOW_DAYS = 365;
export const DEFAULT_ROLLING_WINDOW_DAYS =
  MOCK_DICTIONARY_STATS.rollingWindowDays || 30;

export const MIN_FUZZY_THRESHOLD = 1;
export const MAX_FUZZY_THRESHOLD = 100;
export const DEFAULT_FUZZY_THRESHOLD = 25;

export function getInitialDictionaryConfig(): DictionarySystemConfig {
  return {
    languages: MOCK_LANGUAGES.map((l) => ({ ...l })),
    rollingWindowDays: DEFAULT_ROLLING_WINDOW_DAYS,
    deletedLanguageCodes: [],
  };
}

export function normalizeLanguageCode(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
}

export function clampRollingWindowDays(days: number): number {
  if (!Number.isFinite(days)) return DEFAULT_ROLLING_WINDOW_DAYS;
  const rounded = Math.round(days);
  return Math.min(
    MAX_ROLLING_WINDOW_DAYS,
    Math.max(MIN_ROLLING_WINDOW_DAYS, rounded)
  );
}

export function clampFuzzyThreshold(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_FUZZY_THRESHOLD;
  const rounded = Math.round(n);
  return Math.min(MAX_FUZZY_THRESHOLD, Math.max(MIN_FUZZY_THRESHOLD, rounded));
}

export function getActiveLanguages(config: DictionarySystemConfig): Language[] {
  const active = config.languages.filter((l) => l.isActive);
  return active.length > 0 ? active : config.languages.slice(0, 1);
}

export function resolveLocaleSyncedDictionaryLanguage(params: {
  activeLanguages: ReadonlyArray<Pick<Language, "code">>;
  currentLanguageCode: string;
  websiteLocale: string;
}): string {
  const { activeLanguages, currentLanguageCode, websiteLocale } = params;
  const normalizedWebsite = websiteLocale.trim().toLowerCase();
  const websiteMatch = activeLanguages.find(
    (l) => l.code.toLowerCase() === normalizedWebsite
  );
  if (websiteMatch) {
    return websiteMatch.code;
  }
  const normalizedCurrent = currentLanguageCode.trim().toLowerCase();
  const currentMatch = activeLanguages.find(
    (l) => l.code.toLowerCase() === normalizedCurrent
  );
  if (currentMatch) {
    return currentMatch.code;
  }
  return activeLanguages[0]?.code ?? currentLanguageCode;
}

export function upsertLanguageInConfig(
  config: DictionarySystemConfig,
  input: {
    id?: number;
    code: string;
    name: string;
    nativeName: string;
    isActive: boolean;
    freqMedThreshold: number;
    freqHighThreshold: number;
    fuzzyThreshold?: number;
  }
): {
  config: DictionarySystemConfig;
  error?:
    | "invalid_code"
    | "duplicate_code"
    | "invalid_fields"
    | "too_long"
    | "unsafe_input"
    | "invalid_thresholds"
    | "invalid_fuzzy_threshold"
    | "last_active";
} {
  const validated = validateLanguageInput(
    {
      code: input.code,
      name: input.name,
      nativeName: input.nativeName,
      freqMedThreshold: input.freqMedThreshold,
      freqHighThreshold: input.freqHighThreshold,
      fuzzyThreshold: input.fuzzyThreshold,
    },
    "dictionary-languages"
  );
  if (!validated.ok) {
    if (validated.errorCode === "unsafe_input") {
      return { config, error: "unsafe_input" };
    }
    if (validated.errorCode === "too_long") {
      return { config, error: "too_long" };
    }
    if (validated.errorCode === "invalid_thresholds") {
      return { config, error: "invalid_thresholds" };
    }
    if (validated.errorCode === "invalid_fuzzy_threshold") {
      return { config, error: "invalid_fuzzy_threshold" };
    }
    return { config, error: "invalid_fields" };
  }

  const cleanCode = normalizeLanguageCode(validated.value.code);
  const cleanName = validated.value.name;
  const cleanNative = validated.value.nativeName;
  const med = validated.value.freqMedThreshold;
  const high = validated.value.freqHighThreshold;
  const fuzzy = validated.value.fuzzyThreshold;

  if (!cleanCode || cleanCode.length < 2 || cleanCode.length > 8) {
    return { config, error: "invalid_code" };
  }

  const duplicate = config.languages.find(
    (l) => l.code.toLowerCase() === cleanCode && l.id !== input.id
  );
  if (duplicate) {
    return { config, error: "duplicate_code" };
  }

  if (input.id !== undefined) {
    const activeOthers = config.languages.filter(
      (l) => l.id !== input.id && l.isActive
    ).length;
    if (!input.isActive && activeOthers === 0) {
      return { config, error: "last_active" };
    }

    return {
      config: {
        ...config,
        languages: config.languages.map((l) =>
          l.id === input.id
            ? {
                ...l,
                code: cleanCode,
                name: cleanName,
                nativeName: cleanNative,
                isActive: input.isActive,
                freqMedThreshold: med,
                freqHighThreshold: high,
                fuzzyThreshold: fuzzy,
              }
            : l
        ),
      },
    };
  }

  const nextId =
    config.languages.reduce((max, l) => Math.max(max, l.id), 0) + 1;

  return {
    config: {
      ...config,
      languages: [
        ...config.languages,
        {
          id: nextId,
          code: cleanCode,
          name: cleanName,
          nativeName: cleanNative,
          isActive: input.isActive,
          freqMedThreshold: med,
          freqHighThreshold: high,
          fuzzyThreshold: fuzzy,
        },
      ],
    },
  };
}

export function toggleLanguageActiveInConfig(
  config: DictionarySystemConfig,
  languageId: number
): { config: DictionarySystemConfig; error?: "last_active" } {
  const target = config.languages.find((l) => l.id === languageId);
  if (!target) return { config };

  if (target.isActive) {
    const otherActive = config.languages.filter(
      (l) => l.id !== languageId && l.isActive
    ).length;
    if (otherActive === 0) {
      return { config, error: "last_active" };
    }
  }

  return {
    config: {
      ...config,
      languages: config.languages.map((l) =>
        l.id === languageId ? { ...l, isActive: !l.isActive } : l
      ),
    },
  };
}

export function updateRollingWindowInConfig(
  config: DictionarySystemConfig,
  days: number
): DictionarySystemConfig {
  return {
    ...config,
    rollingWindowDays: clampRollingWindowDays(days),
  };
}

export function applyLanguagePageDraftsInConfig(
  baseConfig: DictionarySystemConfig,
  drafts: {
    rollingWindowDays?: number;
    activeOverrides?: Record<number, boolean>;
  }
): {
  config: DictionarySystemConfig;
  error?: "invalid_window" | "last_active";
} {
  let nextWindow = baseConfig.rollingWindowDays;
  if (drafts.rollingWindowDays !== undefined) {
    const raw = Number(drafts.rollingWindowDays);
    if (
      !Number.isFinite(raw) ||
      raw < MIN_ROLLING_WINDOW_DAYS ||
      raw > MAX_ROLLING_WINDOW_DAYS
    ) {
      return { config: baseConfig, error: "invalid_window" };
    }
    nextWindow = Math.round(raw);
  }

  const overrides = drafts.activeOverrides ?? {};
  const nextLanguages = baseConfig.languages.map((lang) =>
    Object.prototype.hasOwnProperty.call(overrides, lang.id)
      ? { ...lang, isActive: Boolean(overrides[lang.id]) }
      : lang
  );

  if (!nextLanguages.some((l) => l.isActive)) {
    return { config: baseConfig, error: "last_active" };
  }

  return {
    config: {
      ...baseConfig,
      rollingWindowDays: nextWindow,
      languages: nextLanguages,
    },
  };
}

export function deleteLanguageInConfig(
  config: DictionarySystemConfig,
  languageId: number
): {
  config: DictionarySystemConfig;
  deletedCode?: string;
  error?: "not_found" | "last_language" | "last_active";
} {
  if (config.languages.length <= 1) {
    return { config, error: "last_language" };
  }
  const target = config.languages.find((l) => l.id === languageId);
  if (!target) {
    return { config, error: "not_found" };
  }
  if (target.isActive) {
    const otherActive = config.languages.filter(
      (l) => l.id !== languageId && l.isActive
    ).length;
    if (otherActive === 0) {
      return { config, error: "last_active" };
    }
  }

  const deletedLower = target.code.trim().toLowerCase();
  const prevDeleted = config.deletedLanguageCodes ?? [];
  const nextDeleted = prevDeleted.includes(deletedLower)
    ? prevDeleted
    : [...prevDeleted, deletedLower];

  return {
    deletedCode: target.code,
    config: {
      ...config,
      languages: config.languages.filter((l) => l.id !== languageId),
      deletedLanguageCodes: nextDeleted,
    },
  };
}

export function filterWordsByDictionaryConfig(
  words: WordEntry[],
  config: DictionarySystemConfig
): WordEntry[] {
  const deletedSet = new Set(
    (config.deletedLanguageCodes ?? []).map((c) => c.toLowerCase())
  );
  const configuredCodes = new Set(
    config.languages.map((l) => l.code.toLowerCase())
  );
  return words.filter((w) => {
    const code = w.languageCode.toLowerCase();
    return !deletedSet.has(code) && configuredCodes.has(code);
  });
}

export function loadDictionaryConfig(): DictionarySystemConfig {
  if (typeof window === "undefined") return getInitialDictionaryConfig();
  try {
    const raw = window.localStorage.getItem(DICTIONARY_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = safeJsonParse<Partial<DictionarySystemConfig>>(
        raw,
        "dictionary-config-storage"
      );
      if (
        parsed &&
        typeof parsed === "object" &&
        Array.isArray(parsed.languages) &&
        parsed.languages.length > 0
      ) {
        return {
          languages: parsed.languages.map((lang) => ({
            ...lang,
            fuzzyThreshold: clampFuzzyThreshold(lang.fuzzyThreshold),
          })),
          rollingWindowDays: clampRollingWindowDays(
            parsed.rollingWindowDays ?? DEFAULT_ROLLING_WINDOW_DAYS
          ),
          deletedLanguageCodes: Array.isArray(parsed.deletedLanguageCodes)
            ? parsed.deletedLanguageCodes
            : [],
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return getInitialDictionaryConfig();
}

export function saveDictionaryConfig(config: DictionarySystemConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      DICTIONARY_CONFIG_STORAGE_KEY,
      JSON.stringify(config)
    );
    window.dispatchEvent(new CustomEvent(DICTIONARY_CONFIG_UPDATED_EVENT));
  } catch {
    // ignore storage errors
  }
}
