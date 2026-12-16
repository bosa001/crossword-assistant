import { describe, expect, it } from "vitest";
import {
  isMissingFuzzyColumnError,
  mapPgLanguageError,
  mapSupabaseLanguageRow,
  parseRollingWindowDays,
  parseStrictPositiveInt,
  validateAndNormalizeLanguagePayload,
} from "./languages";

describe("Supabase language registry helpers", () => {
  it("maps PostgreSQL language row into domain Language shape", () => {
    expect(
      mapSupabaseLanguageRow({
        id: 3,
        code: "de",
        name: "German",
        native_name: "Deutsch",
        is_active: true,
        freq_med_threshold: 45,
        freq_high_threshold: 120,
        fuzzy_threshold: 40,
      })
    ).toEqual({
      id: 3,
      code: "de",
      name: "German",
      nativeName: "Deutsch",
      isActive: true,
      freqMedThreshold: 45,
      freqHighThreshold: 120,
      fuzzyThreshold: 40,
    });

    expect(
      mapSupabaseLanguageRow({
        id: 4,
        code: "it",
        name: "Italian",
        native_name: "Italiano",
        is_active: true,
        freq_med_threshold: 45,
        freq_high_threshold: 120,
      }).fuzzyThreshold
    ).toBe(25);
  });

  it("validates and normalizes language payloads matching DB constraints", () => {
    const valid = validateAndNormalizeLanguagePayload({
      code: "DE",
      name: "German",
      nativeName: "Deutsch",
      isActive: true,
      freqMedThreshold: 30,
      freqHighThreshold: 90,
      fuzzyThreshold: 60,
    });
    expect(valid).toEqual({
      ok: true,
      value: {
        code: "de",
        name: "German",
        nativeName: "Deutsch",
        isActive: true,
        freqMedThreshold: 30,
        freqHighThreshold: 90,
        fuzzyThreshold: 60,
      },
    });

    const zeroMed = validateAndNormalizeLanguagePayload({
      code: "de",
      name: "German",
      nativeName: "Deutsch",
      isActive: true,
      freqMedThreshold: 0,
      freqHighThreshold: 90,
    });
    expect(zeroMed).toEqual({ ok: false, error: "invalid_thresholds" });

    const badCode = validateAndNormalizeLanguagePayload({
      code: "de!",
      name: "German",
      nativeName: "Deutsch",
      isActive: true,
      freqMedThreshold: 30,
      freqHighThreshold: 90,
    });
    expect(badCode).toEqual({ ok: false, error: "invalid_code" });

    const unrecognized = validateAndNormalizeLanguagePayload({
      code: "xx",
      name: "Made Up",
      nativeName: "Made Up",
      isActive: true,
      freqMedThreshold: 30,
      freqHighThreshold: 90,
    });
    expect(unrecognized).toEqual({ ok: false, error: "unrecognized_code" });

    const nonCanonical = validateAndNormalizeLanguagePayload({
      code: "slv",
      name: "Slovenian",
      nativeName: "Slovenščina",
      isActive: true,
      freqMedThreshold: 30,
      freqHighThreshold: 90,
    });
    expect(nonCanonical).toEqual({ ok: false, error: "unrecognized_code" });

    const editBypass = validateAndNormalizeLanguagePayload(
      {
        code: "xx",
        name: "Legacy Custom",
        nativeName: "Legacy Custom",
        isActive: true,
        freqMedThreshold: 30,
        freqHighThreshold: 90,
      },
      { skipRegistryCheck: true }
    );
    expect(editBypass.ok).toBe(true);

    const badFuzzyZero = validateAndNormalizeLanguagePayload({
      code: "de",
      name: "German",
      nativeName: "Deutsch",
      isActive: true,
      freqMedThreshold: 30,
      freqHighThreshold: 90,
      fuzzyThreshold: 0,
    });
    expect(badFuzzyZero).toEqual({ ok: false, error: "invalid_fuzzy_threshold" });

    const badFuzzyOver = validateAndNormalizeLanguagePayload({
      code: "de",
      name: "German",
      nativeName: "Deutsch",
      isActive: true,
      freqMedThreshold: 30,
      freqHighThreshold: 90,
      fuzzyThreshold: 101,
    });
    expect(badFuzzyOver).toEqual({ ok: false, error: "invalid_fuzzy_threshold" });

    const unsafe = validateAndNormalizeLanguagePayload({
      code: "de",
      name: "<script>alert(1)</script>",
      nativeName: "Deutsch",
      isActive: true,
      freqMedThreshold: 30,
      freqHighThreshold: 90,
    });
    expect(unsafe).toEqual({ ok: false, error: "unsafe_input" });
  });

  it("maps PostgreSQL trigger and constraint errors cleanly", () => {
    expect(
      mapPgLanguageError({
        code: "23514",
        message: "At least one active dictionary language is required",
      })
    ).toEqual({ error: "last_active", status: 409 });

    expect(
      mapPgLanguageError({
        code: "23505",
        message: 'duplicate key value violates unique constraint "languages_code_key"',
      })
    ).toEqual({ error: "duplicate_code", status: 409 });

    expect(
      mapPgLanguageError({
        code: "23514",
        message: 'new row violates check constraint "chk_languages_thresholds"',
      })
    ).toEqual({ error: "invalid_thresholds", status: 400 });

    expect(
      mapPgLanguageError({
        code: "23514",
        message: 'new row violates check constraint "chk_languages_fuzzy_threshold"',
      })
    ).toEqual({ error: "invalid_fuzzy_threshold", status: 400 });

    expect(
      isMissingFuzzyColumnError({
        code: "42703",
        message: "column languages.fuzzy_threshold does not exist",
      })
    ).toBe(true);

    expect(
      mapPgLanguageError({
        code: "PGRST204",
        message: "Could not find the 'fuzzy_threshold' column of 'languages'",
      })
    ).toEqual({ error: "schema_mismatch", status: 500 });
  });

  it("parses strict positive integers and rolling window bounds", () => {
    expect(parseStrictPositiveInt("12")).toBe(12);
    expect(parseStrictPositiveInt(5)).toBe(5);
    expect(parseStrictPositiveInt("0")).toBeNull();
    expect(parseStrictPositiveInt("-3")).toBeNull();
    expect(parseStrictPositiveInt("12abc")).toBeNull();

    expect(parseRollingWindowDays(30)).toBe(30);
    expect(parseRollingWindowDays("365")).toBe(365);
    expect(parseRollingWindowDays(0)).toBeNull();
    expect(parseRollingWindowDays(366)).toBeNull();
  });
});
