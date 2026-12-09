import { describe, expect, it } from "vitest";
import {
  computeFrequencyTier,
  extractSuggestibleWord,
  getWordHighlightSegments,
  inferPatternLength,
  searchMockWords,
  splitTextHighlightSegments,
  wildcardToRegex,
} from "./engine";
import { MOCK_LANGUAGES, MOCK_WORDS } from "@/lib/mocks/testFixtures";

describe("wildcardToRegex", () => {
  it("converts ? to single character and * to any sequence", () => {
    const rx = wildcardToRegex("w?rd");
    expect(rx.test("word")).toBe(true);
    expect(rx.test("ward")).toBe(true);
    expect(rx.test("weird")).toBe(false);

    const rxStar = wildcardToRegex("s*n");
    expect(rxStar.test("Siren")).toBe(true);
    expect(rxStar.test("sn")).toBe(true);
  });

  it("infers exact length only for single-token ? patterns without *", () => {
    expect(inferPatternLength("w?rd")).toBe(4);
    expect(inferPatternLength("  s????  ")).toBe(5);
    expect(inferPatternLength("w?r*")).toBeNull();
    expect(inferPatternLength("word")).toBeNull();
    expect(inferPatternLength("w?rd clue")).toBeNull();
  });
});

describe("searchMockWords", () => {
  it("searches ONLY in word column when wildcards are present", () => {
    const results = searchMockWords(MOCK_WORDS, MOCK_LANGUAGES, {
      query: "w?rd",
      languageCode: "en",
      includeFuzzy: false,
    });
    expect(results.map((r) => r.word)).toEqual(["Word", "Ward"]);
    expect(results.every((r) => r.matchReason === "pattern")).toBe(true);
  });

  it("supports advanced filters (exactLength, minFreq, maxFreq, excludeTerms)", () => {
    const results = searchMockWords(MOCK_WORDS, MOCK_LANGUAGES, {
      query: "w??d",
      languageCode: "en",
      exactLength: 4,
      minFreq: 60,
      maxFreq: 200,
      excludeTerms: ["wood", "wild"],
      includeFuzzy: false,
    });
    // "Weed" is also excluded because its meaning contains "wild"
    expect(results.map((r) => r.word)).toEqual(["Wind", "Ward", "Wand"]);
  });

  it("searches in BOTH word and meaning when no wildcards are present and shows only matching meanings for meaning-only matches", () => {
    const results = searchMockWords(MOCK_WORDS, MOCK_LANGUAGES, {
      query: "honey",
      languageCode: "en",
      includeFuzzy: false,
    });
    expect(results.length).toBe(1);
    expect(results[0].word).toBe("Mellifluous");
    expect(results[0].matchReason).toBe("meaning");
    expect(results[0].meanings).toEqual(["Flowing with honey."]);
  });

  it("shows ALL approved meanings when search result is triggered by word, pattern, or word_and_meaning", () => {
    const byWord = searchMockWords(MOCK_WORDS, MOCK_LANGUAGES, {
      query: "Mellifluous",
      languageCode: "en",
      includeFuzzy: false,
    });
    expect(byWord.length).toBe(1);
    expect(byWord[0].matchReason).toBe("word");
    expect(byWord[0].meanings).toEqual([
      "(of a voice or words) sweet or musical; pleasant to hear.",
      "Flowing with honey.",
    ]);

    const byPattern = searchMockWords(MOCK_WORDS, MOCK_LANGUAGES, {
      query: "S?r?n",
      languageCode: "en",
      includeFuzzy: false,
    });
    expect(byPattern.length).toBe(1);
    expect(byPattern[0].word).toBe("Siren");
    expect(byPattern[0].matchReason).toBe("pattern");
    expect(byPattern[0].meanings.length).toBe(2);

    const byWordAndMeaning = searchMockWords(
      [
        {
          id: 999,
          word: "Riverbank",
          length: 9,
          languageCode: "en",
          status: "approved",
          rollingHits30d: 100,
          meanings: [
            {
              id: 9991,
              wordId: 999,
              meaning: "The sloping ground along a riverbank.",
              status: "approved",
            },
            {
              id: 9992,
              wordId: 999,
              meaning: "A financial institution near water (figurative).",
              status: "approved",
            },
          ],
        },
      ],
      MOCK_LANGUAGES,
      {
        query: "riverbank",
        languageCode: "en",
        includeFuzzy: false,
      }
    );
    expect(byWordAndMeaning.length).toBe(1);
    expect(byWordAndMeaning[0].matchReason).toBe("word_and_meaning");
    expect(byWordAndMeaning[0].meanings.length).toBe(2);
  });

  it("appends fuzzy results AFTER primary results with fuzzy badge", () => {
    const results = searchMockWords(MOCK_WORDS, MOCK_LANGUAGES, {
      query: "serendpity",
      languageCode: "en",
      includeFuzzy: true,
    });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].word).toBe("Serendipity");
    expect(results[0].matchReason).toBe("fuzzy");
  });

  it("computes 30-day frequency tier dynamically", () => {
    const en = MOCK_LANGUAGES[0];
    expect(computeFrequencyTier(210, en)).toBe("high");
    expect(computeFrequencyTier(95, en)).toBe("med");
    expect(computeFrequencyTier(15, en)).toBe("low");
  });

  it("extracts suggestible word candidates and rejects wildcard-only queries", () => {
    expect(extractSuggestibleWord("  ephemeral ")).toBe("ephemeral");
    expect(extractSuggestibleWord("s?r*n")).toBe("srn");
    expect(extractSuggestibleWord("???")).toBe("");
    expect(extractSuggestibleWord(" * ? ")).toBe("");
    expect(extractSuggestibleWord("1234")).toBe("");
    expect(extractSuggestibleWord("krščen")).toBe("krščen");
  });

  it("highlights wildcard-filled letters for ? and * patterns", () => {
    expect(getWordHighlightSegments("Word", "w?rd", "pattern")).toEqual([
      { text: "W", kind: "normal" },
      { text: "o", kind: "wildcard" },
      { text: "rd", kind: "normal" },
    ]);

    expect(getWordHighlightSegments("Siren", "s*n", "pattern")).toEqual([
      { text: "S", kind: "normal" },
      { text: "ire", kind: "wildcard" },
      { text: "n", kind: "normal" },
    ]);
  });

  it("highlights fuzzy differences and mixed wildcard+fuzzy letters", () => {
    expect(getWordHighlightSegments("Serendipity", "serendpity", "fuzzy")).toEqual([
      { text: "Serend", kind: "normal" },
      { text: "i", kind: "fuzzy" },
      { text: "pity", kind: "normal" },
    ]);

    expect(getWordHighlightSegments("Word", "wird", "fuzzy")).toEqual([
      { text: "W", kind: "normal" },
      { text: "o", kind: "fuzzy" },
      { text: "rd", kind: "normal" },
    ]);

    expect(getWordHighlightSegments("Word", "w?rn", "fuzzy")).toEqual([
      { text: "W", kind: "normal" },
      { text: "o", kind: "wildcard" },
      { text: "r", kind: "normal" },
      { text: "d", kind: "fuzzy" },
    ]);
  });

  it("highlights substring matches in words and meanings", () => {
    expect(getWordHighlightSegments("Siren", "ire", "word")).toEqual([
      { text: "S", kind: "normal" },
      { text: "ire", kind: "matched" },
      { text: "n", kind: "normal" },
    ]);

    expect(splitTextHighlightSegments("Flowing with honey.", "honey")).toEqual([
      { text: "Flowing with ", kind: "normal" },
      { text: "honey", kind: "matched" },
      { text: ".", kind: "normal" },
    ]);
  });
});
