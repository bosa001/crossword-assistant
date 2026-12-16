import { computeFrequencyTier } from "@/lib/search/engine";
import {
  detectInjectionAttempt,
  sanitizeTextInput,
} from "@/lib/security/validation";
import type {
  DictionarySubmission,
  FrequencyTier,
  Language,
  SubmissionStatus,
  SubmissionType,
  WordEntry,
} from "@/lib/types/domain";

export type ExportSource = "approved" | "submissions";
export type ExportFormat = "csv_semicolon" | "csv_comma" | "json";
export type ExportColumnsMode = "standard" | "extended";
export type ExportFrequencyFilter = "all" | FrequencyTier;

export const EXPORT_MAX_WORDS = 10000;
export const EXPORT_WORD_LEN_MIN = 1;
export const EXPORT_WORD_LEN_MAX = 64;

export interface ApprovedExportWord extends WordEntry {
  frequencyTier: FrequencyTier;
}

export interface ApprovedExportRow {
  languageCode: string;
  word: string;
  meaning: string;
  userCreated: string;
  dateCreated: string;
}

export interface SubmissionExportRow {
  languageCode: string;
  word: string;
  meaning: string;
  type: SubmissionType;
  status: SubmissionStatus;
  submittedBy: string;
  createdAt: string;
}

export interface ApprovedExportFilterCriteria {
  languageCode: string;
  query: string;
  minLength?: number;
  maxLength?: number;
  minMeanings?: number;
  maxMeanings?: number;
  frequency: ExportFrequencyFilter;
  userCreatedUsers?: string[];
  userCreatedQuery?: string;
}

export interface SubmissionExportFilterCriteria {
  languageCode: string;
  query: string;
  status: "all" | SubmissionStatus;
  type: "all" | SubmissionType;
  dateFrom: string;
  dateTo: string;
  userCreatedUsers?: string[];
  userCreatedQuery?: string;
}

const FORMULA_TRIGGER_REGEX = /^[=+\-@\t\r]/;

export function escapeCsvCell(
  value: string | number | null | undefined,
  delimiter: ";" | ","
): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = FORMULA_TRIGGER_REGEX.test(raw) ? `'${raw}` : raw;
  const mustQuote =
    safe.includes(delimiter) ||
    safe.includes('"') ||
    safe.includes("\n") ||
    safe.includes("\r") ||
    safe.trim() !== safe;
  if (!mustQuote) return safe;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function attachFrequencyTierToWords(
  words: WordEntry[],
  languages: Language[]
): ApprovedExportWord[] {
  const langMap = new Map(
    languages.map((lang) => [lang.code.toLowerCase(), lang] as const)
  );
  return words.map((entry) => ({
    ...entry,
    frequencyTier: computeFrequencyTier(
      entry.rollingHits30d ?? 0,
      langMap.get(entry.languageCode.toLowerCase())
    ),
  }));
}

function normalizeExportUserFilter(
  selectedUsers?: string[],
  userQuery?: string
): { selectedLower: string[]; needle: string } {
  const selectedLower = (selectedUsers ?? [])
    .map((u) => u.trim().replace(/^@+/, "").toLowerCase())
    .filter(Boolean);
  const needle = sanitizeTextInput(userQuery ?? "", { maxLength: 100 })
    .replace(/^@+/, "")
    .trim()
    .toLowerCase();
  return { selectedLower, needle };
}

function matchesExportUserFilter(
  creatorName: string | undefined,
  filter: { selectedLower: string[]; needle: string }
): boolean {
  if (filter.selectedLower.length === 0 && !filter.needle) {
    return true;
  }
  const authorLower = (creatorName ?? "").trim().toLowerCase();
  if (!authorLower) return false;
  if (filter.selectedLower.length > 0) {
    return filter.selectedLower.includes(authorLower);
  }
  return authorLower.includes(filter.needle);
}

