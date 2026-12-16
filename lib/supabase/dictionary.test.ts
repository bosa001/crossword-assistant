import { describe, expect, it } from "vitest";
import {
  deleteSubmissionsBatch,
  escapeIlikePattern,
  fetchSubmissionsRegistryPayload,
  findLiveDuplicateWordInDb,
  mapPgDictionaryError,
  mapSupabaseSubmissionRow,
  mapSupabaseWordRow,
  normalizeSubmissionWord,
  parseMeaningCountFilter,
  parseStrictPositiveInt,
  searchLiveApprovedWordsInDb,
  validateSupabaseSubmissionInput,
} from "./dictionary";

describe("supabase dictionary helpers", () => {
  it("validates bilingual submission inputs and enforces Supabase column limits", () => {
    const ok = validateSupabaseSubmissionInput({
      word: "  Čebelica ",
      meaning: "Majhna medonosna žuželka.",
      languageCode: "SL",
    });
    expect(ok).toEqual({
      ok: true,
      value: {
        word: "Čebelica",
        meaning: "Majhna medonosna žuželka.",
        languageCode: "sl",
      },
    });

    const editWordOk = validateSupabaseSubmissionInput({
      word: "RenamedWord",
      meaning: "",
      languageCode: "en",
      allowEmptyMeaning: true,
    });
    expect(editWordOk).toEqual({
      ok: true,
      value: {
        word: "RenamedWord",
        meaning: "",
        languageCode: "en",
      },
    });

    expect(
      validateSupabaseSubmissionInput({
        word: "a".repeat(65),
        meaning: "Valid meaning",
        languageCode: "en",
      })
    ).toEqual({ ok: false, error: "too_long" });

    expect(
      validateSupabaseSubmissionInput({
        word: "Valid",
        meaning: "m".repeat(501),
        languageCode: "en",
      })
    ).toEqual({ ok: false, error: "too_long" });

    expect(
      validateSupabaseSubmissionInput({
        word: "<script>alert(1)</script>",
        meaning: "Bad",
        languageCode: "en",
      })
    ).toEqual({ ok: false, error: "unsafe_input" });

    expect(
      validateSupabaseSubmissionInput({
        word: "Word",
        meaning: "Meaning",
        languageCode: "invalid_lang!",
      })
    ).toEqual({ ok: false, error: "invalid_language" });
  });

  it("escapes LIKE wildcards safely for Supabase ilike filters", () => {
    expect(escapeIlikePattern("100%_test\\word")).toBe("100\\%\\_test\\\\word");
  });

  it("maps submission rows with author lookup and fallback for hidden deleted authors", () => {
    const nicknames = new Map<string, string>([["u1", "Sandi"]]);
    const mappedVisible = mapSupabaseSubmissionRow(
      {
        id: 101,
        type: "WORD",
        word: "Puzzle",
        language_code: "en",
        meaning: "A game or problem.",
        status: "pending",
        submitted_by_id: "u1",
        existing_word_id: null,
        target_meaning_id: null,
        previous_word: null,
        previous_meaning: null,
        reviewed_by_id: null,
        reviewed_at: null,
        created_at: "2026-12-10T10:00:00.000Z",
      },
      nicknames
    );
    expect(mappedVisible.submittedBy).toBe("Sandi");

    const mappedDeleted = mapSupabaseSubmissionRow(
      {
        id: 102,
        type: "MEANING",
        word: "Puzzle",
        language_code: "en",
        meaning: "Extra clue.",
        status: "approved",
        submitted_by_id: "u-missing",
        existing_word_id: 5,
        target_meaning_id: null,
        previous_word: null,
        previous_meaning: null,
        reviewed_by_id: "u1",
        reviewed_at: "2026-12-10T11:00:00.000Z",
        created_at: "2026-12-10T10:30:00.000Z",
      },
      nicknames
    );
    expect(mappedDeleted.submittedBy).toBe("Deleted user");
    expect(mappedDeleted.existingWordId).toBe(5);
  });

  it("filters out soft-deleted and unapproved meanings when mapping live words", () => {
    const mapped = mapSupabaseWordRow({
      id: 7,
      word: "Serendipity",
      length: 11,
      language_code: "en",
      status: "approved",
      rolling_hits_30d: 42,
      deleted_at: null,
      word_meanings: [
        {
          id: 1,
          word_id: 7,
          meaning: "Approved meaning",
          status: "approved",
          deleted_at: null,
        },
        {
          id: 2,
          word_id: 7,
          meaning: "Soft deleted meaning",
          status: "approved",
          deleted_at: "2026-12-09T00:00:00.000Z",
        },
        {
          id: 3,
          word_id: 7,
          meaning: "Pending meaning",
          status: "pending",
          deleted_at: null,
        },
      ],
    });
    expect(mapped.meanings).toHaveLength(1);
    expect(mapped.meanings[0].meaning).toBe("Approved meaning");
  });

  it("maps PostgreSQL trigger and constraint errors to clear API error codes", () => {
    expect(
      mapPgDictionaryError({
        code: "23514",
        message: "Free tier monthly dictionary submission limit (5) reached",
      })
    ).toEqual({ error: "quota_reached", status: 409 });

    expect(
      mapPgDictionaryError({
        code: "42501",
        message: "new row violates row-level security policy",
      })
    ).toEqual({ error: "permission_denied", status: 401 });

    expect(
      mapPgDictionaryError({
        code: "23503",
        message: "violates foreign key constraint",
      })
    ).toEqual({ error: "invalid_language", status: 400 });

    expect(
      mapPgDictionaryError({
        code: "23514",
        message: "violates check constraint chk_submissions_word_len",
      })
    ).toEqual({ error: "too_long", status: 400 });
  });

  it("parses strict positive integers safely", () => {
    expect(parseStrictPositiveInt(42)).toBe(42);
    expect(parseStrictPositiveInt("105")).toBe(105);
    expect(parseStrictPositiveInt(0)).toBeNull();
    expect(parseStrictPositiveInt(-3)).toBeNull();
    expect(parseStrictPositiveInt("12abc")).toBeNull();
  });

  it("uppercases newly added WORD submissions including Unicode letters", () => {
    expect(normalizeSubmissionWord("  čebelica ", "WORD")).toBe("ČEBELICA");
    expect(normalizeSubmissionWord("serendipity", "WORD")).toBe("SERENDIPITY");
    expect(normalizeSubmissionWord("Serendipity", "MEANING")).toBe(
      "Serendipity"
    );
  });

  it("returns meaningItems with IDs from findLiveDuplicateWordInDb for inline editing", async () => {
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              is: () => ({
                ilike: () => ({
                  limit: async () => ({
                    error: null,
                    data: [
                      {
                        id: 42,
                        word: "ORCHARD",
                        length: 7,
                        language_code: "en",
                        status: "approved",
                        rolling_hits_30d: 18,
                        deleted_at: null,
                        word_meanings: [
                          {
                            id: 301,
                            word_id: 42,
                            meaning: "A piece of land planted with fruit trees.",
                            status: "approved",
                            deleted_at: null,
                          },
                          {
                            id: 302,
                            word_id: 42,
                            meaning: "Pending definition",
                            status: "pending",
                            deleted_at: null,
                          },
                        ],
                      },
                    ],
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    } as unknown as Parameters<typeof findLiveDuplicateWordInDb>[0];

    const duplicate = await findLiveDuplicateWordInDb(
      fakeSupabase,
      "orchard",
      "en",
      [
        {
          id: 1,
          code: "en",
          name: "English",
          nativeName: "English",
          isActive: true,
          freqMedThreshold: 10,
          freqHighThreshold: 50,
          fuzzyThreshold: 25,
        },
      ]
    );

    expect(duplicate).toEqual({
      existingWordId: 42,
      word: "ORCHARD",
      languageCode: "en",
      frequencyTier: "med",
      meanings: ["A piece of land planted with fruit trees."],
      meaningItems: [
        { id: 301, meaning: "A piece of land planted with fruit trees." },
      ],
    });
  });

  it("validates meaning count filter bounds strictly", () => {
    expect(parseMeaningCountFilter("", "")).toEqual({
      ok: true,
      min: undefined,
      max: undefined,
    });
    expect(parseMeaningCountFilter("0", "5")).toEqual({
      ok: true,
      min: 0,
      max: 5,
    });
    expect(parseMeaningCountFilter("2", "")).toEqual({
      ok: true,
      min: 2,
      max: undefined,
    });
    expect(parseMeaningCountFilter("", "3")).toEqual({
      ok: true,
      min: undefined,
      max: 3,
    });
    expect(parseMeaningCountFilter("5", "2")).toEqual({
      ok: false,
      error: "invalid_meaning_range",
    });
    expect(parseMeaningCountFilter("-1", "3")).toEqual({
      ok: false,
      error: "invalid_meaning_range",
    });
    expect(parseMeaningCountFilter("abc", "")).toEqual({
      ok: false,
      error: "invalid_meaning_range",
    });
    expect(parseMeaningCountFilter("1001", "")).toEqual({
      ok: false,
      error: "invalid_meaning_range",
    });
  });

  it("filters live approved words by meaning count range with or without a text query", async () => {
    const sampleRows = [
      {
        id: 1,
        word: "ALPHA",
        length: 5,
        language_code: "en",
        status: "approved",
        rolling_hits_30d: 10,
        deleted_at: null,
        word_meanings: [
          {
            id: 11,
            word_id: 1,
            meaning: "First Greek letter",
            status: "approved",
            deleted_at: null,
          },
        ],
      },
      {
        id: 2,
        word: "BRIDGE",
        length: 6,
        language_code: "en",
        status: "approved",
        rolling_hits_30d: 20,
        deleted_at: null,
        word_meanings: [
          {
            id: 21,
            word_id: 2,
            meaning: "Structure spanning a river",
            status: "approved",
            deleted_at: null,
          },
          {
            id: 22,
            word_id: 2,
            meaning: "Card game",
            status: "approved",
            deleted_at: null,
          },
          {
            id: 23,
            word_id: 2,
            meaning: "Pending meaning excluded",
            status: "pending",
            deleted_at: null,
          },
        ],
      },
      {
        id: 3,
        word: "EMPTY",
        length: 5,
        language_code: "en",
        status: "approved",
        rolling_hits_30d: 5,
        deleted_at: null,
        word_meanings: [],
      },
    ];

    const makeBrowseSupabase = () => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.is = () => chain;
      chain.order = () => chain;
      chain.ilike = () => chain;
      chain.in = () => chain;
      chain.limit = () => chain;
      chain.then = (resolve: (val: unknown) => unknown) =>
        Promise.resolve({ error: null, data: sampleRows }).then(resolve);
      return {
        from: (table: string) =>
          table === "word_meanings"
            ? {
                select: () => ({
                  eq: () => ({
                    is: () => ({
                      ilike: () => ({
                        limit: async () => ({ error: null, data: [] }),
                      }),
                    }),
                  }),
                }),
              }
            : chain,
      } as unknown as Parameters<typeof searchLiveApprovedWordsInDb>[0];
    };

    const twoToThree = await searchLiveApprovedWordsInDb(
      makeBrowseSupabase(),
      "",
      "all",
      { minMeanings: 2, maxMeanings: 3 }
    );
    expect(twoToThree.map((w) => w.word)).toEqual(["BRIDGE"]);

    const zeroOnly = await searchLiveApprovedWordsInDb(
      makeBrowseSupabase(),
      "",
      "en",
      { minMeanings: 0, maxMeanings: 0 }
    );
    expect(zeroOnly.map((w) => w.word)).toEqual(["EMPTY"]);

    const queryPlusFilter = await searchLiveApprovedWordsInDb(
      makeBrowseSupabase(),
      "a",
      "en",
      { minMeanings: 1, maxMeanings: 1 }
    );
    expect(queryPlusFilter.map((w) => w.word)).toEqual(["ALPHA"]);
  });

  it("paginates fetchSubmissionsRegistryPayload past PostgREST's 1000-row limit", async () => {
    const totalRows = 1520;
    const allRows = Array.from({ length: totalRows }, (_, idx) => ({
      id: totalRows - idx,
      type: "WORD" as const,
      word: `WORD_${totalRows - idx}`,
      language_code: "en",
      meaning: `Meaning ${totalRows - idx}`,
      status: "pending" as const,
      submitted_by_id: "u1",
      existing_word_id: null,
      target_meaning_id: null,
      previous_word: null,
      previous_meaning: null,
      reviewed_by_id: null,
      reviewed_at: null,
      created_at: "2026-12-14T10:00:00.000Z",
    }));

    const rangeCalls: Array<[number, number]> = [];
    const fakeSupabase = {
      from: (table: string) => {
        if (table === "dictionary_submissions") {
          const chain: Record<string, unknown> = {};
          chain.select = () => chain;
          chain.order = () => chain;
          chain.range = async (from: number, to: number) => {
            rangeCalls.push([from, to]);
            // Simulate Supabase/PostgREST max_rows = 1000 cap per request
            const cappedEnd = Math.min(to + 1, from + 1000);
            return {
              error: null,
              count: totalRows,
              data: allRows.slice(from, cappedEnd),
            };
          };
          return chain;
        }
        return {
          select: () => ({
            in: async () => ({
              error: null,
              data: [{ id: "u1", nickname: "Sandi", deleted_at: null }],
            }),
            is: () => ({
              order: () => ({
                limit: async () => ({
                  error: null,
                  data: [{ nickname: "Sandi" }],
                }),
              }),
            }),
          }),
        };
      },
    } as unknown as Parameters<typeof fetchSubmissionsRegistryPayload>[0];

    const payload = await fetchSubmissionsRegistryPayload(
      fakeSupabase,
      {
        id: "u1",
        nickname: "Sandi",
        email: "sandi@example.com",
        defaultLanguageCode: "en",
        planTier: "paid",
        dictionaryRole: "admin",
        forumRole: "admin",
        isSuperadmin: true,
      },
      true
    );

    expect(rangeCalls).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    expect(payload.submissions).toHaveLength(totalRows);
    expect(payload.submissions[0]?.id).toBe(1520);
    expect(payload.submissions[totalRows - 1]?.id).toBe(1);
    expect(payload.monthlyUsed).toBe(totalRows);
  });

  it("deletes submissions in batches and returns policy_required when RLS blocks deletion of existing rows", async () => {
    const moderator = {
      id: "u1",
      nickname: "Sandi",
      email: "sandi@example.com",
      defaultLanguageCode: "en",
      planTier: "paid" as const,
      dictionaryRole: "admin" as const,
      forumRole: "admin" as const,
      isSuperadmin: true,
    };

    const deletedChunks: number[][] = [];
    const okSupabase = {
      from: (table: string) => {
        if (table === "dictionary_submissions") {
          return {
            delete: () => ({
              in: (_col: string, ids: number[]) => ({
                select: async () => {
                  deletedChunks.push(ids);
                  return { error: null, data: ids.map((id) => ({ id })) };
                },
              }),
            }),
          };
        }
        return {};
      },
    } as unknown as Parameters<typeof deleteSubmissionsBatch>[0];

    const ids = Array.from({ length: 120 }, (_, i) => i + 1);
    const okResult = await deleteSubmissionsBatch(
      okSupabase,
      moderator,
      true,
      ids,
      false
    );
    expect(okResult).toEqual({ ok: true, deletedCount: 120 });
    expect(deletedChunks.map((c) => c.length)).toEqual([100, 20]);

    const rlsBlockedSupabase = {
      from: () => ({
        delete: () => ({
          in: () => ({
            select: async () => ({ error: null, data: [] }),
          }),
        }),
        select: () => ({
          in: () => ({
            limit: async () => ({ error: null, data: [{ id: 1 }] }),
          }),
        }),
      }),
    } as unknown as Parameters<typeof deleteSubmissionsBatch>[0];

    const blockedResult = await deleteSubmissionsBatch(
      rlsBlockedSupabase,
      moderator,
      true,
      [1, 2],
      false
    );
    expect(blockedResult).toEqual({
      ok: false,
      error: "policy_required",
      status: 409,
    });
  });
});
