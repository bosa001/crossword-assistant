import { describe, expect, it } from "vitest";
import { parseDictionaryCsv } from "@/lib/dictionary/csvImport";
import {
  attachFrequencyTierToWords,
  buildApprovedCsvExport,
  buildApprovedJsonExport,
  buildSubmissionsCsvExport,
  escapeCsvCell,
  filterApprovedWordsForExport,
  filterSubmissionsForExport,
  flattenApprovedWordsToRows,
  parseWordLengthRange,
} from "@/lib/dictionary/exportUtils";
import type {
  DictionarySubmission,
  Language,
  WordEntry,
} from "@/lib/types/domain";

const TEST_LANGUAGES: Language[] = [
  {
    id: 1,
    code: "en",
    name: "English",
    nativeName: "English",
    isActive: true,
    freqMedThreshold: 10,
    freqHighThreshold: 30,
    fuzzyThreshold: 25,
  },
  {
    id: 2,
    code: "sl",
    name: "Slovenian",
    nativeName: "Slovenščina",
    isActive: true,
    freqMedThreshold: 10,
    freqHighThreshold: 30,
    fuzzyThreshold: 25,
  },
];

const SAMPLE_WORDS: WordEntry[] = [
  {
    id: 1,
    word: "ORCHARD",
    length: 7,
    languageCode: "en",
    status: "approved",
    rollingHits30d: 45,
    createdBy: "Alice",
    createdAt: "2026-12-01T10:00:00.000Z",
    meanings: [
      {
        id: 11,
        wordId: 1,
        meaning: "A piece of land planted with fruit trees.",
        status: "approved",
        createdBy: "Alice",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
      {
        id: 12,
        wordId: 1,
        meaning: "A grove of cultivated fruit or nut trees.",
        status: "approved",
        createdBy: "Bob",
        createdAt: "2026-12-02T12:30:00.000Z",
      },
    ],
  },
  {
    id: 2,
    word: "OAK",
    length: 3,
    languageCode: "en",
    status: "approved",
    rollingHits30d: 2,
    createdBy: "Bob",
    createdAt: "2026-12-03T08:00:00.000Z",
    meanings: [
      {
        id: 21,
        wordId: 2,
        meaning: "A large deciduous forest tree.",
        status: "approved",
        createdBy: "Bob",
        createdAt: "2026-12-03T08:00:00.000Z",
      },
    ],
  },
  {
    id: 3,
    word: "JABLANA",
    length: 7,
    languageCode: "sl",
    status: "approved",
    rollingHits30d: 18,
    createdBy: "Maja",
    createdAt: "2026-12-05T09:15:00.000Z",
    meanings: [
      {
        id: 31,
        wordId: 3,
        meaning: "Sadno drevo, na katerem rastejo jabolka.",
        status: "approved",
        createdBy: "Maja",
        createdAt: "2026-12-05T09:15:00.000Z",
      },
    ],
  },
];

describe("dictionary export utilities", () => {
  it("escapes CSV delimiters, quotes, and spreadsheet formula prefixes safely", () => {
    expect(escapeCsvCell("plain", ";")).toBe("plain");
    expect(escapeCsvCell("one;two", ";")).toBe('"one;two"');
    expect(escapeCsvCell('say "hi"', ";")).toBe('"say ""hi"""');
    expect(escapeCsvCell("=CMD()", ";")).toBe("'=CMD()");
    expect(escapeCsvCell("+1+1", ";")).toBe("'+1+1");
  });

  it("filters approved words by language, length, meaning count, frequency, query, and user created", () => {
    const withTier = attachFrequencyTierToWords(SAMPLE_WORDS, TEST_LANGUAGES);

    const byLangAndMeanings = filterApprovedWordsForExport(withTier, {
      languageCode: "en",
      query: "",
      minMeanings: 2,
      frequency: "all",
    });
    expect(byLangAndMeanings.map((w) => w.word)).toEqual(["ORCHARD"]);

    const byLength = filterApprovedWordsForExport(withTier, {
      languageCode: "all",
      query: "",
      minLength: 2,
      maxLength: 4,
      frequency: "all",
    });
    expect(byLength.map((w) => w.word)).toEqual(["OAK"]);

    const byQueryAndFreq = filterApprovedWordsForExport(withTier, {
      languageCode: "all",
      query: "jabolka",
      frequency: "med",
    });
    expect(byQueryAndFreq.map((w) => w.word)).toEqual(["JABLANA"]);

    const byUserChips = filterApprovedWordsForExport(withTier, {
      languageCode: "all",
      query: "",
      frequency: "all",
      userCreatedUsers: ["Alice"],
    });
    expect(byUserChips).toHaveLength(1);
    expect(byUserChips[0].word).toBe("ORCHARD");
    expect(byUserChips[0].meanings).toHaveLength(1);
    expect(byUserChips[0].meanings[0].createdBy).toBe("Alice");

    const byUserQuery = filterApprovedWordsForExport(withTier, {
      languageCode: "all",
      query: "",
      frequency: "all",
      userCreatedQuery: "@bob",
    });
    expect(byUserQuery.map((w) => w.word)).toEqual(["ORCHARD", "OAK"]);
    expect(byUserQuery[0].meanings).toHaveLength(1);
    expect(byUserQuery[0].meanings[0].createdBy).toBe("Bob");
  });

  it("produces standard and extended semicolon CSV outputs that round-trip cleanly through parseDictionaryCsv", () => {
    const withTier = attachFrequencyTierToWords(SAMPLE_WORDS, TEST_LANGUAGES);
    const rows = flattenApprovedWordsToRows(withTier);

    const standardCsv = buildApprovedCsvExport(rows, {
      delimiter: ";",
      columns: "standard",
    });
    const parsedStandard = parseDictionaryCsv(standardCsv, {
      defaultLanguageCode: "en",
      validLanguageCodes: new Set(["en", "sl"]),
    });

    expect(parsedStandard.ok).toBe(true);
    expect(parsedStandard.detectedDelimiter).toBe(";");
    expect(parsedStandard.validRows).toHaveLength(4);
    expect(parsedStandard.validRows[0]).toEqual({
      rowNumber: 2,
      languageCode: "en",
      word: "ORCHARD",
      meaning: "A piece of land planted with fruit trees.",
    });

    const extendedCsv = buildApprovedCsvExport(rows, {
      delimiter: ";",
      columns: "extended",
    });
    const headerLine = extendedCsv.split("\n")[0];
    expect(headerLine).toBe("language;word;meaning;user_created;date_created");

    const parsedExtended = parseDictionaryCsv(extendedCsv, {
      defaultLanguageCode: "en",
      validLanguageCodes: new Set(["en", "sl"]),
    });
    expect(parsedExtended.ok).toBe(true);
    expect(parsedExtended.hasUserCreatedColumn).toBe(true);
    expect(parsedExtended.hasDateCreatedColumn).toBe(true);
    expect(parsedExtended.validRows[0]).toEqual({
      rowNumber: 2,
      languageCode: "en",
      word: "ORCHARD",
      meaning: "A piece of land planted with fruit trees.",
      userCreated: "Alice",
      dateCreated: "2026-12-01T10:00:00.000Z",
    });
  });

  it("builds extended JSON with user_created/date_created only and filters submissions by user created", () => {
    const withTier = attachFrequencyTierToWords(SAMPLE_WORDS, TEST_LANGUAGES);
    const jsonText = buildApprovedJsonExport([withTier[0]], "extended");
    const parsedJson = JSON.parse(jsonText) as Array<Record<string, unknown>>;
    expect(parsedJson[0]).toMatchObject({
      language: "en",
      word: "ORCHARD",
      user_created: "Alice",
      date_created: "2026-12-01T10:00:00.000Z",
    });
    expect(parsedJson[0]).not.toHaveProperty("length");
    expect(parsedJson[0]).not.toHaveProperty("frequencyTier");
    expect(parsedJson[0]).not.toHaveProperty("hits30d");

    const submissions: DictionarySubmission[] = [
      {
        id: 1,
        type: "WORD",
        word: "TESLA",
        languageCode: "en",
        meaning: "Unit of magnetic flux density.",
        status: "pending",
        submittedBy: "Editor",
        submittedById: "u1",
        createdAt: "2026-12-10T10:00:00.000Z",
      },
      {
        id: 2,
        type: "MEANING",
        word: "TESLA",
        languageCode: "sl",
        meaning: "Enota gostote magnetnega pretoka.",
        status: "approved",
        submittedBy: "Maja",
        submittedById: "u2",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
    ];

    const filtered = filterSubmissionsForExport(submissions, {
      languageCode: "all",
      query: "",
      status: "pending",
      type: "all",
      dateFrom: "2026-12-05",
      dateTo: "2026-12-15",
      userCreatedUsers: ["Editor"],
    });
    expect(filtered).toHaveLength(1);
    const subCsv = buildSubmissionsCsvExport(filtered, { delimiter: ";" });
    expect(subCsv).toContain("language;word;meaning;type;status;submitted_by;created_at");
    expect(subCsv).toContain("en;TESLA;Unit of magnetic flux density.;WORD;pending;Editor;");

    const filteredByOtherUser = filterSubmissionsForExport(submissions, {
      languageCode: "all",
      query: "",
      status: "all",
      type: "all",
      dateFrom: "",
      dateTo: "",
      userCreatedQuery: "maja",
    });
    expect(filteredByOtherUser).toHaveLength(1);
    expect(filteredByOtherUser[0].submittedBy).toBe("Maja");
  });

  it("validates word length filter bounds", () => {
    expect(parseWordLengthRange("2", "8")).toEqual({ ok: true, min: 2, max: 8 });
    expect(parseWordLengthRange("8", "2")).toEqual({
      ok: false,
      error: "invalid_length_range",
    });
    expect(parseWordLengthRange("0", "5")).toEqual({
      ok: false,
      error: "invalid_length_range",
    });
  });
});