export function filterApprovedWordsForExport(
  words: ApprovedExportWord[],
  criteria: ApprovedExportFilterCriteria
): ApprovedExportWord[] {
  const cleanLang = criteria.languageCode.trim().toLowerCase();
  const cleanQuery = sanitizeTextInput(criteria.query, {
    maxLength: 100,
  }).toLowerCase();
  const userFilter = normalizeExportUserFilter(
    criteria.userCreatedUsers,
    criteria.userCreatedQuery
  );
  const hasUserFilter =
    userFilter.selectedLower.length > 0 || Boolean(userFilter.needle);

  const filtered: ApprovedExportWord[] = [];
  for (const entry of words) {
    if (cleanLang !== "all" && entry.languageCode.toLowerCase() !== cleanLang) {
      continue;
    }

    const wordLen = entry.length || entry.word.length;
    if (criteria.minLength !== undefined && wordLen < criteria.minLength) {
      continue;
    }
    if (criteria.maxLength !== undefined && wordLen > criteria.maxLength) {
      continue;
    }

    const meaningCount = entry.meanings.length;
    if (
      criteria.minMeanings !== undefined &&
      meaningCount < criteria.minMeanings
    ) {
      continue;
    }
    if (
      criteria.maxMeanings !== undefined &&
      meaningCount > criteria.maxMeanings
    ) {
      continue;
    }

    if (
      criteria.frequency !== "all" &&
      entry.frequencyTier !== criteria.frequency
    ) {
      continue;
    }

    if (cleanQuery) {
      const wordMatch = entry.word.toLowerCase().includes(cleanQuery);
      const meaningMatch = entry.meanings.some((m) =>
        m.meaning.toLowerCase().includes(cleanQuery)
      );
      if (!wordMatch && !meaningMatch) {
        continue;
      }
    }

    if (hasUserFilter) {
      const matchingMeanings = entry.meanings.filter((m) =>
        matchesExportUserFilter(m.createdBy ?? entry.createdBy, userFilter)
      );
      if (matchingMeanings.length === 0) {
        continue;
      }
      filtered.push({
        ...entry,
        meanings: matchingMeanings,
      });
      continue;
    }

    filtered.push(entry);
  }

  return filtered;
}

export function flattenApprovedWordsToRows(
  words: ApprovedExportWord[]
): ApprovedExportRow[] {
  const rows: ApprovedExportRow[] = [];
  for (const entry of words) {
    if (entry.meanings.length === 0) continue;
    for (const meaningObj of entry.meanings) {
      rows.push({
        languageCode: entry.languageCode.toLowerCase(),
        word: entry.word,
        meaning: meaningObj.meaning,
        userCreated: meaningObj.createdBy || entry.createdBy || "",
        dateCreated: meaningObj.createdAt || entry.createdAt || "",
      });
    }
  }
  return rows;
}

export function filterSubmissionsForExport(
  submissions: DictionarySubmission[],
  criteria: SubmissionExportFilterCriteria
): SubmissionExportRow[] {
  const cleanLang = criteria.languageCode.trim().toLowerCase();
  const cleanQuery = sanitizeTextInput(criteria.query, {
    maxLength: 100,
  }).toLowerCase();
  const userFilter = normalizeExportUserFilter(
    criteria.userCreatedUsers,
    criteria.userCreatedQuery
  );

  return submissions
    .filter((item) => {
      if (cleanLang !== "all" && item.languageCode.toLowerCase() !== cleanLang) {
        return false;
      }
      if (criteria.status !== "all" && item.status !== criteria.status) {
        return false;
      }
      if (criteria.type !== "all" && item.type !== criteria.type) {
        return false;
      }
      if (!matchesExportUserFilter(item.submittedBy, userFilter)) {
        return false;
      }
      const createdDay = item.createdAt.slice(0, 10);
      if (criteria.dateFrom && createdDay < criteria.dateFrom) {
        return false;
      }
      if (criteria.dateTo && createdDay > criteria.dateTo) {
        return false;
      }
      if (cleanQuery) {
        const matchWord = item.word.toLowerCase().includes(cleanQuery);
        const matchMeaning = item.meaning.toLowerCase().includes(cleanQuery);
        if (!matchWord && !matchMeaning) {
          return false;
        }
      }
      return true;
    })
    .map((item) => ({
      languageCode: item.languageCode.toLowerCase(),
      word: item.word,
      meaning: item.meaning,
      type: item.type,
      status: item.status,
      submittedBy: item.submittedBy,
      createdAt: item.createdAt,
    }));
}

