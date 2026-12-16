import { computeFrequencyTier } from "@/lib/search/engine";
import {
  detectInjectionAttempt,
  sanitizeTextInput,
} from "@/lib/security/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  type SupabaseProfileRow,
  mapSupabaseProfileToUserProfile,
} from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import type {
  DictionarySubmission,
  Language,
  SubmissionStatus,
  SubmissionType,
  UserProfile,
  WordEntry,
  WordMeaning,
} from "@/lib/types/domain";
import type { DuplicateWordMatch } from "@/lib/dashboard/store";

export const SUPABASE_WORD_MAX_LENGTH = 64;
export const SUPABASE_MEANING_MAX_LENGTH = 500;
export const MAX_MEANING_COUNT_FILTER = 1000;
const LANGUAGE_CODE_REGEX = /^[a-z0-9-]{2,8}$/;

export const VALID_SUBMISSION_TYPES: ReadonlyArray<SubmissionType> = [
  "WORD",
  "MEANING",
  "EDIT_WORD",
  "DELETE_WORD",
  "EDIT_MEANING",
  "DELETE_MEANING",
];

export const EDITORIAL_SUBMISSION_TYPES: ReadonlyArray<SubmissionType> = [
  "EDIT_WORD",
  "DELETE_WORD",
  "EDIT_MEANING",
  "DELETE_MEANING",
];

