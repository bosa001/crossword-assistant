import type {
  FrequencyTier,
  Language,
  MatchReason,
  SearchParams,
  SearchResultItem,
  WordEntry,
} from "@/lib/types/domain";
import {
  DEFAULT_FUZZY_THRESHOLD,
  clampFuzzyThreshold,
} from "@/lib/config/dictionaryConfig";
import {
  MAX_EXCLUDE_TERMS,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_WORD_LENGTH,
  sanitizeTextInput,
} from "@/lib/security/validation";

export function hasWildcard(query: string): boolean {
  return query.includes("?") || query.includes("*");
}

export function hasCombinedAndOperator(query: string): boolean {
  return query.includes("&");
}

export interface SearchTermClause {
  term: string;
  isWildcard: boolean;
  regex: RegExp | null;
  lower: string;
}

export interface ParsedSearchQuery {
  isCombined: boolean;
  terms: SearchTermClause[];
}

export function parseSearchQueryTerms(query: string): ParsedSearchQuery {
  const cleaned = sanitizeTextInput(query, {
    maxLength: MAX_SEARCH_QUERY_LENGTH,
  });
  if (!cleaned) {
    return { isCombined: false, terms: [] };
  }

  if (cleaned.includes("&")) {
    const rawParts = cleaned
      .split("&")
      .map((part) => part.trim())
      .filter(Boolean);
    const terms: SearchTermClause[] = rawParts.map((term) => {
      const wildcard = hasWildcard(term);
      return {
        term,
        isWildcard: wildcard,
        regex: wildcard ? wildcardToRegex(term) : null,
        lower: term.toLowerCase(),
      };
    });
    return { isCombined: true, terms };
  }

  const wildcard = hasWildcard(cleaned);
  return {
    isCombined: false,
    terms: [
      {
        term: cleaned,
        isWildcard: wildcard,
        regex: wildcard ? wildcardToRegex(cleaned) : null,
        lower: cleaned.toLowerCase(),
      },
    ],
  };
}

/**
 * Infers exact word length when a query has a single-word `?` pattern
 * without `*` (e.g. `w?rd` -> 4, or `ap?? & pisatelj` -> 4). Returns null otherwise.
 */
