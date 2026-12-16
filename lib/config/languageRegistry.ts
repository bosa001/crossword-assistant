const LANGUAGE_CODE_FORMAT_REGEX = /^[a-z]{2,3}(?:-[a-z0-9]{2,4})?$/;
const DISALLOWED_PRIMARY_CODES = new Set(["mul", "und", "mis", "zxx", "root"]);
const PRIVATE_USE_PRIMARY_REGEX = /^q[a-t][a-z]$/;

export interface InternationalLanguageValid {
  ok: true;
  code: string;
  name: string;
  nativeName: string;
}

export interface InternationalLanguageInvalid {
  ok: false;
  reason: "invalid_format" | "not_in_registry" | "non_canonical";
  suggestedCode?: string;
  suggestedName?: string;
}

export type InternationalLanguageLookupResult =
  | InternationalLanguageValid
  | InternationalLanguageInvalid;

function capitalizeFirst(text: string, localeTag: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const first = trimmed.charAt(0);
  const rest = trimmed.slice(1);
  try {
    return first.toLocaleUpperCase(localeTag) + rest;
  } catch {
    return first.toUpperCase() + rest;
  }
}

/**
 * Validates a language code against the international ISO 639 / IANA BCP 47
 * registry (via Intl.Locale and Intl.DisplayNames) and returns its canonical
 * lowercase code, international English name, and native display name.
 */
export function lookupInternationalLanguage(
  rawCode: string
): InternationalLanguageLookupResult {
  const cleaned = String(rawCode ?? "").trim().toLowerCase();
  if (
    !cleaned ||
    cleaned.length < 2 ||
    cleaned.length > 8 ||
    !LANGUAGE_CODE_FORMAT_REGEX.test(cleaned)
  ) {
    return { ok: false, reason: "invalid_format" };
  }

  try {
    const loc = new Intl.Locale(cleaned);
    const primary = (loc.language || "").toLowerCase();

    if (
      !primary ||
      DISALLOWED_PRIMARY_CODES.has(primary) ||
      PRIVATE_USE_PRIMARY_REGEX.test(primary)
    ) {
      return { ok: false, reason: "not_in_registry" };
    }

    const dnLangEn = new Intl.DisplayNames(["en"], {
      type: "language",
      fallback: "none",
    });

    if (loc.region) {
      if (loc.region === "ZZ") {
        return { ok: false, reason: "not_in_registry" };
      }
      const dnRegionEn = new Intl.DisplayNames(["en"], {
        type: "region",
        fallback: "none",
      });
      const regionName = dnRegionEn.of(loc.region);
      if (!regionName || regionName === "Unknown Region") {
        return { ok: false, reason: "not_in_registry" };
      }
    }

    if (loc.script) {
      if (loc.script === "Zzzz") {
        return { ok: false, reason: "not_in_registry" };
      }
      const dnScriptEn = new Intl.DisplayNames(["en"], {
        type: "script",
        fallback: "none",
      });
      const scriptName = dnScriptEn.of(loc.script);
      if (!scriptName || scriptName === "Unknown Script") {
        return { ok: false, reason: "not_in_registry" };
      }
    }

    const intlName = dnLangEn.of(loc.baseName);
    if (!intlName || intlName.includes("Unknown Language")) {
      return { ok: false, reason: "not_in_registry" };
    }

    const canonicalLower = loc.baseName.toLowerCase();
    if (canonicalLower !== cleaned) {
      return {
        ok: false,
        reason: "non_canonical",
        suggestedCode: canonicalLower.length <= 8 ? canonicalLower : undefined,
        suggestedName: intlName,
      };
    }

    let nativeName = intlName;
    try {
      const dnNative = new Intl.DisplayNames([loc.baseName], {
        type: "language",
        fallback: "none",
      });
      const rawNative = dnNative.of(loc.baseName);
      if (rawNative && rawNative.trim()) {
        nativeName = capitalizeFirst(rawNative, loc.baseName);
      }
    } catch {
      nativeName = intlName;
    }

    return {
      ok: true,
      code: canonicalLower,
      name: intlName,
      nativeName,
    };
  } catch {
    return { ok: false, reason: "not_in_registry" };
  }
}