export interface SupabaseSubmissionRow {
  id: number;
  type: SubmissionType;
  word: string;
  language_code: string;
  meaning: string;
  status: SubmissionStatus;
  submitted_by_id: string;
  existing_word_id: number | null;
  target_meaning_id: number | null;
  previous_word: string | null;
  previous_meaning: string | null;
  reviewed_by_id: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface SupabaseWordMeaningRow {
  id: number;
  word_id: number;
  meaning: string;
  status: SubmissionStatus;
  deleted_at: string | null;
  created_by_id?: string | null;
  created_at?: string | null;
}

export interface SupabaseWordRow {
  id: number;
  word: string;
  length: number;
  language_code: string;
  status: SubmissionStatus;
  rolling_hits_30d: number;
  deleted_at: string | null;
  created_by_id?: string | null;
  created_at?: string | null;
  word_meanings?: SupabaseWordMeaningRow[] | null;
}

export interface SubmissionsRegistryPayload {
  submissions: DictionarySubmission[];
  monthlyUsed: number;
  deletedAuthorIds: string[];
  submitterNicknames: string[];
}

export type DictionaryApiErrorCode =
  | "unauthorized"
  | "moderator_required"
  | "forbidden_origin"
  | "supabase_not_configured"
  | "database_error"
  | "invalid_input"
  | "invalid_language"
  | "required"
  | "too_long"
  | "unsafe_input"
  | "quota_reached"
  | "permission_denied"
  | "policy_required"
  | "not_found"
  | "no_change";

type SupabaseClientInstance = Awaited<ReturnType<typeof createClient>>;

export function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function isEditorialSubmissionType(type: SubmissionType): boolean {
  return (
    type === "EDIT_WORD" ||
    type === "DELETE_WORD" ||
    type === "EDIT_MEANING" ||
    type === "DELETE_MEANING"
  );
}

export function parseStrictPositiveInt(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

export function parseMeaningCountFilter(
  rawMin: unknown,
  rawMax: unknown
):
  | { ok: true; min?: number; max?: number }
  | { ok: false; error: "invalid_meaning_range" } {
  const parseBound = (
    raw: unknown
  ): { ok: true; value?: number } | { ok: false } => {
    if (raw === null || raw === undefined) {
      return { ok: true, value: undefined };
    }
    if (typeof raw === "number") {
      if (
        Number.isSafeInteger(raw) &&
        raw >= 0 &&
        raw <= MAX_MEANING_COUNT_FILTER
      ) {
        return { ok: true, value: raw };
      }
      return { ok: false };
    }
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (!trimmed) {
        return { ok: true, value: undefined };
      }
      if (!/^\d+$/.test(trimmed)) {
        return { ok: false };
      }
      const n = Number(trimmed);
      if (
        Number.isSafeInteger(n) &&
        n >= 0 &&
        n <= MAX_MEANING_COUNT_FILTER
      ) {
        return { ok: true, value: n };
      }
      return { ok: false };
    }
    return { ok: false };
  };

  const parsedMin = parseBound(rawMin);
  const parsedMax = parseBound(rawMax);
  if (!parsedMin.ok || !parsedMax.ok) {
    return { ok: false, error: "invalid_meaning_range" };
  }

  if (
    parsedMin.value !== undefined &&
    parsedMax.value !== undefined &&
    parsedMin.value > parsedMax.value
  ) {
    return { ok: false, error: "invalid_meaning_range" };
  }

  return { ok: true, min: parsedMin.value, max: parsedMax.value };
}

export function validateSupabaseSubmissionInput(input: {
  word: unknown;
  meaning: unknown;
  languageCode: unknown;
  allowEmptyMeaning?: boolean;
}):
  | {
      ok: true;
      value: { word: string; meaning: string; languageCode: string };
    }
  | {
      ok: false;
      error: "required" | "too_long" | "unsafe_input" | "invalid_language";
    } {
  const rawWord = typeof input.word === "string" ? input.word : "";
  const rawMeaning = typeof input.meaning === "string" ? input.meaning : "";
  const rawLang =
    typeof input.languageCode === "string" ? input.languageCode : "";

  const word = sanitizeTextInput(rawWord);
  const meaning = sanitizeTextInput(rawMeaning, { multiline: true });
  const languageCode = sanitizeTextInput(rawLang).toLowerCase();

  if (!word || (!input.allowEmptyMeaning && !meaning)) {
    return { ok: false, error: "required" };
  }

  if (!LANGUAGE_CODE_REGEX.test(languageCode)) {
    return { ok: false, error: "invalid_language" };
  }

  const wordInj = detectInjectionAttempt(word);
  const meaningInj = detectInjectionAttempt(meaning);
  if (wordInj || meaningInj) {
    return { ok: false, error: "unsafe_input" };
  }

  if (
    word.length > SUPABASE_WORD_MAX_LENGTH ||
    meaning.length > SUPABASE_MEANING_MAX_LENGTH
  ) {
    return { ok: false, error: "too_long" };
  }

  return { ok: true, value: { word, meaning, languageCode } };
}

export function normalizeSubmissionWord(
  word: string,
  type: SubmissionType
): string {
  const trimmed = word.trim();
  return type === "WORD" ? trimmed.toUpperCase() : trimmed;
}

export function mapSupabaseSubmissionRow(
  row: SupabaseSubmissionRow,
  authorNicknames: ReadonlyMap<string, string>
): DictionarySubmission {
  const nickname =
    authorNicknames.get(row.submitted_by_id) ?? "Deleted user";
  return {
    id: Number(row.id),
    type: row.type,
    word: row.word,
    languageCode: row.language_code,
    meaning: row.meaning ?? "",
    status: row.status,
    submittedBy: nickname,
    submittedById: row.submitted_by_id,
    createdAt: row.created_at,
    existingWordId:
      row.existing_word_id !== null ? Number(row.existing_word_id) : undefined,
    targetMeaningId:
      row.target_meaning_id !== null
        ? Number(row.target_meaning_id)
        : undefined,
    previousWord: row.previous_word ?? undefined,
    previousMeaning: row.previous_meaning ?? undefined,
  };
}

export function mapSupabaseWordRow(
  row: SupabaseWordRow,
  authorNicknames?: ReadonlyMap<string, string>
): WordEntry {
  const resolveAuthorName = (authorId: string | null | undefined): string | undefined => {
    if (!authorId) return undefined;
    const cleanId = String(authorId);
    return authorNicknames?.get(cleanId) ?? (authorNicknames ? "Deleted user" : undefined);
  };

  const wordCreatedById = row.created_by_id ? String(row.created_by_id) : undefined;
  const wordCreatedBy = resolveAuthorName(wordCreatedById);
  const wordCreatedAt = row.created_at ? String(row.created_at) : undefined;

  const meanings: WordMeaning[] = (row.word_meanings ?? [])
    .filter((m) => m.deleted_at === null && m.status === "approved")
    .map((m) => {
      const mCreatedById = m.created_by_id
        ? String(m.created_by_id)
        : wordCreatedById;
      const mCreatedBy = m.created_by_id
        ? resolveAuthorName(m.created_by_id)
        : wordCreatedBy;
      return {
        id: Number(m.id),
        wordId: Number(m.word_id),
        meaning: m.meaning,
        status: m.status,
        createdById: mCreatedById,
        createdBy: mCreatedBy,
        createdAt: m.created_at ? String(m.created_at) : wordCreatedAt,
      };
    });

  return {
    id: Number(row.id),
    word: row.word,
    length: Number(row.length ?? row.word.length),
    languageCode: row.language_code,
    status: row.status,
    rollingHits30d: Number(row.rolling_hits_30d ?? 0),
    createdById: wordCreatedById,
    createdBy: wordCreatedBy,
    createdAt: wordCreatedAt,
    meanings,
  };
}

export async function requireActiveDictionaryUser(): Promise<
  | {
      ok: true;
      supabase: SupabaseClientInstance;
      user: UserProfile;
      isModerator: boolean;
    }
  | {
      ok: false;
      error: "supabase_not_configured" | "unauthorized";
      status: number;
    }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "supabase_not_configured", status: 500 };
  }

  const supabase = await createClient();
  const {
    data: { user: authUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !authUser) {
    return { ok: false, error: "unauthorized", status: 401 };
  }

  const { data: profileRow, error: profileError } = await supabase
    .from("profiles")
    .select(
      "id, nickname, email, avatar_url, default_language_code, plan_tier, dictionary_role, forum_role, is_superadmin, deleted_at"
    )
    .eq("id", authUser.id)
    .maybeSingle<SupabaseProfileRow>();

  if (profileError || !profileRow || profileRow.deleted_at !== null) {
    return { ok: false, error: "unauthorized", status: 401 };
  }

  const user = mapSupabaseProfileToUserProfile(profileRow);
  const isModerator =
    user.dictionaryRole === "editor" ||
    user.dictionaryRole === "admin" ||
    user.isSuperadmin;

  return { ok: true, supabase, user, isModerator };
}

