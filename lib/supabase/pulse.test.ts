import { describe, expect, it } from "vitest";
import {
  isMissingPulseFunctionError,
  mapSupabasePulseRow,
  parsePulseLanguageCode,
  validatePulseSearchInput,
} from "./pulse";

describe("supabase dictionary pulse helpers", () => {
  it("normalizes and validates pulse language query parameters", () => {
    expect(parsePulseLanguageCode(undefined)).toEqual({
      ok: true,
      languageCode: "all",
    });
    expect(parsePulseLanguageCode("")).toEqual({
      ok: true,
      languageCode: "all",
    });
    expect(parsePulseLanguageCode("ALL")).toEqual({
      ok: true,
      languageCode: "all",
    });
    expect(parsePulseLanguageCode("  SL ")).toEqual({
      ok: true,
      languageCode: "sl",
    });
    expect(parsePulseLanguageCode("en; DROP TABLE")).toEqual({
      ok: false,
      error: "invalid_language",
    });
  });

  it("validates pulse search logging payloads safely", () => {
    expect(
      validatePulseSearchInput({
        languageCode: "SL",
        queryText: "  čebel* ",
        resultCount: 4.9,
        pulseLanguageCode: "sl",
      })
    ).toEqual({
      ok: true,
      value: {
        languageCode: "sl",
        queryText: "čebel*",
        resultCount: 4,
        pulseLanguageCode: "sl",
      },
    });

    expect(
      validatePulseSearchInput({
        languageCode: "en",
        queryText: "   ",
        resultCount: 0,
      })
    ).toEqual({ ok: false, error: "invalid_input" });

    expect(
      validatePulseSearchInput({
        languageCode: "en",
        queryText: "<script>alert(1)</script>",
        resultCount: 0,
      })
    ).toEqual({ ok: false, error: "unsafe_input" });

    expect(
      validatePulseSearchInput({
        languageCode: "bad!",
        queryText: "puzzle",
        resultCount: 1,
      })
    ).toEqual({ ok: false, error: "invalid_language" });
  });

  it("maps Supabase pulse RPC rows with safe numeric conversion and fallback", () => {
    expect(
      mapSupabasePulseRow({
        language_code: "sl",
        total_words: "1420",
        words_added_nd: "28",
        searches_nd: 355,
        rolling_window_days: 14,
      })
    ).toEqual({
      languageCode: "sl",
      totalWords: 1420,
      wordsAdded30d: 28,
      searches30d: 355,
      rollingWindowDays: 14,
    });

    expect(mapSupabasePulseRow(null, "en", 30)).toEqual({
      languageCode: "en",
      totalWords: 0,
      wordsAdded30d: 0,
      searches30d: 0,
      rollingWindowDays: 30,
    });
  });

  it("detects missing migration RPC errors for graceful fallback", () => {
    expect(isMissingPulseFunctionError({ code: "PGRST202" })).toBe(true);
    expect(isMissingPulseFunctionError({ code: "42883" })).toBe(true);
    expect(
      isMissingPulseFunctionError({
        message: "Could not find the function public.get_dictionary_pulse",
      })
    ).toBe(true);
    expect(
      isMissingPulseFunctionError({
        code: "23505",
        message: "duplicate key value",
      })
    ).toBe(false);
  });
});
