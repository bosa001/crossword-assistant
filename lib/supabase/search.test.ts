import { describe, expect, it } from "vitest";
import {
  fetchWordOfTheDayFromDb,
  getDeterministicDailyIndex,
  parseWotdLanguageCode,
  searchSupabaseApprovedWords,
  validatePublicSearchRequest,
  wildcardQueryToIlikePattern,
} from "./search";

function createMockSupabase(options: {
  languages?: Array<{
    id: number;
    code: string;
    name: string;
    native_name: string;
    is_active: boolean;
    freq_med_threshold: number;
    freq_high_threshold: number;
    fuzzy_threshold?: number;
  }>;
  wordsCountByLang?: Record<string, number>;
  pickedWordByLang?: Record<
    string,
    {
      id: number;
      word: string;
      length: number;
      language_code: string;
      status: "approved";
      rolling_hits_30d: number;
      deleted_at: null;
      word_meanings: Array<{
        id: number;
        word_id: number;
        meaning: string;
        status: "approved";
        deleted_at: null;
      }>;
    } | null
  >;
  pinnedWotdByLang?: Record<
    string,
    {
      word_id: number | null;
      word: string;
      language_code: string;
      meaning_en: string;
      meaning_sl: string;
    } | null
  >;
  wordRows?: Array<{
    id: number;
    word: string;
    length: number;
    language_code: string;
    status: "approved";
    rolling_hits_30d: number;
    deleted_at: null;
    word_meanings: Array<{
      id: number;
      word_id: number;
      meaning: string;
      status: "approved";
      deleted_at: null;
    }>;
  }>;
  recordedWordQueries?: Array<{
    ilikes: Array<[string, string]>;
    inIds?: number[];
  }>;
}) {
  const activeLanguages = options.languages ?? [
    {
      id: 1,
      code: "en",
      name: "English",
      native_name: "English",
      is_active: true,
      freq_med_threshold: 55,
      freq_high_threshold: 140,
      fuzzy_threshold: 25,
    },
    {
      id: 2,
      code: "sl",
      name: "Slovenian",
      native_name: "Slovenščina",
      is_active: true,
      freq_med_threshold: 40,
      freq_high_threshold: 110,
      fuzzy_threshold: 25,
    },
  ];

  const ilikeToRegex = (pattern: string) => {
    let rx = "^";
    for (let i = 0; i < pattern.length; i++) {
      const ch = pattern[i];
      if (ch === "\\" && i + 1 < pattern.length) {
        rx += pattern[i + 1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        i++;
      } else if (ch === "%") {
        rx += ".*";
      } else if (ch === "_") {
        rx += ".";
      } else {
        rx += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }
    }
    rx += "$";
    return new RegExp(rx, "i");
  };

  return {
    from(table: string) {
      const state: {
        table: string;
        selectOpts?: { count?: string; head?: boolean };
        filters: Record<string, unknown>;
        ilikes: Array<[string, string]>;
        inFilters: Record<string, unknown[]>;
      } = { table, filters: {}, ilikes: [], inFilters: {} };

      const builder = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          state.selectOpts = opts;
          return builder;
        },
        eq(col: string, val: unknown) {
          state.filters[col] = val;
          return builder;
        },
        is(col: string, val: unknown) {
          state.filters[col] = val;
          return builder;
        },
        ilike(col: string, val: unknown) {
          state.filters[col] = val;
          state.ilikes.push([col, String(val)]);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          state.inFilters[col] = vals;
          return builder;
        },
        order() {
          return builder;
        },
        range() {
          return builder;
        },
        limit() {
          return builder;
        },
        then(resolve: (val: unknown) => void) {
          if (state.table === "languages") {
            return Promise.resolve({
              data: activeLanguages.filter((l) => l.is_active),
              error: null,
            }).then(resolve);
          }
          if (state.table === "words" && state.selectOpts?.head) {
            const lang = String(state.filters.language_code ?? "");
            return Promise.resolve({
              count: options.wordsCountByLang?.[lang] ?? 0,
              error: null,
            }).then(resolve);
          }
          if (state.table === "words" && options.wordRows) {
            options.recordedWordQueries?.push({
              ilikes: [...state.ilikes],
              inIds: state.inFilters.id as number[] | undefined,
            });
            const filtered = options.wordRows.filter((row) => {
              if (
                state.filters.language_code &&
                row.language_code !== state.filters.language_code
              ) {
                return false;
              }
              if (
                state.filters.length !== undefined &&
                row.length !== state.filters.length
              ) {
                return false;
              }
              if (
                state.inFilters.id &&
                !state.inFilters.id.includes(row.id)
              ) {
                return false;
              }
              for (const [col, pat] of state.ilikes) {
                if (col === "word" && !ilikeToRegex(pat).test(row.word)) {
                  return false;
                }
              }
              return true;
            });
            return Promise.resolve({ data: filtered, error: null }).then(
              resolve
            );
          }
          if (state.table === "word_meanings" && options.wordRows) {
            const allMeanings = options.wordRows.flatMap(
              (w) => w.word_meanings
            );
            const filteredMeanings = allMeanings.filter((m) => {
              for (const [col, pat] of state.ilikes) {
                if (col === "meaning" && !ilikeToRegex(pat).test(m.meaning)) {
                  return false;
                }
              }
              return true;
            });
            return Promise.resolve({
              data: filteredMeanings.map((m) => ({ word_id: m.word_id })),
              error: null,
            }).then(resolve);
          }
          return Promise.resolve({ data: null, error: null }).then(resolve);
        },
        maybeSingle() {
          if (state.table === "dictionary_settings") {
            return Promise.resolve({
              data: { rolling_window_days: 30 },
              error: null,
            });
          }
          if (state.table === "word_of_the_day") {
            const lang = String(state.filters.language_code ?? "");
            return Promise.resolve({
              data: options.pinnedWotdByLang?.[lang] ?? null,
              error: null,
            });
          }
          if (state.table === "words") {
            const lang = String(state.filters.language_code ?? "");
            const row = options.pickedWordByLang?.[lang] ?? null;
            return Promise.resolve({
              data: row,
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
      };

      return builder;
    },
  } as unknown as Parameters<typeof fetchWordOfTheDayFromDb>[0];
}

describe("supabase live search helpers", () => {
  it("converts crossword wildcard queries into safe SQL ILIKE patterns", () => {
    expect(wildcardQueryToIlikePattern("s?r*")).toBe("s_r%");
    expect(wildcardQueryToIlikePattern("p***z?e")).toBe("p%z_e");
    expect(wildcardQueryToIlikePattern("100%_a\\b?")).toBe("100\\%\\_a\\\\b_");
  });

  it("validates public search request inputs and clamps limits", () => {
    expect(
      validatePublicSearchRequest({
        query: "  čeb* ",
        languageCode: "SL",
        limit: 5,
        includeFuzzy: true,
      })
    ).toEqual({
      ok: true,
      value: {
        query: "čeb*",
        languageCode: "sl",
        exactLength: undefined,
        minFreq: undefined,
        maxFreq: undefined,
        excludeTerms: [],
        includeFuzzy: true,
        limit: 5,
      },
    });

    expect(
      validatePublicSearchRequest({
        query: "puzzle",
        languageCode: "en",
        limit: 999,
      })
    ).toMatchObject({ ok: true, value: { limit: 200 } });

    expect(
      validatePublicSearchRequest({
        query: "   ",
        languageCode: "en",
      })
    ).toEqual({ ok: false, error: "empty_query" });

    expect(
      validatePublicSearchRequest({
        query: "",
        languageCode: "en",
        exactLength: 5,
      })
    ).toMatchObject({
      ok: true,
      value: {
        query: "",
        languageCode: "en",
        exactLength: 5,
      },
    });

    expect(
      validatePublicSearchRequest({
        query: "  ",
        languageCode: "sl",
        minFreq: 10,
        excludeTerms: ["test"],
      })
    ).toMatchObject({
      ok: true,
      value: {
        query: "",
        languageCode: "sl",
        minFreq: 10,
        excludeTerms: ["test"],
      },
    });

    expect(
      validatePublicSearchRequest({
        query: "<script>alert(1)</script>",
        languageCode: "en",
      })
    ).toEqual({ ok: false, error: "unsafe_input" });

    expect(
      validatePublicSearchRequest({
        query: "puzzle",
        languageCode: "invalid!",
      })
    ).toEqual({ ok: false, error: "invalid_language" });

    expect(
      validatePublicSearchRequest({
        query: "ap?? & pisatelj",
        languageCode: "sl",
        includeFuzzy: true,
      })
    ).toMatchObject({
      ok: true,
      value: {
        query: "ap?? & pisatelj",
        languageCode: "sl",
        includeFuzzy: false,
      },
    });

    expect(
      validatePublicSearchRequest({
        query: " & & ",
        languageCode: "sl",
      })
    ).toEqual({ ok: false, error: "empty_query" });
  });

  it("validates WOTD language code and computes deterministic daily index", () => {
    expect(parseWotdLanguageCode(undefined)).toEqual({
      ok: true,
      languageCode: "en",
    });
    expect(parseWotdLanguageCode("SL")).toEqual({
      ok: true,
      languageCode: "sl",
    });
    expect(parseWotdLanguageCode("en<script>")).toEqual({
      ok: false,
      error: "invalid_language",
    });

    const idxA = getDeterministicDailyIndex("2026-12-10", "sl", 10);
    const idxB = getDeterministicDailyIndex("2026-12-10", "sl", 10);
    expect(idxA).toBe(idxB);
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxA).toBeLessThan(10);
    expect(getDeterministicDailyIndex("2026-12-10", "sl", 1)).toBe(0);
  });

  it("returns null for WOTD when the web page language has no approved words", async () => {
    const mockSupabase = createMockSupabase({
      wordsCountByLang: { en: 0, sl: 2 },
      pinnedWotdByLang: {
        en: {
          word_id: 99,
          word: "ORPHAN",
          language_code: "en",
          meaning_en: "Should not appear when EN dictionary is empty",
          meaning_sl: "Ne sme se prikazati",
        },
      },
      pickedWordByLang: {
        sl: {
          id: 1,
          word: "KARAFA",
          length: 6,
          language_code: "sl",
          status: "approved",
          rolling_hits_30d: 0,
          deleted_at: null,
          word_meanings: [
            {
              id: 11,
              word_id: 1,
              meaning: "Brušena steklena posoda, podobna vrču",
              status: "approved",
              deleted_at: null,
            },
          ],
        },
      },
    });

    await expect(
      fetchWordOfTheDayFromDb(mockSupabase, "en", "2026-12-10")
    ).resolves.toBeNull();

    await expect(
      fetchWordOfTheDayFromDb(mockSupabase, "sl", "2026-12-10")
    ).resolves.toEqual({
      word: "KARAFA",
      languageCode: "sl",
      meaningEn: "Brušena steklena posoda, podobna vrču",
      meaningSl: "Brušena steklena posoda, podobna vrču",
    });
  });

  it("uses verified pinned WOTD entry for the matching web page language when available", async () => {
    const mockSupabase = createMockSupabase({
      wordsCountByLang: { en: 5, sl: 2 },
      pinnedWotdByLang: {
        en: {
          word_id: 1,
          word: "SERENDIPITY",
          language_code: "en",
          meaning_en: "Happy chance discovery",
          meaning_sl: "Srečno naključje",
        },
      },
      pickedWordByLang: {
        en: {
          id: 1,
          word: "SERENDIPITY",
          length: 11,
          language_code: "en",
          status: "approved",
          rolling_hits_30d: 5,
          deleted_at: null,
          word_meanings: [],
        },
      },
    });

    await expect(
      fetchWordOfTheDayFromDb(mockSupabase, "en", "2026-12-10")
    ).resolves.toEqual({
      word: "SERENDIPITY",
      languageCode: "en",
      meaningEn: "Happy chance discovery",
      meaningSl: "Srečno naključje",
    });
  });

  it("intersects wildcard word clauses and plain meaning/word clauses for & queries without running fuzzy queries", async () => {
    const recordedWordQueries: Array<{
      ilikes: Array<[string, string]>;
      inIds?: number[];
    }> = [];

    const mockSupabase = createMockSupabase({
      recordedWordQueries,
      wordRows: [
        {
          id: 1,
          word: "Apol",
          length: 4,
          language_code: "sl",
          status: "approved",
          rolling_hits_30d: 80,
          deleted_at: null,
          word_meanings: [
            {
              id: 11,
              word_id: 1,
              meaning: "Slovenski pisatelj.",
              status: "approved",
              deleted_at: null,
            },
          ],
        },
        {
          id: 2,
          word: "Apex",
          length: 4,
          language_code: "sl",
          status: "approved",
          rolling_hits_30d: 140,
          deleted_at: null,
          word_meanings: [
            {
              id: 21,
              word_id: 2,
              meaning: "Najvišji vrh.",
              status: "approved",
              deleted_at: null,
            },
          ],
        },
        {
          id: 3,
          word: "Apor",
          length: 4,
          language_code: "sl",
          status: "approved",
          rolling_hits_30d: 10,
          deleted_at: null,
          word_meanings: [
            {
              id: 31,
              word_id: 3,
              meaning: "Zastarelo za pisatelja?",
              status: "approved",
              deleted_at: null,
            },
          ],
        },
      ],
    });

    const response = await searchSupabaseApprovedWords(mockSupabase, {
      query: "ap?? & pisatelj",
      languageCode: "sl",
      exactLength: 4,
      includeFuzzy: true,
    });

    expect(response.ok).toBe(true);
    if (response.ok) {
      expect(response.results.map((r) => r.word)).toEqual(["Apol", "Apor"]);
      expect(response.results.every((r) => r.matchReason === "word_and_meaning")).toBe(
        true
      );
    }

    // No unfiltered fuzzy pool query should be executed when & is present
    expect(recordedWordQueries.some((q) => q.ilikes.length === 0)).toBe(false);
  });

  it("filters fuzzy suggestions using the language fuzzy_threshold from Supabase", async () => {
    const wordRows = [
      {
        id: 1,
        word: "Serendipity",
        length: 11,
        language_code: "en",
        status: "approved" as const,
        rolling_hits_30d: 200,
        deleted_at: null,
        word_meanings: [
          {
            id: 11,
            word_id: 1,
            meaning: "Lucky discovery.",
            status: "approved" as const,
            deleted_at: null,
          },
        ],
      },
    ];

    const strictSupabase = createMockSupabase({
      languages: [
        {
          id: 1,
          code: "en",
          name: "English",
          native_name: "English",
          is_active: true,
          freq_med_threshold: 55,
          freq_high_threshold: 140,
          fuzzy_threshold: 95,
        },
      ],
      wordRows,
    });
    const strictRes = await searchSupabaseApprovedWords(strictSupabase, {
      query: "serendpity",
      languageCode: "en",
      includeFuzzy: true,
    });
    expect(strictRes.ok).toBe(true);
    if (strictRes.ok) {
      expect(strictRes.results).toEqual([]);
    }

    const permissiveSupabase = createMockSupabase({
      languages: [
        {
          id: 1,
          code: "en",
          name: "English",
          native_name: "English",
          is_active: true,
          freq_med_threshold: 55,
          freq_high_threshold: 140,
          fuzzy_threshold: 40,
        },
      ],
      wordRows,
    });
    const permissiveRes = await searchSupabaseApprovedWords(permissiveSupabase, {
      query: "serendpity",
      languageCode: "en",
      includeFuzzy: true,
    });
    expect(permissiveRes.ok).toBe(true);
    if (permissiveRes.ok) {
      expect(permissiveRes.results.map((r) => r.word)).toEqual(["Serendipity"]);
      expect(permissiveRes.results[0]?.matchReason).toBe("fuzzy");
    }
  });
});
