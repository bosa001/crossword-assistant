import type {
  FrequencyTier,
  Language,
  MatchReason,
  SearchParams,
  SearchResultItem,
  WordEntry,
} from "@/lib/types/domain";
import {
  MAX_EXCLUDE_TERMS,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_WORD_LENGTH,
  sanitizeTextInput,
} from "@/lib/security/validation";

export function hasWildcard(query: string): boolean {
  return query.includes("?") || query.includes("*");
}

/**
 * Infers exact word length when a single-word pattern uses `?` wildcards
 * without `*` (e.g. `w?rd` -> 4). Returns null otherwise.
 */
export function inferPatternLength(query: string): number | null {
  const trimmed = query.trim();
  if (!trimmed || !trimmed.includes("?") || trimmed.includes("*")) {
    return null;
  }
  if (/\s/.test(trimmed)) {
    return null;
  }
  return trimmed.length;
}

/**
 * Extracts a clean dictionary word candidate from a search query by removing
 * wildcard markers (`?` and `*`) and ensuring at least one Unicode letter.
 */
export function extractSuggestibleWord(rawQuery: string): string {
  const cleaned = sanitizeTextInput(rawQuery.replace(/[?*]+/g, ""), {
    maxLength: MAX_WORD_LENGTH,
  }).replace(/\s+/g, " ");
  if (!cleaned || !/\p{L}/u.test(cleaned)) {
    return "";
  }
  return cleaned;
}

export function wildcardToRegex(pattern: string): RegExp {
  const bounded = sanitizeTextInput(pattern, {
    maxLength: MAX_SEARCH_QUERY_LENGTH,
  });
  const escaped = bounded
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\?/g, ".")
    .replace(/\*+/g, ".*");
  return new RegExp(`^${escaped}$`, "i");
}

function normalizeForTrigrams(str: string): string {
  return `  ${str.toLowerCase().trim()}  `;
}

function getTrigrams(str: string): Set<string> {
  const norm = normalizeForTrigrams(str);
  const trigrams = new Set<string>();
  for (let i = 0; i <= norm.length - 3; i++) {
    trigrams.add(norm.slice(i, i + 3));
  }
  return trigrams;
}