const SUBMISSIONS_FETCH_BATCH_SIZE = 1000;
const SUBMISSIONS_FETCH_MAX_ROWS = 50_000;

export async function fetchSubmissionsRegistryPayload(
  supabase: SupabaseClientInstance,
  user: UserProfile,
  isModerator: boolean
): Promise<SubmissionsRegistryPayload> {
  const rows: SupabaseSubmissionRow[] = [];
  const seenRowIds = new Set<number>();
  let totalCount: number | null = null;

  for (let offset = 0; offset < SUBMISSIONS_FETCH_MAX_ROWS; ) {
    const {
      data: batchRows,
      error: subError,
      count,
    } = await supabase
      .from("dictionary_submissions")
      .select(
        "id, type, word, language_code, meaning, status, submitted_by_id, existing_word_id, target_meaning_id, previous_word, previous_meaning, reviewed_by_id, reviewed_at, created_at",
        offset === 0 ? { count: "exact" } : undefined
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + SUBMISSIONS_FETCH_BATCH_SIZE - 1);

    if (subError) {
      throw new Error(subError.message);
    }

    if (typeof count === "number") {
      totalCount = count;
    }

    const typedBatch = (batchRows ?? []) as SupabaseSubmissionRow[];
    if (typedBatch.length === 0) {
      break;
    }

    for (const row of typedBatch) {
      const numericId = Number(row.id);
      if (!seenRowIds.has(numericId)) {
        seenRowIds.add(numericId);
        rows.push(row);
      }
    }

    offset += typedBatch.length;

    if (totalCount !== null) {
      if (offset >= totalCount) {
        break;
      }
    } else if (typedBatch.length < SUBMISSIONS_FETCH_BATCH_SIZE) {
      break;
    }
  }

  const authorIds = Array.from(
    new Set(rows.map((r) => r.submitted_by_id).filter(Boolean))
  );

  const authorNicknames = new Map<string, string>();
  const deletedAuthorIdSet = new Set<string>();
  const suggestionSet = new Set<string>();

  authorNicknames.set(user.id, user.nickname);

  if (authorIds.length > 0) {
    const profileRows: Array<{
      id: unknown;
      nickname: unknown;
      deleted_at: unknown;
    }> = [];

    for (let i = 0; i < authorIds.length; i += 100) {
      const idChunk = authorIds.slice(i, i + 100);
      const { data: chunkRows, error: profError } = await supabase
        .from("profiles")
        .select("id, nickname, deleted_at")
        .in("id", idChunk);

      if (profError) {
        throw new Error(profError.message);
      }
      if (chunkRows) {
        profileRows.push(...chunkRows);
      }
    }

    const foundMap = new Map<
      string,
      { nickname: string; deletedAt: string | null }
    >();
    for (const p of profileRows ?? []) {
      foundMap.set(String(p.id), {
        nickname: String(p.nickname),
        deletedAt: p.deleted_at ? String(p.deleted_at) : null,
      });
    }

    for (const authorId of authorIds) {
      const rec = foundMap.get(authorId);
      if (!rec) {
        // Soft-deleted profiles hidden by RLS from non-superadmin moderators
        deletedAuthorIdSet.add(authorId);
      } else {
        authorNicknames.set(authorId, rec.nickname);
        if (rec.deletedAt !== null) {
          deletedAuthorIdSet.add(authorId);
        } else if (rec.nickname.trim()) {
          suggestionSet.add(rec.nickname.trim());
        }
      }
    }
  }

  if (isModerator) {
    const { data: activeProfiles } = await supabase
      .from("profiles")
      .select("nickname")
      .is("deleted_at", null)
      .order("nickname", { ascending: true })
      .limit(200);

    for (const p of activeProfiles ?? []) {
      if (p.nickname && String(p.nickname).trim()) {
        suggestionSet.add(String(p.nickname).trim());
      }
    }
  }

  const submissions = rows.map((row) =>
    mapSupabaseSubmissionRow(row, authorNicknames)
  );

  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const monthlyUsed = rows.filter((row) => {
    if (isEditorialSubmissionType(row.type)) return false;
    return (
      row.submitted_by_id === user.id &&
      row.created_at.slice(0, 7) === currentMonthKey
    );
  }).length;

  return {
    submissions,
    monthlyUsed,
    deletedAuthorIds: Array.from(deletedAuthorIdSet),
    submitterNicknames: Array.from(suggestionSet).sort((a, b) =>
      a.localeCompare(b)
    ),
  };
}

