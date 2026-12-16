import { describe, expect, it } from "vitest";
import { lookupInternationalLanguage } from "./languageRegistry";

describe("lookupInternationalLanguage", () => {
  it("accepts valid ISO 639-1 codes and returns international + native names", () => {
    expect(lookupInternationalLanguage("de")).toEqual({
      ok: true,
      code: "de",
      name: "German",
      nativeName: "Deutsch",
    });

    expect(lookupInternationalLanguage("SL")).toEqual({
      ok: true,
      code: "sl",
      name: "Slovenian",
      nativeName: "Slovenščina",
    });

    expect(lookupInternationalLanguage(" hr ")).toEqual({
      ok: true,
      code: "hr",
      name: "Croatian",
      nativeName: "Hrvatski",
    });

    expect(lookupInternationalLanguage("fr")).toEqual({
      ok: true,
      code: "fr",
      name: "French",
      nativeName: "Français",
    });
  });

  it("accepts valid ISO 639-3 and BCP 47 regional/script tags within 8 chars", () => {
    expect(lookupInternationalLanguage("ast")).toEqual({
      ok: true,
      code: "ast",
      name: "Asturian",
      nativeName: "Asturianu",
    });

    expect(lookupInternationalLanguage("pt-br")).toEqual({
      ok: true,
      code: "pt-br",
      name: "Brazilian Portuguese",
      nativeName: "Português (Brasil)",
    });

    expect(lookupInternationalLanguage("sr-latn")).toEqual({
      ok: true,
      code: "sr-latn",
      name: "Serbian (Latin)",
      nativeName: "Srpski (latinica)",
    });
  });

  it("declines non-existent, malformed, meta, private-use, and unknown-region codes", () => {
    for (const invalid of ["", "a", "12", "de!", "too-long-code"]) {
      expect(lookupInternationalLanguage(invalid)).toEqual({
        ok: false,
        reason: "invalid_format",
      });
    }

    for (const unknown of [
      "xx",
      "zz",
      "abc",
      "mul",
      "und",
      "zxx",
      "mis",
      "qaa",
      "en-zz",
      "en-999",
      "sr-xxxx",
    ]) {
      expect(lookupInternationalLanguage(unknown)).toEqual({
        ok: false,
        reason: "not_in_registry",
      });
    }
  });

  it("declines non-canonical aliases while suggesting the canonical ISO code", () => {
    expect(lookupInternationalLanguage("slv")).toEqual({
      ok: false,
      reason: "non_canonical",
      suggestedCode: "sl",
      suggestedName: "Slovenian",
    });

    expect(lookupInternationalLanguage("deu")).toEqual({
      ok: false,
      reason: "non_canonical",
      suggestedCode: "de",
      suggestedName: "German",
    });

    expect(lookupInternationalLanguage("iw")).toEqual({
      ok: false,
      reason: "non_canonical",
      suggestedCode: "he",
      suggestedName: "Hebrew",
    });
  });
});