export function inferPatternLength(query: string): number | null {
  const trimmed = query.trim();
  if (!trimmed) return null;

  if (trimmed.includes("&")) {
    const parts = trimmed
      .split("&")
      .map((part) => part.trim())
      .filter(Boolean);
    const wildcardParts = parts.filter((part) => hasWildcard(part));
    if (wildcardParts.length !== 1) {
      return null;
    }
    const candidate = wildcardParts[0];
    if (!candidate.includes("?") || candidate.includes("*")) {
      return null;
    }
    if (/\s/.test(candidate)) {
      return null;
    }
    return candidate.length;
  }

  if (!trimmed.includes("?") || trimmed.includes("*")) {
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
 * Combined `&` searches are not treated as single-word suggestions.
 */
export function extractSuggestibleWord(rawQuery: string): string {
  if (rawQuery.includes("&")) {
    return "";
  }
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
  const boundedExcludeTerms = (params.excludeTerms ?? [])
    .slice(0, MAX_EXCLUDE_TERMS)
    .map((ex) => sanitizeTextInput(ex, { maxLength: 40 }).toLowerCase())
    .filter(Boolean);
  const hasFilters = Boolean(
    (params.exactLength && params.exactLength > 0) ||
      params.minLength ||
      params.maxLength ||
      params.minFreq !== undefined ||
      params.maxFreq !== undefined ||
      boundedExcludeTerms.length > 0
  );
  if (!q && !hasFilters) return [];

  const langMap = new Map(languages.map((l) => [l.code.toLowerCase(), l]));
  const parsedQuery = parseSearchQueryTerms(q);
  if (parsedQuery.isCombined && parsedQuery.terms.length === 0) {
    return [];
  }
  const singleClause = parsedQuery.terms[0];
  const useWildcard = Boolean(q) && !parsedQuery.isCombined && Boolean(singleClause?.isWildcard);
  const patternRegex = useWildcard ? singleClause?.regex ?? null : null;
  const qLower = q.toLowerCase();
  const includeFuzzy = parsedQuery.isCombined
    ? false
    : (params.includeFuzzy ?? true);
  const rollingWindowDays = params.rollingWindowDays ?? 30;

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

    if (!q) {
      reason = "word";
    } else if (parsedQuery.isCombined) {
      let allMatched = true;
      let anyWildcardMatched = false;
      let anyPlainWordMatched = false;
      let anyPlainMeaningMatched = false;
      const matchedMeaningIndices = new Set<number>();

      for (const clause of parsedQuery.terms) {
        if (clause.isWildcard) {
          if (clause.regex && clause.regex.test(entry.word)) {
            anyWildcardMatched = true;
          } else {
            allMatched = false;
            break;
          }
        } else {
          const wordMatches = entry.word.toLowerCase().includes(clause.lower);
          const matchingIndicesForClause: number[] = [];
          approvedMeanings.forEach((m, idx) => {
            if (m.toLowerCase().includes(clause.lower)) {
              matchingIndicesForClause.push(idx);
            }
          });
          const meaningMatches = matchingIndicesForClause.length > 0;

          if (!wordMatches && !meaningMatches) {
            allMatched = false;
            break;
          }
          if (wordMatches) {
            anyPlainWordMatched = true;
          }
          if (meaningMatches) {
            anyPlainMeaningMatched = true;
            for (const idx of matchingIndicesForClause) {
              matchedMeaningIndices.add(idx);
            }
          }
        }
      }

      if (allMatched) {
        if (anyWildcardMatched && anyPlainMeaningMatched) {
          reason = "word_and_meaning";
          resultMeanings = approvedMeanings.filter((_, idx) =>
            matchedMeaningIndices.has(idx)
          );
        } else if (anyWildcardMatched) {
          reason = "pattern";
        } else if (anyPlainWordMatched && anyPlainMeaningMatched) {
          reason = "word_and_meaning";
        } else if (anyPlainWordMatched) {
          reason = "word";
        } else {
          reason = "meaning";
          resultMeanings = approvedMeanings.filter((_, idx) =>
            matchedMeaningIndices.has(idx)
          );
        }
      }
    } else if (useWildcard && patternRegex) {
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
          langMap.get(entry.languageCode.toLowerCase())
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
      const targetLang = params.languageCode
        ? langMap.get(params.languageCode.toLowerCase())
        : undefined;
      for (const entry of approvedEntries) {
        if (matchedIds.has(entry.id)) continue;
        const entryLang =
          langMap.get(entry.languageCode.toLowerCase()) ?? targetLang;
        const fuzzyThresholdPct = clampFuzzyThreshold(
          entryLang?.fuzzyThreshold ?? DEFAULT_FUZZY_THRESHOLD
        );
        const minSimilarity = fuzzyThresholdPct / 100;
        const sim = trigramSimilarity(cleanForFuzzy, entry.word);
        if (sim >= minSimilarity) {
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
            frequencyTier: computeFrequencyTier(hits, entryLang),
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

function alignWildcardKinds(
  pattern: string,
  word: string
): WordCharMatchKind[] {
  const pChars = Array.from(pattern.trim());
  const wChars = Array.from(word);
  const pLen = pChars.length;
  const wLen = wChars.length;

  if (pLen === 0 || wLen === 0) {
    return Array<WordCharMatchKind>(wLen).fill("normal");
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

  const kinds: WordCharMatchKind[] = Array<WordCharMatchKind>(wLen).fill(
    "normal"
  );
  if (dp[0][0] < 0) {
    return kinds;
  }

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
        kinds[j] = "normal";
        j++;
      } else {
        i++;
      }
    } else if (pc === "?") {
      if (j < wLen) {
        kinds[j] = "normal";
        j++;
      }
      i++;
    } else {
      if (j < wLen) {
        kinds[j] = "matched";
        j++;
      }
      i++;
    }
  }

  return kinds;
}

function alignWildcardPattern(
  pattern: string,
  word: string
): WordHighlightSegment[] {
  const wChars = Array.from(word);
  if (wChars.length === 0) return [];
  return groupHighlightSegments(wChars, alignWildcardKinds(pattern, word));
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
 * occurrences of `term` (or all non-wildcard `&`-separated terms for combined queries).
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

  const parsed = parseSearchQueryTerms(cleanTerm);
  const needleTerms = parsed.isCombined
    ? parsed.terms.filter((t) => !t.isWildcard && t.term).map((t) => t.term)
    : [cleanTerm];

  if (needleTerms.length === 0) {
    return [{ text, kind: "normal" }];
  }

  const lowerText = text.toLowerCase();
  const lowerNeedles = Array.from(
    new Set(needleTerms.map((n) => n.toLowerCase()))
  ).sort((a, b) => b.length - a.length);

  const segments: WordHighlightSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    let bestIdx = -1;
    let bestLen = 0;

    for (const needle of lowerNeedles) {
      if (!needle) continue;
      const foundIdx = lowerText.indexOf(needle, cursor);
      if (
        foundIdx >= 0 &&
        (bestIdx < 0 ||
          foundIdx < bestIdx ||
          (foundIdx === bestIdx && needle.length > bestLen))
      ) {
        bestIdx = foundIdx;
        bestLen = needle.length;
      }
    }

    if (bestIdx < 0) {
      segments.push({ text: text.slice(cursor), kind: "normal" });
      break;
    }
    if (bestIdx > cursor) {
      segments.push({ text: text.slice(cursor, bestIdx), kind: "normal" });
    }
    segments.push({
      text: text.slice(bestIdx, bestIdx + bestLen),
      kind: "matched",
    });
    cursor = bestIdx + bestLen;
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

  const parsed = parseSearchQueryTerms(cleanQuery);
  if (parsed.isCombined) {
    const wChars = Array.from(word);
    const combinedKinds: WordCharMatchKind[] = Array<WordCharMatchKind>(
      wChars.length
    ).fill("normal");

    for (const clause of parsed.terms) {
      if (clause.isWildcard && clause.regex?.test(word)) {
        const clauseKinds = alignWildcardKinds(clause.term, word);
        for (let k = 0; k < wChars.length; k++) {
          if (clauseKinds[k] === "matched") {
            combinedKinds[k] = "matched";
          }
        }
      }
    }

    if (matchReason === "word" || matchReason === "word_and_meaning") {
      const lowerWord = word.toLowerCase();
      for (const clause of parsed.terms) {
        if (clause.isWildcard || !clause.lower) continue;
        let searchFrom = 0;
        while (searchFrom < lowerWord.length) {
          const idx = lowerWord.indexOf(clause.lower, searchFrom);
          if (idx < 0) break;
          const charStart = Array.from(word.slice(0, idx)).length;
          const charLen = Array.from(
            word.slice(idx, idx + clause.lower.length)
          ).length;
          for (let k = charStart; k < charStart + charLen; k++) {
            combinedKinds[k] = "matched";
          }
          searchFrom = idx + clause.lower.length;
        }
      }
    }

    return groupHighlightSegments(wChars, combinedKinds);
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

