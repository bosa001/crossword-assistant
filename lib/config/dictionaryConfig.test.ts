import { describe, expect, it } from "vitest";
import { purgeSubmissionsForLanguage } from "@/lib/dashboard/store";
import type { DictionarySystemConfig } from "@/lib/types/domain";
import { MOCK_LANGUAGES, MOCK_SUBMISSIONS, MOCK_WORDS } from "@/lib/mocks/testFixtures";
import { scaleRollingHitsForWindow, searchMockWords } from "@/lib/search/engine";
import {
  applyLanguagePageDraftsInConfig,
  deleteLanguageInConfig,
  filterWordsByDictionaryConfig,
  getActiveLanguages,
  resolveLocaleSyncedDictionaryLanguage,
  toggleLanguageActiveInConfig,
  updateRollingWindowInConfig,
  upsertLanguageInConfig,
} from "./dictionaryConfig";

function getTestDictionaryConfig(): DictionarySystemConfig {
  return {
    languages: MOCK_LANGUAGES.map((l) => ({ ...l })),
    rollingWindowDays: 30,
    deletedLanguageCodes: [],
  };
}

describe("dictionaryConfig & search integration", () => {
  it("adds a new language and validates codes, duplicates, and thresholds", () => {
    const initial = getTestDictionaryConfig();

    const invalidThresh = upsertLanguageInConfig(initial, {
      code: "de",
      name: "German",
      nativeName: "Deutsch",
      isActive: true,
      freqMedThreshold: 100,
      freqHighThreshold: 80,
    });
    expect(invalidThresh.error).toBe("invalid_thresholds");

    const dup = upsertLanguageInConfig(initial, {
      code: "EN",
      name: "English Duplicate",
      nativeName: "English",
      isActive: true,
      freqMedThreshold: 40,
      freqHighThreshold: 100,
    });
    expect(dup.error).toBe("duplicate_code");

    const added = upsertLanguageInConfig(initial, {
      code: "DE",
      name: "German",
      nativeName: "Deutsch",
      isActive: true,
      freqMedThreshold: 30,
      freqHighThreshold: 90,
    });
    expect(added.error).toBeUndefined();
    expect(added.config.languages.some((l) => l.code === "de")).toBe(true);
    expect(getActiveLanguages(added.config).map((l) => l.code)).toContain("de");
  });

  it("toggles active languages while keeping at least one language active", () => {
    const initial = getTestDictionaryConfig();

    const firstToggle = toggleLanguageActiveInConfig(initial, 2); // deactivate sl
    expect(firstToggle.error).toBeUndefined();
    expect(getActiveLanguages(firstToggle.config).map((l) => l.code)).toEqual(["en"]);

    const secondToggle = toggleLanguageActiveInConfig(firstToggle.config, 1); // try deactivating last (en)
    expect(secondToggle.error).toBe("last_active");
  });

  it("applies staged rolling window and active language overrides together and validates guards", () => {
    const initial = getTestDictionaryConfig();

    const invalidWindow = applyLanguagePageDraftsInConfig(initial, {
      rollingWindowDays: 0,
      activeOverrides: { 2: false },
    });
    expect(invalidWindow.error).toBe("invalid_window");
    expect(invalidWindow.config).toBe(initial);

    const allInactive = applyLanguagePageDraftsInConfig(initial, {
      rollingWindowDays: 45,
      activeOverrides: { 1: false, 2: false },
    });
    expect(allInactive.error).toBe("last_active");
    expect(allInactive.config).toBe(initial);

    const committed = applyLanguagePageDraftsInConfig(initial, {
      rollingWindowDays: 45,
      activeOverrides: { 2: false },
    });
    expect(committed.error).toBeUndefined();
    expect(committed.config.rollingWindowDays).toBe(45);
    expect(getActiveLanguages(committed.config).map((l) => l.code)).toEqual(["en"]);
  });

  it("scales hits by rollingWindowDays and applies adjusted Med/High thresholds in searchMockWords", () => {
    let config = getTestDictionaryConfig();
    // Adjust English thresholds: med = 30, high = 60
    const updatedLang = upsertLanguageInConfig(config, {
      id: 1,
      code: "en",
      name: "English",
      nativeName: "English",
      isActive: true,
      freqMedThreshold: 30,
      freqHighThreshold: 60,
    });
    config = updateRollingWindowInConfig(updatedLang.config, 15);

    expect(config.rollingWindowDays).toBe(15);
    // "Ward" has rollingHits30d = 88 -> scaled to 15d = 44 (which is Med under 30..59)
    expect(scaleRollingHitsForWindow(88, 15)).toBe(44);

    const results = searchMockWords(MOCK_WORDS, config.languages, {
      query: "w?rd",
      languageCode: "en",
      includeFuzzy: false,
      rollingWindowDays: config.rollingWindowDays,
    });

    const word = results.find((r) => r.word === "Word");
    const ward = results.find((r) => r.word === "Ward");
    // Word: 260 * 15 / 30 = 130 -> High (>= 60)
    expect(word?.rollingHits30d).toBe(130);
    expect(word?.frequencyTier).toBe("high");
    // Ward: 88 * 15 / 30 = 44 -> Med (30..59)
    expect(ward?.rollingHits30d).toBe(44);
    expect(ward?.frequencyTier).toBe("med");
  });

  it("deletes a language, enforces last-active and last-language guards, and purges its words & submissions", () => {
    const initial = getTestDictionaryConfig();

    // Deactivate Slovenian so English is the only active language
    const toggled = toggleLanguageActiveInConfig(initial, 2);
    expect(toggled.error).toBeUndefined();

    // Deleting the sole active language must fail with last_active
    const blockedActive = deleteLanguageInConfig(toggled.config, 1);
    expect(blockedActive.error).toBe("last_active");

    // Re-activate Slovenian or delete inactive Slovenian cleanly
    const deleteSl = deleteLanguageInConfig(initial, 2);
    expect(deleteSl.error).toBeUndefined();
    expect(deleteSl.deletedCode).toBe("sl");
    expect(deleteSl.config.languages.map((l) => l.code)).toEqual(["en"]);
    expect(deleteSl.config.deletedLanguageCodes).toContain("sl");

    // Cannot delete the last remaining language
    const blockedLast = deleteLanguageInConfig(deleteSl.config, 1);
    expect(blockedLast.error).toBe("last_language");

    // All words in deleted language are excluded from dictionary & search
    const filteredWords = filterWordsByDictionaryConfig(MOCK_WORDS, deleteSl.config);
    expect(filteredWords.some((w) => w.languageCode === "sl")).toBe(false);
    expect(filteredWords.some((w) => w.languageCode === "en")).toBe(true);

    const slSearchAfterDelete = searchMockWords(filteredWords, deleteSl.config.languages, {
      query: "*",
      languageCode: "sl",
      includeFuzzy: false,
    });
    expect(slSearchAfterDelete).toHaveLength(0);

    // Submissions in deleted language are purged while others remain
    const remainingSubs = purgeSubmissionsForLanguage(MOCK_SUBMISSIONS, "sl");
    expect(remainingSubs.some((s) => s.languageCode === "sl")).toBe(false);
    expect(remainingSubs.length).toBeLessThanOrEqual(MOCK_SUBMISSIONS.length);
  });

  it("syncs dictionary language to website locale when active, and keeps current language otherwise", () => {
    const languages = [
      { code: "en" },
      { code: "sl" },
      { code: "de" },
    ];

    expect(
      resolveLocaleSyncedDictionaryLanguage({
        activeLanguages: languages,
        currentLanguageCode: "de",
        websiteLocale: "sl",
      })
    ).toBe("sl");

    expect(
      resolveLocaleSyncedDictionaryLanguage({
        activeLanguages: [{ code: "en" }, { code: "de" }],
        currentLanguageCode: "de",
        websiteLocale: "sl",
      })
    ).toBe("de");

    expect(
      resolveLocaleSyncedDictionaryLanguage({
        activeLanguages: [{ code: "en" }, { code: "de" }],
        currentLanguageCode: "fr",
        websiteLocale: "sl",
      })
    ).toBe("en");
  });
});