export async function findLiveDuplicateWordInDb(
  supabase: SupabaseClientInstance,
  rawWord: string,
  rawLanguageCode: string,
  languages: Language[]
): Promise<DuplicateWordMatch | null> {
  const cleanWord = sanitizeTextInput(rawWord);
  const cleanLang = sanitizeTextInput(rawLanguageCode).toLowerCase();
  if (!cleanWord || !LANGUAGE_CODE_REGEX.test(cleanLang)) {
    return null;
  }

  const escapedWord = escapeIlikePattern(cleanWord);
  const { data: wordRows, error } = await supabase
    .from("words")
    .select(
      "id, word, length, language_code, status, rolling_hits_30d, deleted_at, word_meanings(id, word_id, meaning, status, deleted_at)"
    )
    .eq("language_code", cleanLang)
    .eq("status", "approved")
    .is("deleted_at", null)
    .ilike("word", escapedWord)
    .limit(5);

  if (error) {
    throw new Error(error.message);
  }

  const needle = cleanWord.toLowerCase();
  const matchedRow = (wordRows ?? []).find(
    (w) => String(w.word).trim().toLowerCase() === needle
  ) as SupabaseWordRow | undefined;

  if (!matchedRow) return null;

  const entry = mapSupabaseWordRow(matchedRow);
  const langConfig = languages.find((l) => l.code === cleanLang);
  const seenMeanings = new Set<string>();
  const meaningItems: Array<{ id: number; meaning: string }> = [];
  for (const m of entry.meanings) {
    if (seenMeanings.has(m.meaning)) continue;
    seenMeanings.add(m.meaning);
    meaningItems.push({ id: m.id, meaning: m.meaning });
  }

  return {
    existingWordId: entry.id,
    word: entry.word,
    languageCode: entry.languageCode,
    frequencyTier: computeFrequencyTier(entry.rollingHits30d, langConfig),
    meanings: meaningItems.map((m) => m.meaning),
    meaningItems,
  };
}

export interface SearchLiveApprovedWordsOptions {
  minMeanings?: number;
  maxMeanings?: number;
}

