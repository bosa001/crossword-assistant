import {
  detectInjectionAttempt,
  sanitizeTextInput,
} from "@/lib/security/validation";

export const CSV_IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const CSV_IMPORT_BATCH_SIZE = 500;
export const CSV_IMPORT_MAX_ROWS = 10_000;
export const CSV_WORD_MAX_LENGTH = 64;
export const CSV_MEANING_MAX_LENGTH = 500;
const LANGUAGE_CODE_REGEX = /^[a-z0-9-]{2,8}$/;

export const CSV_USER_MAX_LENGTH = 64;

export const CSV_SAMPLE_CONTENT = [
  "language;word;meaning;user_created;date_created",
  'en;ORCHARD;"A piece of land planted with fruit trees.";VocabPro;2026-12-10',
  'en;ORCHARD;"A grove of cultivated fruit or nut trees.";;',
  'sl;JABLANA;"Sadno drevo, na katerem rastejo jabolka.";;',
].join("\n");

export interface ParsedCsvImportRow {
  rowNumber: number;
  word: string;
  languageCode: string;
  meaning: string;
  userCreated?: string;
  dateCreated?: string;
}

export type CsvImportRowErrorReason =
  | "missing_word"
  | "missing_meaning"
  | "invalid_language"
  | "invalid_date"
  | "too_long"
  | "unsafe_input"
  | "wrong_column_count";

export interface CsvImportRowError {
  rowNumber: number;
  reason: CsvImportRowErrorReason;
  rawWord?: string;
}

export interface ParsedCsvImportResult {
  ok: boolean;
  headerError?: "empty_file" | "missing_columns" | "too_many_rows";
  detectedDelimiter: "," | ";";
  hasLanguageColumn: boolean;
  hasUserCreatedColumn: boolean;
  hasDateCreatedColumn: boolean;
  validRows: ParsedCsvImportRow[];
  errors: CsvImportRowError[];
  duplicateCount: number;
  totalDataRows: number;
}

const WORD_HEADER_ALIASES = new Set(["word", "term", "beseda"]);
const MEANING_HEADER_ALIASES = new Set([
  "meaning",
  "meanings",
  "definition",
  "clue",
  "pomen",
]);
const LANGUAGE_HEADER_ALIASES = new Set([
  "language",
  "language_code",
  "lang",
  "jezik",
]);
const USER_CREATED_HEADER_ALIASES = new Set([
  "user_created",
  "user created",
  "usercreated",
  "created_by",
  "created by",
  "submitted_by",
  "submitted by",
  "user",
  "uporabnik",
  "ustvaril",
]);
const DATE_CREATED_HEADER_ALIASES = new Set([
  "date_created",
  "date created",
  "datecreated",
  "created_at",
  "created at",
  "date",
  "datum",
  "datum_vnosa",
]);

export function parseOptionalImportDate(raw: string): string | null | undefined {
  const clean = sanitizeTextInput(raw, { maxLength: 64 });
  if (!clean) return undefined;

  // YYYY-MM-DD
  const isoDayMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDayMatch) {
    const year = Number(isoDayMatch[1]);
    const month = Number(isoDayMatch[2]);
    const day = Number(isoDayMatch[3]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }
    const dt = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() !== month - 1 ||
      dt.getUTCDate() !== day
    ) {
      return null;
    }
    return dt.toISOString();
  }

  // DD.MM.YYYY (optionally DD. MM. YYYY and HH:mm[:ss])
  const euMatch = clean.match(
    /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (euMatch) {
    const day = Number(euMatch[1]);
    const month = Number(euMatch[2]);
    const year = Number(euMatch[3]);
    const hour = euMatch[4] ? Number(euMatch[4]) : 0;
    const minute = euMatch[5] ? Number(euMatch[5]) : 0;
    const second = euMatch[6] ? Number(euMatch[6]) : 0;
    if (
      year < 1900 ||
      year > 2100 ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31 ||
      hour > 23 ||
      minute > 59 ||
      second > 59
    ) {
      return null;
    }
    const dt = new Date(Date.UTC(year, month - 1, day, hour, minute, second, 0));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() !== month - 1 ||
      dt.getUTCDate() !== day
    ) {
      return null;
    }
    return dt.toISOString();
  }

  // ISO-8601 timestamp (e.g. 2026-12-15T09:43:46.123Z or 2026-12-15 09:43:46)
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(clean)) {
    const normalized = clean.includes(" ") && !clean.includes("T")
      ? `${clean.replace(" ", "T")}Z`
      : clean;
    const ms = Date.parse(normalized);
    if (Number.isNaN(ms)) return null;
    const dt = new Date(ms);
    const year = dt.getUTCFullYear();
    if (year < 1900 || year > 2100) return null;
    return dt.toISOString();
  }

  return null;
}

