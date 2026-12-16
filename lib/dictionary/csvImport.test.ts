import { describe, expect, it } from "vitest";
import {
  CSV_IMPORT_BATCH_SIZE,
  CSV_IMPORT_MAX_ROWS,
  CSV_SAMPLE_CONTENT,
  parseCsvRecords,
  parseDictionaryCsv,
  splitCsvRowsIntoBatches,
} from "./csvImport";

describe("dictionary CSV import parser", () => {
  const validLanguageCodes = new Set(["en", "sl"]);

  it("parses RFC-4180 commas, escaped quotes, BOM, and embedded commas", () => {
    const csv = `\uFEFFword,language,meaning\r\n"ORCHARD",en,"A grove, with ""fruit"" trees."\r\nJABLANA,sl,Sadno drevo`;
    const result = parseDictionaryCsv(csv, {
      defaultLanguageCode: "en",
      validLanguageCodes,
    });

    expect(result.ok).toBe(true);
    expect(result.detectedDelimiter).toBe(",");
    expect(result.validRows).toEqual([
      {
        rowNumber: 2,
        word: "ORCHARD",
        languageCode: "en",
        meaning: 'A grove, with "fruit" trees.',
      },
      {
        rowNumber: 3,
        word: "JABLANA",
        languageCode: "sl",
        meaning: "Sadno drevo",
      },
    ]);
  });

  it("auto-detects semicolon-delimited CSVs and supports optional language fallback", () => {
    const csv = "beseda;pomen\nčebela;Medonosna žuželka\n";
    const result = parseDictionaryCsv(csv, {
      defaultLanguageCode: "sl",
      validLanguageCodes,
    });

    expect(result.ok).toBe(true);
    expect(result.detectedDelimiter).toBe(";");
    expect(result.hasLanguageColumn).toBe(false);
    expect(result.validRows).toEqual([
      {
        rowNumber: 2,
        word: "ČEBELA",
        languageCode: "sl",
        meaning: "Medonosna žuželka",
      },
    ]);
  });

  it("deduplicates identical word-language-meaning rows and flags invalid rows", () => {
    const csv = [
      "word,language,meaning",
      "Bridge,en,Structure over a river.",
      "BRIDGE,en,Structure over a river.",
      "Bridge,en,Card game.",
      ",en,Missing word",
      "EmptyMeaning,en,",
      "BadLang,xx,Unknown language",
      "UnsafeWord,en,<script>alert(1)</script>",
      `TooLong,${"en"},${"x".repeat(501)}`,
    ].join("\n");

    const result = parseDictionaryCsv(csv, {
      defaultLanguageCode: "en",
      validLanguageCodes,
    });

    expect(result.ok).toBe(true);
    expect(result.duplicateCount).toBe(1);
    expect(result.validRows).toHaveLength(2);
    expect(result.errors).toEqual([
      { rowNumber: 5, reason: "missing_word" },
      { rowNumber: 6, reason: "missing_meaning", rawWord: "EMPTYMEANING" },
      { rowNumber: 7, reason: "invalid_language", rawWord: "BADLANG" },
      { rowNumber: 8, reason: "unsafe_input", rawWord: "UNSAFEWORD" },
      { rowNumber: 9, reason: "too_long", rawWord: "TOOLONG" },
    ]);
  });

  it("rejects missing header columns and enforces row count limits", () => {
    const missingCols = parseDictionaryCsv("foo,bar\na,b", {
      defaultLanguageCode: "en",
      validLanguageCodes,
    });
    expect(missingCols.ok).toBe(false);
    expect(missingCols.headerError).toBe("missing_columns");

    const tooManyRows = [
      "word,meaning",
      ...Array.from(
        { length: CSV_IMPORT_MAX_ROWS + 1 },
        (_, i) => `WORD${i},Meaning ${i}`
      ),
    ].join("\n");
    const overLimit = parseDictionaryCsv(tooManyRows, {
      defaultLanguageCode: "en",
      validLanguageCodes,
    });
    expect(overLimit.ok).toBe(false);
    expect(overLimit.headerError).toBe("too_many_rows");
  });

  it("parses multi-batch CSV files up to 10,000 rows and splits them into 500-row batches", () => {
    expect(CSV_IMPORT_BATCH_SIZE).toBe(500);
    expect(CSV_IMPORT_MAX_ROWS).toBe(10_000);

    const multiBatchRows = [
      "word,meaning",
      ...Array.from({ length: 1205 }, (_, i) => `WORD${i},Meaning ${i}`),
    ].join("\n");
    const parsed = parseDictionaryCsv(multiBatchRows, {
      defaultLanguageCode: "en",
      validLanguageCodes,
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.validRows).toHaveLength(1205);

    const batches = splitCsvRowsIntoBatches(parsed.validRows);
    expect(batches).toHaveLength(3);
    expect(batches[0]).toHaveLength(500);
    expect(batches[1]).toHaveLength(500);
    expect(batches[2]).toHaveLength(205);
  });

  it("parses the downloadable sample CSV cleanly with semicolon and language first", () => {
    const sample = parseDictionaryCsv(CSV_SAMPLE_CONTENT, {
      defaultLanguageCode: "en",
      validLanguageCodes,
      defaultUserCreated: "LoggedUser",
    });
    expect(sample.ok).toBe(true);
    expect(sample.detectedDelimiter).toBe(";");
    expect(sample.hasUserCreatedColumn).toBe(true);
    expect(sample.hasDateCreatedColumn).toBe(true);
    expect(sample.errors).toEqual([]);
    expect(sample.validRows).toHaveLength(3);
    expect(sample.validRows[0]).toEqual({
      rowNumber: 2,
      languageCode: "en",
      word: "ORCHARD",
      meaning: "A piece of land planted with fruit trees.",
      userCreated: "VocabPro",
      dateCreated: "2026-12-10T00:00:00.000Z",
    });
    expect(sample.validRows[1].userCreated).toBe("LoggedUser");
    expect(sample.validRows[1].dateCreated).toBeUndefined();
    expect(parseCsvRecords(CSV_SAMPLE_CONTENT).records).toHaveLength(4);
  });

  it("defaults userCreated to logged-in user when column is missing and validates optional dateCreated", () => {
    const withoutOptionalCols = parseDictionaryCsv(
      "language;word;meaning\nen;ALPINE;Relating to high mountains.",
      {
        defaultLanguageCode: "en",
        validLanguageCodes,
        defaultUserCreated: "CurrentAdmin",
      }
    );
    expect(withoutOptionalCols.ok).toBe(true);
    expect(withoutOptionalCols.hasUserCreatedColumn).toBe(false);
    expect(withoutOptionalCols.hasDateCreatedColumn).toBe(false);
    expect(withoutOptionalCols.validRows[0]).toEqual({
      rowNumber: 2,
      languageCode: "en",
      word: "ALPINE",
      meaning: "Relating to high mountains.",
      userCreated: "CurrentAdmin",
    });

    const withOptionalCols = parseDictionaryCsv(
      [
        "language;word;meaning;user_created;date_created",
        "sl;GORA;Visoka vzpetina.;@Maja;14.03.2026",
        "sl;DOLINA;Nizka pokrajina.;;2026-03-15T12:30:00Z",
        "en;BADDATE;Invalid calendar date.;Alice;2026-02-30",
        `en;LONGUSER;Too long user.;${"u".repeat(65)};2026-01-01`,
      ].join("\n"),
      {
        defaultLanguageCode: "en",
        validLanguageCodes,
        defaultUserCreated: "CurrentAdmin",
      }
    );

    expect(withOptionalCols.ok).toBe(true);
    expect(withOptionalCols.validRows).toEqual([
      {
        rowNumber: 2,
        languageCode: "sl",
        word: "GORA",
        meaning: "Visoka vzpetina.",
        userCreated: "Maja",
        dateCreated: "2026-03-14T00:00:00.000Z",
      },
      {
        rowNumber: 3,
        languageCode: "sl",
        word: "DOLINA",
        meaning: "Nizka pokrajina.",
        userCreated: "CurrentAdmin",
        dateCreated: "2026-03-15T12:30:00.000Z",
      },
    ]);
    expect(withOptionalCols.errors).toEqual([
      { rowNumber: 4, reason: "invalid_date", rawWord: "BADDATE" },
      { rowNumber: 5, reason: "too_long", rawWord: "LONGUSER" },
    ]);
  });
});