export async function searchLiveApprovedWordsInDb(
  supabase: SupabaseClientInstance,
  rawQuery: string,
  rawLanguageCode = "all",
  options: SearchLiveApprovedWordsOptions = {}
): Promise<WordEntry[]> {
  const needle = sanitizeTextInput(rawQuery, { maxLength: 64 });
  const minMeanings = options.minMeanings;
  const maxMeanings = options.maxMeanings;
  const hasMeaningFilter =
    minMeanings !== undefined || maxMeanings !== undefined;

  if (!needle && !hasMeaningFilter) return [];
  if (
    minMeanings !== undefined &&
    maxMeanings !== undefined &&
    minMeanings > maxMeanings
  ) {
    return [];
  }

  if (needle && detectInjectionAttempt(needle)) {
    return [];
  }

  const cleanLang = sanitizeTextInput(rawLanguageCode).toLowerCase();
  const filterByLang =
    cleanLang !== "" && cleanLang !== "all" && LANGUAGE_CODE_REGEX.test(cleanLang);

  const allowsZeroMeanings =
    minMeanings === 0 || (minMeanings === undefined && maxMeanings !== undefined);

  const matchesMeaningCount = (count: number): boolean => {
    if (minMeanings !== undefined && count < minMeanings) {
      return false;
    }
    if (maxMeanings !== undefined && count > maxMeanings) {
      return false;
    }
    if (!hasMeaningFilter && count <= 0) {
      return false;
    }
    if (hasMeaningFilter && !allowsZeroMeanings && count <= 0) {
      return false;
    }
    return true;
  };

  if (!needle) {
    let browseQuery = supabase
      .from("words")
      .select(
        "id, word, length, language_code, status, rolling_hits_30d, deleted_at, word_meanings(id, word_id, meaning, status, deleted_at)"
      )
      .eq("status", "approved")
      .is("deleted_at", null);

    if (filterByLang) {
      browseQuery = browseQuery.eq("language_code", cleanLang);
    }

    const { data: browseRows, error: browseErr } = await browseQuery
      .order("word", { ascending: true })
      .limit(1000);
    if (browseErr) {
      throw new Error(browseErr.message);
    }

    const matchedEntries: WordEntry[] = [];
    for (const row of (browseRows ?? []) as SupabaseWordRow[]) {
      const mapped = mapSupabaseWordRow(row);
      if (matchesMeaningCount(mapped.meanings.length)) {
        matchedEntries.push(mapped);
      }
    }

    return matchedEntries
      .sort((a, b) => a.word.localeCompare(b.word))
      .slice(0, 50);
  }

  const pattern = `%${escapeIlikePattern(needle)}%`;
  const fetchLimit = hasMeaningFilter ? 300 : 30;
  const resultLimit = hasMeaningFilter ? 50 : 20;

  let wordMatchQuery = supabase
    .from("words")
    .select(
      "id, word, length, language_code, status, rolling_hits_30d, deleted_at, word_meanings(id, word_id, meaning, status, deleted_at)"
    )
    .eq("status", "approved")
    .is("deleted_at", null)
    .ilike("word", pattern)
    .limit(fetchLimit);

  if (filterByLang) {
    wordMatchQuery = wordMatchQuery.eq("language_code", cleanLang);
  }

  const [wordRes, meaningRes] = await Promise.all([
    wordMatchQuery,
    supabase
      .from("word_meanings")
      .select("word_id")
      .eq("status", "approved")
      .is("deleted_at", null)
      .ilike("meaning", pattern)
      .limit(fetchLimit),
  ]);

  if (wordRes.error) {
    throw new Error(wordRes.error.message);
  }
  if (meaningRes.error) {
    throw new Error(meaningRes.error.message);
  }

  const entriesMap = new Map<number, WordEntry>();
  for (const row of (wordRes.data ?? []) as SupabaseWordRow[]) {
    const mapped = mapSupabaseWordRow(row);
    if (matchesMeaningCount(mapped.meanings.length)) {
      entriesMap.set(mapped.id, mapped);
    }
  }

  const missingWordIds = Array.from(
    new Set(
      (meaningRes.data ?? [])
        .map((m) => Number(m.word_id))
        .filter((id) => Number.isSafeInteger(id) && id > 0 && !entriesMap.has(id))
    )
  );

  if (missingWordIds.length > 0) {
    let extraWordsQuery = supabase
      .from("words")
      .select(
        "id, word, length, language_code, status, rolling_hits_30d, deleted_at, word_meanings(id, word_id, meaning, status, deleted_at)"
      )
      .in("id", missingWordIds)
      .eq("status", "approved")
      .is("deleted_at", null);

    if (filterByLang) {
      extraWordsQuery = extraWordsQuery.eq("language_code", cleanLang);
    }

    const { data: extraRows, error: extraErr } = await extraWordsQuery;
    if (extraErr) {
      throw new Error(extraErr.message);
    }
    for (const row of (extraRows ?? []) as SupabaseWordRow[]) {
      const mapped = mapSupabaseWordRow(row);
      if (matchesMeaningCount(mapped.meanings.length)) {
        entriesMap.set(mapped.id, mapped);
      }
    }
  }

  const lowerNeedle = needle.toLowerCase();
  const rankWord = (entry: WordEntry): number => {
    const lowerWord = entry.word.trim().toLowerCase();
    if (lowerWord === lowerNeedle) return 0;
    if (lowerWord.startsWith(lowerNeedle)) return 1;
    if (lowerWord.includes(lowerNeedle)) return 2;
    return 3;
  };

  return Array.from(entriesMap.values())
    .sort((a, b) => {
      const rankDiff = rankWord(a) - rankWord(b);
      if (rankDiff !== 0) return rankDiff;
      return a.word.localeCompare(b.word);
    })
    .slice(0, resultLimit);
}