export function buildApprovedCsvExport(
  rows: ApprovedExportRow[],
  options: { delimiter: ";" | ","; columns: ExportColumnsMode }
): string {
  const { delimiter, columns } = options;
  const header =
    columns === "extended"
      ? ["language", "word", "meaning", "user_created", "date_created"]
      : ["language", "word", "meaning"];

  const lines = [header.join(delimiter)];
  for (const row of rows) {
    const cells =
      columns === "extended"
        ? [
            escapeCsvCell(row.languageCode, delimiter),
            escapeCsvCell(row.word, delimiter),
            escapeCsvCell(row.meaning, delimiter),
            escapeCsvCell(row.userCreated, delimiter),
            escapeCsvCell(row.dateCreated, delimiter),
          ]
        : [
            escapeCsvCell(row.languageCode, delimiter),
            escapeCsvCell(row.word, delimiter),
            escapeCsvCell(row.meaning, delimiter),
          ];
    lines.push(cells.join(delimiter));
  }
  return lines.join("\n");
}

export function buildSubmissionsCsvExport(
  rows: SubmissionExportRow[],
  options: { delimiter: ";" | "," }
): string {
  const { delimiter } = options;
  const header = [
    "language",
    "word",
    "meaning",
    "type",
    "status",
    "submitted_by",
    "created_at",
  ];
  const lines = [header.join(delimiter)];
  for (const row of rows) {
    lines.push(
      [
        escapeCsvCell(row.languageCode, delimiter),
        escapeCsvCell(row.word, delimiter),
        escapeCsvCell(row.meaning, delimiter),
        escapeCsvCell(row.type, delimiter),
        escapeCsvCell(row.status, delimiter),
        escapeCsvCell(row.submittedBy, delimiter),
        escapeCsvCell(row.createdAt, delimiter),
      ].join(delimiter)
    );
  }
  return lines.join("\n");
}

export function buildApprovedJsonExport(
  words: ApprovedExportWord[],
  columns: ExportColumnsMode
): string {
  const payload = words
    .filter((entry) => entry.meanings.length > 0)
    .map((entry) =>
      columns === "extended"
        ? {
            language: entry.languageCode.toLowerCase(),
            word: entry.word,
            user_created: entry.createdBy || entry.meanings[0]?.createdBy || "",
            date_created: entry.createdAt || entry.meanings[0]?.createdAt || "",
            meanings: entry.meanings.map((m) => m.meaning),
          }
        : {
            language: entry.languageCode.toLowerCase(),
            word: entry.word,
            meanings: entry.meanings.map((m) => m.meaning),
          }
    );
  return JSON.stringify(payload, null, 2);
}

export function buildSubmissionsJsonExport(rows: SubmissionExportRow[]): string {
  return JSON.stringify(rows, null, 2);
}

export function parseWordLengthRange(
  rawMin: string | null | undefined,
  rawMax: string | null | undefined
):
  | { ok: true; min?: number; max?: number }
  | { ok: false; error: "invalid_length_range" } {
  const parseBound = (
    raw: string | null | undefined
  ): { ok: true; value?: number } | { ok: false } => {
    if (raw === null || raw === undefined) return { ok: true, value: undefined };
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: undefined };
    if (!/^\d+$/.test(trimmed)) return { ok: false };
    const n = Number(trimmed);
    if (
      Number.isSafeInteger(n) &&
      n >= EXPORT_WORD_LEN_MIN &&
      n <= EXPORT_WORD_LEN_MAX
    ) {
      return { ok: true, value: n };
    }
    return { ok: false };
  };

  const minRes = parseBound(rawMin);
  const maxRes = parseBound(rawMax);
  if (!minRes.ok || !maxRes.ok) {
    return { ok: false, error: "invalid_length_range" };
  }
  if (
    minRes.value !== undefined &&
    maxRes.value !== undefined &&
    minRes.value > maxRes.value
  ) {
    return { ok: false, error: "invalid_length_range" };
  }
  return { ok: true, min: minRes.value, max: maxRes.value };
}

export function sanitizeExportSearchQuery(rawQuery: string | null | undefined):
  | { ok: true; value: string }
  | { ok: false; error: "unsafe_input" } {
  const clean = sanitizeTextInput(rawQuery ?? "", { maxLength: 100 });
  if (clean && detectInjectionAttempt(clean)) {
    return { ok: false, error: "unsafe_input" };
  }
  return { ok: true, value: clean };
}