export function trigramSimilarity(a: string, b: string): number {
  const tA = getTrigrams(a);
  const tB = getTrigrams(b);
  if (tA.size === 0 || tB.size === 0) return 0;
  let intersection = 0;
  for (const t of tA) {
    if (tB.has(t)) intersection++;
  }
  const union = tA.size + tB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function scaleRollingHitsForWindow(
  rollingHits30d: number,
  rollingWindowDays = 30
): number {
  const safeDays = Number.isFinite(rollingWindowDays)
    ? Math.max(1, Math.round(rollingWindowDays))
    : 30;
  if (safeDays === 30) return rollingHits30d;
  return Math.round((rollingHits30d * safeDays) / 30);
}

export function computeFrequencyTier(
  rollingHits: number,
  lang?: Language
): FrequencyTier {
  const high = lang?.freqHighThreshold ?? 120;
  const med = lang?.freqMedThreshold ?? 45;
  if (rollingHits >= high) return "high";
  if (rollingHits >= med) return "med";
  return "low";
}

export function searchMockWords(
  entries: WordEntry[],
  languages: Language[],
  params: SearchParams
): SearchResultItem[] {
  const q = sanitizeTextInput(params.query, {
    maxLength: MAX_SEARCH_QUERY_LENGTH,
  });
  if (!q) return [];

  const langMap = new Map(languages.map((l) => [l.code, l]));
  const useWildcard = hasWildcard(q);
  const patternRegex = useWildcard ? wildcardToRegex(q) : null;
  const qLower = q.toLowerCase();
  const includeFuzzy = params.includeFuzzy ?? true;
  const rollingWindowDays = params.rollingWindowDays ?? 30;
  const boundedExcludeTerms = (params.excludeTerms ?? [])
    .slice(0, MAX_EXCLUDE_TERMS)
    .map((ex) => sanitizeTextInput(ex, { maxLength: 40 }).toLowerCase())
    .filter(Boolean);

  const getHits = (entry: WordEntry) =>
    scaleRollingHitsForWindow(entry.rollingHits30d, rollingWindowDays);

  const approvedEntries = entries.filter((entry) => {
    if (entry.status !== "approved") return false;
    if (params.languageCode && entry.languageCode !== params.languageCode) {
      return false;
    }
    if (params.exactLength && params.exactLength > 0 && entry.length !== params.exactLength) {
      return false;
    }
    if (params.minLength && entry.length < params.minLength) return false;
    if (params.maxLength && entry.length > params.maxLength) return false;
    const hits = getHits(entry);
    if (params.minFreq !== undefined && hits < params.minFreq) return false;
    if (params.maxFreq !== undefined && hits > params.maxFreq) return false;
    if (boundedExcludeTerms.length > 0) {
      const wordLower = entry.word.toLowerCase();
      const meaningsJoined = entry.meanings
        .filter((m) => m.status === "approved")
        .map((m) => m.meaning.toLowerCase())
        .join(" ");
      for (const exTrim of boundedExcludeTerms) {
        if (wordLower.includes(exTrim) || meaningsJoined.includes(exTrim)) {
          return false;
        }
      }
    }
    return true;
  });

  const primary: SearchResultItem[] = [];
  const matchedIds = new Set<number>();

  for (const entry of approvedEntries) {
    const approvedMeanings = entry.meanings
      .filter((m) => m.status === "approved")
      .map((m) => m.meaning);

    let reason: MatchReason | null = null;
    let resultMeanings = approvedMeanings;

    if (useWildcard && patternRegex) {
      // Wildcard mode searches ONLY in the word column
      if (patternRegex.test(entry.word)) {
        reason = "pattern";
      }
    } else {
      // Non-wildcard mode searches BOTH word and meaning (substring, no fuzzy)
      const wordMatch = entry.word.toLowerCase().includes(qLower);
      const matchingMeanings = approvedMeanings.filter((m) =>
        m.toLowerCase().includes(qLower)
      );
      const meaningMatch = matchingMeanings.length > 0;
      if (wordMatch && meaningMatch) {
        reason = "word_and_meaning";
      } else if (wordMatch) {
        reason = "word";
      } else if (meaningMatch) {
        reason = "meaning";
        resultMeanings = matchingMeanings;
      }
    }

    if (reason) {
      const hits = getHits(entry);
      matchedIds.add(entry.id);
      primary.push({
        id: entry.id,
        word: entry.word,
        length: entry.length,
        languageCode: entry.languageCode,
        rollingHits30d: hits,
        frequencyTier: computeFrequencyTier(
          hits,
          langMap.get(entry.languageCode)
        ),
        matchReason: reason,
        meanings: resultMeanings,
      });
    }
  }

  primary.sort((a, b) => {
    if (b.rollingHits30d !== a.rollingHits30d) {
      return b.rollingHits30d - a.rollingHits30d;
    }
    return a.word.localeCompare(b.word);
  });

  const fuzzy: SearchResultItem[] = [];
  if (includeFuzzy) {
    const cleanForFuzzy = q.replace(/[?*]/g, "");
    if (cleanForFuzzy.length >= 2) {
      for (const entry of approvedEntries) {
        if (matchedIds.has(entry.id)) continue;
        const sim = trigramSimilarity(cleanForFuzzy, entry.word);
        if (sim >= 0.25) {
          const hits = getHits(entry);
          const approvedMeanings = entry.meanings
            .filter((m) => m.status === "approved")
            .map((m) => m.meaning);
          fuzzy.push({
            id: entry.id,
            word: entry.word,
            length: entry.length,
            languageCode: entry.languageCode,
            rollingHits30d: hits,
            frequencyTier: computeFrequencyTier(
              hits,
              langMap.get(entry.languageCode)
            ),
            matchReason: "fuzzy",
            similarityScore: sim,
            meanings: approvedMeanings,
          });
        }
      }
      fuzzy.sort((a, b) => (b.similarityScore ?? 0) - (a.similarityScore ?? 0));
    }
  }

  return [...primary, ...fuzzy];
}

export type WordCharMatchKind = "normal" | "matched" | "wildcard" | "fuzzy";

export interface WordHighlightSegment {
  text: string;
  kind: WordCharMatchKind;
}

function groupHighlightSegments(
  chars: string[],
  kinds: WordCharMatchKind[]
): WordHighlightSegment[] {
  if (chars.length === 0) return [];
  const segments: WordHighlightSegment[] = [];
  let currentKind = kinds[0] ?? "normal";
  let buffer = chars[0] ?? "";

  for (let i = 1; i < chars.length; i++) {
    const kind = kinds[i] ?? "normal";
    if (kind === currentKind) {
      buffer += chars[i];
    } else {
      segments.push({ text: buffer, kind: currentKind });
      currentKind = kind;
      buffer = chars[i];
    }
  }
  if (buffer) {
    segments.push({ text: buffer, kind: currentKind });
  }
  return segments;
}

function alignWildcardPattern(
  pattern: string,
  word: string
): WordHighlightSegment[] {
  const pChars = Array.from(pattern.trim());
  const wChars = Array.from(word);
  const pLen = pChars.length;
  const wLen = wChars.length;

  if (pLen === 0 || wLen === 0) {
    return wChars.length ? [{ text: word, kind: "normal" }] : [];
  }

  const dp: number[][] = Array.from({ length: pLen + 1 }, () =>
    Array<number>(wLen + 1).fill(-1)
  );
  dp[pLen][wLen] = 0;

  for (let i = pLen - 1; i >= 0; i--) {
    const pc = pChars[i];
    if (pc === "*") {
      for (let j = wLen; j >= 0; j--) {
        const s0 = dp[i + 1][j];
        const s1 = j < wLen ? dp[i][j + 1] : -1;
        dp[i][j] = s0 >= s1 ? s0 : s1;
      }
    } else {
      for (let j = wLen - 1; j >= 0; j--) {
        const next = dp[i + 1][j + 1];
        if (next < 0) continue;
        if (pc === "?") {
          dp[i][j] = next;
        } else if (pc.toLowerCase() === wChars[j].toLowerCase()) {
          dp[i][j] = next + 1;
        }
      }
    }
  }

  if (dp[0][0] < 0) {
    return [{ text: word, kind: "normal" }];
  }

  const kinds: WordCharMatchKind[] = Array<WordCharMatchKind>(wLen).fill(
    "normal"
  );
  let i = 0;
  let j = 0;
  while (i < pLen) {
    const pc = pChars[i];
    if (pc === "*") {
      const s0 = dp[i + 1][j];
      const s1 = j < wLen ? dp[i][j + 1] : -1;
      if (s0 >= s1 && s0 >= 0) {
        i++;
      } else if (j < wLen) {
        kinds[j] = "wildcard";
        j++;
      } else {
        i++;
      }
    } else if (pc === "?") {
      if (j < wLen) {
        kinds[j] = "wildcard";
        j++;
      }
      i++;
    } else {
      if (j < wLen) {
        kinds[j] = "normal";
        j++;
      }
      i++;
    }
  }

  return groupHighlightSegments(wChars, kinds);
}

function alignFuzzyWord(query: string, word: string): WordHighlightSegment[] {
  const qChars = Array.from(query.trim().replace(/\*+/g, ""));
  const wChars = Array.from(word);
  const qLen = qChars.length;
  const wLen = wChars.length;

  if (qLen === 0 || wLen === 0) {
    return wChars.length ? [{ text: word, kind: "normal" }] : [];
  }

  type Op = "match" | "wildcard" | "sub" | "ins" | "del";
  const dp: number[][] = Array.from({ length: qLen + 1 }, () =>
    Array<number>(wLen + 1).fill(Infinity)
  );
  const ops: (Op | null)[][] = Array.from({ length: qLen + 1 }, () =>
    Array<Op | null>(wLen + 1).fill(null)
  );

  dp[0][0] = 0;
  for (let i = 1; i <= qLen; i++) {
    dp[i][0] = i;
    ops[i][0] = "del";
  }
  for (let j = 1; j <= wLen; j++) {
    dp[0][j] = j;
    ops[0][j] = "ins";
  }

  for (let i = 1; i <= qLen; i++) {
    const qc = qChars[i - 1];
    for (let j = 1; j <= wLen; j++) {
      const wc = wChars[j - 1];
      let diagCost: number;
      let diagOp: Op;
      if (qc === "?") {
        diagCost = dp[i - 1][j - 1] + 0.4;
        diagOp = "wildcard";
      } else if (qc.toLowerCase() === wc.toLowerCase()) {
        diagCost = dp[i - 1][j - 1];
        diagOp = "match";
      } else {
        diagCost = dp[i - 1][j - 1] + 1;
        diagOp = "sub";
      }

      const insCost = dp[i][j - 1] + 1;
      const delCost = dp[i - 1][j] + 1;

      if (diagCost <= insCost && diagCost <= delCost) {
        dp[i][j] = diagCost;
        ops[i][j] = diagOp;
      } else if (insCost <= delCost) {
        dp[i][j] = insCost;
        ops[i][j] = "ins";
      } else {
        dp[i][j] = delCost;
        ops[i][j] = "del";
      }
    }
  }

  const kinds: WordCharMatchKind[] = Array<WordCharMatchKind>(wLen).fill(
    "normal"
  );
  let i = qLen;
  let j = wLen;
  while (i > 0 || j > 0) {
    const op = ops[i][j];
    if (op === "match") {
      kinds[j - 1] = "normal";
      i--;
      j--;
    } else if (op === "wildcard") {
      kinds[j - 1] = "wildcard";
      i--;
      j--;
    } else if (op === "sub") {
      kinds[j - 1] = "fuzzy";
      i--;
      j--;
    } else if (op === "ins") {
      kinds[j - 1] = "fuzzy";
      j--;
    } else {
      i--;
    }
  }

  return groupHighlightSegments(wChars, kinds);
}

/**
 * Splits a text string into segments highlighting exact case-insensitive
 * occurrences of `term`.
 */
export function splitTextHighlightSegments(
  text: string,
  term: string
): WordHighlightSegment[] {
  const cleanTerm = sanitizeTextInput(term, {
    maxLength: MAX_SEARCH_QUERY_LENGTH,
  }).trim();
  if (!text || !cleanTerm) {
    return text ? [{ text, kind: "normal" }] : [];
  }

  const lowerText = text.toLowerCase();
  const lowerTerm = cleanTerm.toLowerCase();
  const segments: WordHighlightSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const idx = lowerText.indexOf(lowerTerm, cursor);
    if (idx < 0) {
      segments.push({ text: text.slice(cursor), kind: "normal" });
      break;
    }
    if (idx > cursor) {
      segments.push({ text: text.slice(cursor, idx), kind: "normal" });
    }
    segments.push({
      text: text.slice(idx, idx + cleanTerm.length),
      kind: "matched",
    });
    cursor = idx + cleanTerm.length;
  }

  return segments;
}

/**
 * Computes character-level highlight segments for a search result word based on
 * the query and how the result matched (wildcard fills, fuzzy edits, or substring).
 */
export function getWordHighlightSegments(
  word: string,
  query: string,
  matchReason: MatchReason
): WordHighlightSegment[] {
  const cleanQuery = sanitizeTextInput(query, {
    maxLength: MAX_SEARCH_QUERY_LENGTH,
  }).trim();
  if (!word || !cleanQuery) {
    return word ? [{ text: word, kind: "normal" }] : [];
  }

  if (matchReason === "pattern") {
    return alignWildcardPattern(cleanQuery, word);
  }
  if (matchReason === "fuzzy") {
    return alignFuzzyWord(cleanQuery, word);
  }
  if (matchReason === "word" || matchReason === "word_and_meaning") {
    return splitTextHighlightSegments(word, cleanQuery);
  }
  return [{ text: word, kind: "normal" }];
}