export function mapPgDictionaryError(
  err: { code?: string; message?: string } | null | undefined
): { error: DictionaryApiErrorCode; status: number } {
  const message = (err?.message ?? "").toLowerCase();
  if (message.includes("monthly dictionary submission limit")) {
    return { error: "quota_reached", status: 409 };
  }
  if (
    err?.code === "42501" ||
    message.includes("row-level security") ||
    message.includes("insufficient privilege") ||
    message.includes("active user profile required")
  ) {
    return { error: "permission_denied", status: 401 };
  }
  if (err?.code === "23503") {
    return { error: "invalid_language", status: 400 };
  }
  if (err?.code === "23514") {
    if (message.includes("word_len") || message.includes("meaning_len")) {
      return { error: "too_long", status: 400 };
    }
    return { error: "invalid_input", status: 400 };
  }
  return { error: "database_error", status: 500 };
}

export async function deleteSubmissionsBatch(
  supabase: SupabaseClientInstance,
  user: UserProfile,
  isModerator: boolean,
  rawIds: unknown[],
  includeRegistryPayload = true
): Promise<
  | ({
      ok: true;
      deletedCount: number;
    } & Partial<SubmissionsRegistryPayload>)
  | {
      ok: false;
      error: DictionaryApiErrorCode;
      status: number;
    }
> {
  if (!isModerator) {
    return { ok: false, error: "moderator_required", status: 401 };
  }

  if (rawIds.length === 0 || rawIds.length > 10_000) {
    return { ok: false, error: "invalid_input", status: 400 };
  }

  const parsedIdsSet = new Set<number>();
  for (const rawItemId of rawIds) {
    const parsedId = parseStrictPositiveInt(rawItemId);
    if (parsedId === null) {
      return { ok: false, error: "invalid_input", status: 400 };
    }
    parsedIdsSet.add(parsedId);
  }

  const uniqueIds = Array.from(parsedIdsSet);
  let totalDeleted = 0;

  for (let i = 0; i < uniqueIds.length; i += 100) {
    const idChunk = uniqueIds.slice(i, i + 100);
    const { data: deletedRows, error: bulkDelErr } = await supabase
      .from("dictionary_submissions")
      .delete()
      .in("id", idChunk)
      .select("id");

    if (bulkDelErr) {
      const mapped = mapPgDictionaryError(bulkDelErr);
      return { ok: false, error: mapped.error, status: mapped.status };
    }

    totalDeleted += deletedRows?.length ?? 0;
  }

  if (totalDeleted === 0) {
    const { data: stillExistingRows, error: checkErr } = await supabase
      .from("dictionary_submissions")
      .select("id")
      .in("id", uniqueIds.slice(0, 100))
      .limit(1);

    if (checkErr) {
      const mapped = mapPgDictionaryError(checkErr);
      return { ok: false, error: mapped.error, status: mapped.status };
    }

    if (stillExistingRows && stillExistingRows.length > 0) {
      return { ok: false, error: "policy_required", status: 409 };
    }
  }

  const payload = includeRegistryPayload
    ? await fetchSubmissionsRegistryPayload(supabase, user, isModerator)
    : {};

  return {
    ok: true,
    deletedCount: totalDeleted,
    ...payload,
  };
}