function detectCsvDelimiter(firstLine: string): "," | ";" {
  let inQuotes = false;
  let commaCount = 0;
  let semicolonCount = 0;
  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ",") commaCount += 1;
      if (ch === ";") semicolonCount += 1;
    }
  }
  return semicolonCount === 0 && commaCount > 0 ? "," : ";";
}

export function parseCsvRecords(
  rawText: string
): { delimiter: "," | ";"; records: string[][] } {
  const cleaned = rawText.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const firstNonEmptyLine =
    cleaned.split("\n").find((line) => line.trim().length > 0) ?? "";
  const delimiter = detectCsvDelimiter(firstNonEmptyLine);

  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === delimiter) {
      row.push(field);
      field = "";
      continue;
    }

    if (ch === "\n") {
      row.push(field);
      records.push(row);
      row = [];
      field = "";
      continue;
    }

    field += ch;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }

  return { delimiter, records };
}

export function parseDictionaryCsv(
  rawText: string,
  options: {
    defaultLanguageCode: string;
    validLanguageCodes: ReadonlySet<string>;
    defaultUserCreated?: string;
  }
): ParsedCsvImportResult {
  const { delimiter, records } = parseCsvRecords(rawText);
  const nonEmptyRecords = records
    .map((cells, idx) => ({ cells, rowNumber: idx + 1 }))
    .filter(({ cells }) => cells.some((c) => c.trim().length > 0));

  if (nonEmptyRecords.length === 0) {
    return {
      ok: false,
      headerError: "empty_file",
      detectedDelimiter: delimiter,
      hasLanguageColumn: false,
      hasUserCreatedColumn: false,
      hasDateCreatedColumn: false,
      validRows: [],
      errors: [],
      duplicateCount: 0,
      totalDataRows: 0,
    };
  }

  const headerCells = nonEmptyRecords[0].cells.map((c) =>
    sanitizeTextInput(c).toLowerCase()
  );
  const wordIdx = headerCells.findIndex((h) => WORD_HEADER_ALIASES.has(h));
  const meaningIdx = headerCells.findIndex((h) =>
    MEANING_HEADER_ALIASES.has(h)
  );
  const languageIdx = headerCells.findIndex((h) =>
    LANGUAGE_HEADER_ALIASES.has(h)
  );
  const userCreatedIdx = headerCells.findIndex((h) =>
    USER_CREATED_HEADER_ALIASES.has(h)
  );
  const dateCreatedIdx = headerCells.findIndex((h) =>
    DATE_CREATED_HEADER_ALIASES.has(h)
  );

  if (wordIdx === -1 || meaningIdx === -1) {
    return {
      ok: false,
      headerError: "missing_columns",
      detectedDelimiter: delimiter,
      hasLanguageColumn: languageIdx !== -1,
      hasUserCreatedColumn: userCreatedIdx !== -1,
      hasDateCreatedColumn: dateCreatedIdx !== -1,
      validRows: [],
      errors: [],
      duplicateCount: 0,
      totalDataRows: Math.max(0, nonEmptyRecords.length - 1),
    };
  }

  const dataRecords = nonEmptyRecords.slice(1);
  if (dataRecords.length === 0) {
    return {
      ok: false,
      headerError: "empty_file",
      detectedDelimiter: delimiter,
      hasLanguageColumn: languageIdx !== -1,
      hasUserCreatedColumn: userCreatedIdx !== -1,
      hasDateCreatedColumn: dateCreatedIdx !== -1,
      validRows: [],
      errors: [],
      duplicateCount: 0,
      totalDataRows: 0,
    };
  }

  if (dataRecords.length > CSV_IMPORT_MAX_ROWS) {
    return {
      ok: false,
      headerError: "too_many_rows",
      detectedDelimiter: delimiter,
      hasLanguageColumn: languageIdx !== -1,
      hasUserCreatedColumn: userCreatedIdx !== -1,
      hasDateCreatedColumn: dateCreatedIdx !== -1,
      validRows: [],
      errors: [],
      duplicateCount: 0,
      totalDataRows: dataRecords.length,
    };
  }

  const fallbackLang = sanitizeTextInput(
    options.defaultLanguageCode
  ).toLowerCase();
  const fallbackUser = sanitizeTextInput(
    options.defaultUserCreated ?? "",
    { maxLength: CSV_USER_MAX_LENGTH }
  );

  const validRows: ParsedCsvImportRow[] = [];
  const errors: CsvImportRowError[] = [];
  const seenKeys = new Set<string>();
  let duplicateCount = 0;

  for (const { cells, rowNumber } of dataRecords) {
    const requiredMaxIdx = Math.max(wordIdx, meaningIdx);
    if (cells.length <= requiredMaxIdx) {
      errors.push({ rowNumber, reason: "wrong_column_count" });
      continue;
    }

    const rawWord = cells[wordIdx] ?? "";
    const rawMeaning = cells[meaningIdx] ?? "";
    const rawLang =
      languageIdx !== -1 && cells[languageIdx] !== undefined
        ? cells[languageIdx]
        : "";
    const rawUserCreated =
      userCreatedIdx !== -1 && cells[userCreatedIdx] !== undefined
        ? cells[userCreatedIdx]
        : "";
    const rawDateCreated =
      dateCreatedIdx !== -1 && cells[dateCreatedIdx] !== undefined
        ? cells[dateCreatedIdx]
        : "";

    const word = sanitizeTextInput(rawWord).toUpperCase();
    const meaning = sanitizeTextInput(rawMeaning, { multiline: true });
    const langCandidate = sanitizeTextInput(rawLang).toLowerCase();
    const languageCode = langCandidate || fallbackLang;
    const userCandidate = sanitizeTextInput(rawUserCreated, {
      maxLength: CSV_USER_MAX_LENGTH + 20,
    }).replace(/^@+/, "");
    const userCreated = userCandidate || fallbackUser || undefined;
    const parsedDate = parseOptionalImportDate(rawDateCreated);

    if (!word) {
      errors.push({ rowNumber, reason: "missing_word" });
      continue;
    }

    if (!meaning) {
      errors.push({ rowNumber, reason: "missing_meaning", rawWord: word });
      continue;
    }

    if (
      !LANGUAGE_CODE_REGEX.test(languageCode) ||
      !options.validLanguageCodes.has(languageCode)
    ) {
      errors.push({ rowNumber, reason: "invalid_language", rawWord: word });
      continue;
    }

    if (
      detectInjectionAttempt(word) ||
      detectInjectionAttempt(meaning) ||
      (userCandidate && detectInjectionAttempt(userCandidate))
    ) {
      errors.push({ rowNumber, reason: "unsafe_input", rawWord: word });
      continue;
    }

    if (
      word.length > CSV_WORD_MAX_LENGTH ||
      meaning.length > CSV_MEANING_MAX_LENGTH ||
      userCandidate.length > CSV_USER_MAX_LENGTH
    ) {
      errors.push({ rowNumber, reason: "too_long", rawWord: word });
      continue;
    }

    if (parsedDate === null) {
      errors.push({ rowNumber, reason: "invalid_date", rawWord: word });
      continue;
    }

    const dedupeKey = `${languageCode}:${word.toLowerCase()}:${meaning.trim().toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) {
      duplicateCount += 1;
      continue;
    }
    seenKeys.add(dedupeKey);

    validRows.push({
      rowNumber,
      word,
      languageCode,
      meaning,
      ...(userCreated ? { userCreated } : {}),
      ...(parsedDate ? { dateCreated: parsedDate } : {}),
    });
  }

  return {
    ok: true,
    detectedDelimiter: delimiter,
    hasLanguageColumn: languageIdx !== -1,
    hasUserCreatedColumn: userCreatedIdx !== -1,
    hasDateCreatedColumn: dateCreatedIdx !== -1,
    validRows,
    errors,
    duplicateCount,
    totalDataRows: dataRecords.length,
  };
}

export function splitCsvRowsIntoBatches<T>(
  items: readonly T[],
  batchSize: number = CSV_IMPORT_BATCH_SIZE
): T[][] {
  if (items.length === 0) return [];
  const safeSize = Math.max(1, Math.floor(batchSize));
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    batches.push(items.slice(i, i + safeSize));
  }
  return batches;
}
