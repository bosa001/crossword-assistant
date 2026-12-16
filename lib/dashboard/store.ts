import {
  MOCK_LANGUAGES,
  MOCK_MANAGED_USERS,
  MOCK_SUBMISSIONS,
  MOCK_WORDS,
} from "@/lib/mocks/data";
import { computeFrequencyTier } from "@/lib/search/engine";
import { isSafeAvatarSource, safeJsonParse } from "@/lib/security/validation";
import type {
  DictionarySubmission,
  FrequencyTier,
  Language,
  ManagedUserRecord,
  SubmissionStatus,
  SubmissionType,
  UserProfile,
  UserSearchMetrics,
  WordEntry,
} from "@/lib/types/domain";

export const FREE_MONTHLY_SUBMISSION_LIMIT = 5;

export const SUBMISSIONS_KEY = "ca-mock-submissions-v1";
export const SUBMISSIONS_UPDATED_EVENT = "ca-submissions-updated";
const USER_DAILY_SEARCH_KEY = "ca-user-searches";
const USER_SEARCH_TOTALS_KEY = "ca-user-search-totals-v1";

export function getUserDailySearchStorageKey(userId: string): string {
  return `${USER_DAILY_SEARCH_KEY}-${userId}`;
}

export function getCurrentMonthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export function getTodayDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function isDictionaryModerator(user: UserProfile | null): boolean {
  return (
    user?.dictionaryRole === "editor" ||
    user?.dictionaryRole === "admin" ||
    Boolean(user?.isSuperadmin)
  );
}

export function isEditorialChangeType(type: SubmissionType): boolean {
  return (
    type === "EDIT_WORD" ||
    type === "DELETE_WORD" ||
    type === "EDIT_MEANING" ||
    type === "DELETE_MEANING"
  );
}

export function countMonthlySubmissions(
  submissions: DictionarySubmission[],
  userId: string,
  nickname: string,
  monthKey = getCurrentMonthKey()
): number {
  const lowerNick = nickname.trim().toLowerCase();
  return submissions.filter((item) => {
    if (isEditorialChangeType(item.type)) return false;
    const matchesAuthor =
      item.submittedById === userId ||
      item.submittedBy.trim().toLowerCase() === lowerNick;
    return matchesAuthor && item.createdAt.slice(0, 7) === monthKey;
  }).length;
}

export function canUserSubmitDictionaryEntry(
  user: UserProfile | null,
  submissions: DictionarySubmission[],
  monthKey?: string
): boolean {
  if (!user) return false;
  if (user.planTier === "paid") return true;
  const resolvedMonthKey = monthKey ?? getCurrentMonthKey();
  return (
    countMonthlySubmissions(
      submissions,
      user.id,
      user.nickname,
      resolvedMonthKey
    ) < FREE_MONTHLY_SUBMISSION_LIMIT
  );
}

export function getVisibleSubmissions(
  submissions: DictionarySubmission[],
  user: UserProfile
): DictionarySubmission[] {
  if (isDictionaryModerator(user)) {
    return submissions;
  }
  const lowerNick = user.nickname.trim().toLowerCase();
  return submissions.filter(
    (item) =>
      item.submittedById === user.id ||
      item.submittedBy.trim().toLowerCase() === lowerNick
  );
}

export function parseManualDateInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let year: number;
  let month: number;
  let day: number;

  const isoLike = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(trimmed);
  const euDotOrDash = /^(\d{1,2})[.-](\d{1,2})[.-](\d{4})$/.exec(trimmed);
  const slashDmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);

  if (isoLike) {
    year = Number(isoLike[1]);
    month = Number(isoLike[2]);
    day = Number(isoLike[3]);
  } else if (euDotOrDash) {
    day = Number(euDotOrDash[1]);
    month = Number(euDotOrDash[2]);
    year = Number(euDotOrDash[3]);
  } else if (slashDmy) {
    day = Number(slashDmy[1]);
    month = Number(slashDmy[2]);
    year = Number(slashDmy[3]);
  } else {
    return null;
  }

  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatIsoDateForDisplay(
  isoDate: string,
  locale: "en" | "sl" = "en"
): string {
  const normalized = parseManualDateInput(isoDate);
  if (!normalized) return isoDate;
  if (locale === "sl") {
    const [year, month, day] = normalized.split("-");
    return `${day}.${month}.${year}`;
  }
  return normalized;
}

export interface DictionarySubmissionFilterOptions {
  status?: "all" | SubmissionStatus;
  languageCode?: string;
  type?: "all" | SubmissionType;
  submittedByUsers?: string[];
  submittedByQuery?: string;
  dateFrom?: string;
  dateTo?: string;
}

export function filterDictionarySubmissions(
  submissions: DictionarySubmission[],
  filters: DictionarySubmissionFilterOptions = {}
): DictionarySubmission[] {
  const status = filters.status ?? "pending";
  const languageCode = filters.languageCode?.trim().toLowerCase() ?? "all";
  const type = filters.type ?? "all";
  const selectedUsers = (filters.submittedByUsers ?? [])
    .map((u) => u.trim().replace(/^@+/, "").toLowerCase())
    .filter(Boolean);
  const userNeedle =
    filters.submittedByQuery?.trim().replace(/^@+/, "").toLowerCase() ?? "";
  const fromKey = filters.dateFrom ? parseManualDateInput(filters.dateFrom) : null;
  const toKey = filters.dateTo ? parseManualDateInput(filters.dateTo) : null;

  return submissions.filter((item) => {
    if (status !== "all" && item.status !== status) return false;
    if (
      languageCode !== "all" &&
      item.languageCode.trim().toLowerCase() !== languageCode
    ) {
      return false;
    }
    if (type !== "all" && item.type !== type) return false;

    const authorLower = item.submittedBy.trim().toLowerCase();
    if (selectedUsers.length > 0) {
      if (!selectedUsers.includes(authorLower)) return false;
    } else if (userNeedle && !authorLower.includes(userNeedle)) {
      return false;
    }

    if (fromKey || toKey) {
      const parsed = new Date(item.createdAt);
      const itemDateKey = Number.isNaN(parsed.getTime())
        ? item.createdAt.slice(0, 10)
        : parsed.toISOString().slice(0, 10);
      if (fromKey && itemDateKey < fromKey) return false;
      if (toKey && itemDateKey > toKey) return false;
    }
    return true;
  });
}

export function formatSubmissionDateTooltip(
  isoTimestamp: string,
  locale: "en" | "sl" = "en"
): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return isoTimestamp;
  const formatted = new Intl.DateTimeFormat(
    locale === "sl" ? "sl-SI" : "en-US",
    {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }
  ).format(parsed);
  return `${formatted} UTC`;
}

export interface DuplicateWordMeaningItem {
  id?: number;
  meaning: string;
}

export interface DuplicateWordMatch {
  existingWordId?: number;
  word: string;
  languageCode: string;
  frequencyTier: FrequencyTier;
  meanings: string[];
  meaningItems?: DuplicateWordMeaningItem[];
}

export function getDuplicateMeaningItems(
  match: DuplicateWordMatch | null | undefined
): DuplicateWordMeaningItem[] {
  if (!match) return [];
  if (Array.isArray(match.meaningItems) && match.meaningItems.length > 0) {
    return match.meaningItems;
  }
  return match.meanings.map((meaning) => ({ meaning }));
}

export function findDuplicateWord(
  words: WordEntry[],
  submissions: DictionarySubmission[],
  languages: Language[],
  rawWord: string,
  languageCode: string
): DuplicateWordMatch | null {
  const needle = rawWord.trim().toLowerCase();
  if (!needle) return null;

  const lang = languages.find((l) => l.code === languageCode);
  const merged = buildMergedSearchWords(words, submissions);
  const match = merged.find(
    (w) =>
      w.status === "approved" &&
      w.languageCode === languageCode &&
      w.word.trim().toLowerCase() === needle
  );

  if (!match) {
    return null;
  }

  const seen = new Set<string>();
  const meaningItems: DuplicateWordMeaningItem[] = [];
  for (const m of match.meanings) {
    if (m.status !== "approved") continue;
    if (seen.has(m.meaning)) continue;
    seen.add(m.meaning);
    meaningItems.push({ id: m.id, meaning: m.meaning });
  }

  return {
    existingWordId: match.id,
    word: match.word,
    languageCode,
    frequencyTier: computeFrequencyTier(match.rollingHits30d ?? 15, lang),
    meanings: meaningItems.map((item) => item.meaning),
    meaningItems,
  };
}

function findTargetWordIndex(
  list: WordEntry[],
  sub: DictionarySubmission
): number {
  if (sub.existingWordId !== undefined) {
    const byIdIdx = list.findIndex(
      (w) => w.id === sub.existingWordId && w.languageCode === sub.languageCode
    );
    if (byIdIdx !== -1) return byIdIdx;
  }
  const needle = (sub.previousWord ?? sub.word).trim().toLowerCase();
  if (!needle) return -1;
  return list.findIndex(
    (w) =>
      w.languageCode === sub.languageCode &&
      w.word.trim().toLowerCase() === needle
  );
}

export function buildMergedSearchWords(
  baseWords: WordEntry[] = MOCK_WORDS,
  submissions: DictionarySubmission[] = []
): WordEntry[] {
  const cloned: WordEntry[] = baseWords.map((w) => ({
    ...w,
    meanings: w.meanings.map((m) => ({ ...m })),
  }));

  const approvedChronological = submissions
    .filter((s) => s.status === "approved")
    .sort((a, b) => {
      if (a.createdAt !== b.createdAt) {
        return a.createdAt.localeCompare(b.createdAt);
      }
      return a.id - b.id;
    });

  for (const sub of approvedChronological) {
    if (sub.type === "WORD" || sub.type === "MEANING") {
      const needle = sub.word.trim().toLowerCase();
      const existing = cloned.find(
        (w) =>
          w.languageCode === sub.languageCode &&
          ((sub.existingWordId !== undefined && w.id === sub.existingWordId) ||
            w.word.trim().toLowerCase() === needle)
      );
      if (existing) {
        const alreadyHasMeaning = existing.meanings.some(
          (m) => m.meaning.trim().toLowerCase() === sub.meaning.trim().toLowerCase()
        );
        if (!alreadyHasMeaning) {
          existing.meanings.push({
            id: sub.id * 100 + 1,
            wordId: existing.id,
            meaning: sub.meaning,
            status: "approved",
          });
        }
      } else {
        const cleanWord = sub.word.trim();
        cloned.push({
          id: sub.id,
          word: cleanWord,
          length: cleanWord.length,
          languageCode: sub.languageCode,
          status: "approved",
          rollingHits30d: 45,
          meanings: [
            {
              id: sub.id * 100 + 1,
              wordId: sub.id,
              meaning: sub.meaning,
              status: "approved",
            },
          ],
        });
      }
      continue;
    }

    const targetIdx = findTargetWordIndex(cloned, sub);
    if (targetIdx === -1) continue;
    const targetWord = cloned[targetIdx];

    if (sub.type === "DELETE_WORD") {
      cloned.splice(targetIdx, 1);
      continue;
    }

    if (sub.type === "EDIT_WORD") {
      const cleanNewWord = sub.word.trim();
      if (!cleanNewWord) continue;
      const collisionIdx = cloned.findIndex(
        (w, idx) =>
          idx !== targetIdx &&
          w.languageCode === sub.languageCode &&
          w.word.trim().toLowerCase() === cleanNewWord.toLowerCase()
      );
      if (collisionIdx !== -1) {
        const dest = cloned[collisionIdx];
        for (const m of targetWord.meanings) {
          const dup = dest.meanings.some(
            (existingM) =>
              existingM.meaning.trim().toLowerCase() ===
              m.meaning.trim().toLowerCase()
          );
          if (!dup) {
            dest.meanings.push({ ...m, wordId: dest.id });
          }
        }
        cloned.splice(targetIdx, 1);
      } else {
        targetWord.word = cleanNewWord;
        targetWord.length = cleanNewWord.length;
      }
      continue;
    }

    if (sub.type === "EDIT_MEANING") {
      const cleanNewMeaning = sub.meaning.trim();
      if (!cleanNewMeaning) continue;
      const prevNeedle = (sub.previousMeaning ?? "").trim().toLowerCase();
      const targetMeaning =
        (sub.targetMeaningId !== undefined
          ? targetWord.meanings.find((m) => m.id === sub.targetMeaningId)
          : undefined) ??
        (prevNeedle
          ? targetWord.meanings.find(
              (m) => m.meaning.trim().toLowerCase() === prevNeedle
            )
          : undefined);
      if (targetMeaning) {
        targetMeaning.meaning = cleanNewMeaning;
      }
      continue;
    }

    if (sub.type === "DELETE_MEANING") {
      const prevNeedle = (sub.previousMeaning ?? sub.meaning)
        .trim()
        .toLowerCase();
      targetWord.meanings = targetWord.meanings.filter((m) => {
        if (sub.targetMeaningId !== undefined && m.id === sub.targetMeaningId) {
          return false;
        }
        if (prevNeedle && m.meaning.trim().toLowerCase() === prevNeedle) {
          return false;
        }
        return true;
      });
      if (targetWord.meanings.length === 0) {
        cloned.splice(targetIdx, 1);
      }
    }
  }

  return cloned;
}

export function searchLiveApprovedWords(
  baseWords: WordEntry[],
  submissions: DictionarySubmission[],
  rawQuery: string,
  languageCode = "all"
): WordEntry[] {
  const needle = rawQuery.trim().toLowerCase();
  if (!needle) return [];

  const langFilter = languageCode.trim().toLowerCase();
  const merged = buildMergedSearchWords(baseWords, submissions).filter((w) => {
    if (w.status !== "approved") return false;
    if (langFilter !== "all" && w.languageCode.toLowerCase() !== langFilter) {
      return false;
    }
    const approvedMeanings = w.meanings.filter((m) => m.status === "approved");
    if (approvedMeanings.length === 0) return false;
    if (w.word.trim().toLowerCase().includes(needle)) return true;
    return approvedMeanings.some((m) =>
      m.meaning.trim().toLowerCase().includes(needle)
    );
  });

  const rankWord = (w: WordEntry): number => {
    const lower = w.word.trim().toLowerCase();
    if (lower === needle) return 0;
    if (lower.startsWith(needle)) return 1;
    if (lower.includes(needle)) return 2;
    return 3;
  };

  return merged
    .map((w) => ({
      ...w,
      meanings: w.meanings.filter((m) => m.status === "approved"),
    }))
    .sort((a, b) => {
      const rankDiff = rankWord(a) - rankWord(b);
      if (rankDiff !== 0) return rankDiff;
      return a.word.localeCompare(b.word);
    });
}

export function loadSubmissions(): DictionarySubmission[] {
  if (typeof window === "undefined") return MOCK_SUBMISSIONS;
  try {
    const raw = window.localStorage.getItem(SUBMISSIONS_KEY);
    if (raw) {
      const parsed = safeJsonParse<unknown>(raw, "submissions-storage");
      if (Array.isArray(parsed)) return parsed as DictionarySubmission[];
    }
  } catch {
    // ignore storage errors
  }
  return MOCK_SUBMISSIONS;
}

export function saveSubmissions(submissions: DictionarySubmission[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(submissions));
    window.dispatchEvent(new Event(SUBMISSIONS_UPDATED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function applyBulkSubmissionStatus(
  submissions: DictionarySubmission[],
  ids: Iterable<number>,
  nextStatus: SubmissionStatus
): { submissions: DictionarySubmission[]; updatedCount: number } {
  const idSet = new Set(ids);
  if (idSet.size === 0) {
    return { submissions, updatedCount: 0 };
  }

  let updatedCount = 0;
  const next = submissions.map((item) => {
    const canTransition =
      nextStatus === "approved" || nextStatus === "declined"
        ? item.status === "pending"
        : item.status !== nextStatus;
    if (idSet.has(item.id) && canTransition) {
      updatedCount += 1;
      return { ...item, status: nextStatus };
    }
    return item;
  });

  return {
    submissions: updatedCount > 0 ? next : submissions,
    updatedCount,
  };
}

export function purgeSubmissionsForLanguage(
  submissions: DictionarySubmission[],
  languageCode: string
): DictionarySubmission[] {
  const target = languageCode.trim().toLowerCase();
  return submissions.filter(
    (s) => s.languageCode.trim().toLowerCase() !== target
  );
}

export const USERS_KEY = "ca-mock-users-v1";
export const USERS_UPDATED_EVENT = "ca-users-updated";

export function getInitialManagedUsers(): ManagedUserRecord[] {
  return MOCK_MANAGED_USERS;
}

export function loadManagedUsers(): ManagedUserRecord[] {
  if (typeof window === "undefined") return MOCK_MANAGED_USERS;
  try {
    const raw = window.localStorage.getItem(USERS_KEY);
    if (raw) {
      const parsed = safeJsonParse<unknown>(raw, "managed-users-storage");
      if (Array.isArray(parsed)) {
        const list = parsed as ManagedUserRecord[];
        const defaultSandi = MOCK_MANAGED_USERS.find(
          (u) => u.nickname.toLowerCase() === "sandi.klemencic"
        );
        if (
          defaultSandi &&
          !list.some(
            (u) =>
              u.id === defaultSandi.id ||
              u.email.trim().toLowerCase() === defaultSandi.email.toLowerCase() ||
              u.nickname.trim().toLowerCase() ===
                defaultSandi.nickname.toLowerCase()
          )
        ) {
          return [...list, defaultSandi];
        }
        return list;
      }
    }
  } catch {
    // ignore storage errors
  }
  return MOCK_MANAGED_USERS;
}

export function saveManagedUsers(users: ManagedUserRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(USERS_KEY, JSON.stringify(users));
    window.dispatchEvent(new Event(USERS_UPDATED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function isManagedUserDeleted(
  user: Pick<ManagedUserRecord, "deletedAt">
): boolean {
  return Boolean(user.deletedAt);
}

export interface DeletedUserLookup {
  ids: Set<string>;
  nicknames: Set<string>;
}

export function buildDeletedUserLookup(
  users: ManagedUserRecord[]
): DeletedUserLookup {
  const ids = new Set<string>();
  const nicknames = new Set<string>();
  for (const u of users) {
    if (!u.deletedAt) continue;
    if (u.id.trim()) ids.add(u.id.trim());
    if (u.nickname.trim()) nicknames.add(u.nickname.trim().toLowerCase());
  }
  return { ids, nicknames };
}

export function isAuthorDeleted(
  lookup: DeletedUserLookup,
  userId?: string | null,
  nickname?: string | null
): boolean {
  if (userId && lookup.ids.has(userId.trim())) return true;
  if (nickname && lookup.nicknames.has(nickname.trim().toLowerCase())) {
    return true;
  }
  return false;
}

export function findDeletedAccountMatch(
  users: ManagedUserRecord[],
  identity: { id?: string; email?: string; nickname?: string }
): ManagedUserRecord | null {
  const idNeedle = identity.id?.trim();
  const emailNeedle = identity.email?.trim().toLowerCase();
  const nickNeedle = identity.nickname?.trim().toLowerCase();

  return (
    users.find((u) => {
      if (!u.deletedAt) return false;
      if (idNeedle && u.id === idNeedle) return true;
      if (emailNeedle && u.email.trim().toLowerCase() === emailNeedle) {
        return true;
      }
      if (nickNeedle && u.nickname.trim().toLowerCase() === nickNeedle) {
        return true;
      }
      return false;
    }) ?? null
  );
}

export function softDeleteUserInList(
  users: ManagedUserRecord[],
  targetUserId: string,
  actor: UserProfile,
  nowIso = new Date().toISOString()
): { users: ManagedUserRecord[]; deletedUser?: ManagedUserRecord; error?: "self_delete" | "not_found" } {
  const target = users.find((u) => u.id === targetUserId);
  if (!target) return { users, error: "not_found" };

  const isSelf =
    target.id === actor.id ||
    target.email.trim().toLowerCase() === actor.email.trim().toLowerCase();
  if (isSelf) return { users, error: "self_delete" };

  const updatedUser: ManagedUserRecord = {
    ...target,
    deletedAt: target.deletedAt ?? nowIso,
    deletedBy: target.deletedBy ?? actor.nickname,
  };

  return {
    users: users.map((u) => (u.id === targetUserId ? updatedUser : u)),
    deletedUser: updatedUser,
  };
}

export function restoreUserInList(
  users: ManagedUserRecord[],
  targetUserId: string
): { users: ManagedUserRecord[]; restoredUser?: ManagedUserRecord; error?: "not_found" } {
  const target = users.find((u) => u.id === targetUserId);
  if (!target) return { users, error: "not_found" };

  const restoredUser: ManagedUserRecord = {
    ...target,
    deletedAt: undefined,
    deletedBy: undefined,
  };

  return {
    users: users.map((u) => (u.id === targetUserId ? restoredUser : u)),
    restoredUser,
  };
}

export function ensureUserInManagedList(
  users: ManagedUserRecord[],
  activeUser: UserProfile
): ManagedUserRecord[] {
  const idx = users.findIndex(
    (u) =>
      u.id === activeUser.id ||
      u.email.toLowerCase() === activeUser.email.toLowerCase()
  );
  if (idx >= 0) {
    const existing = users[idx];
    if (
      existing.planTier === activeUser.planTier &&
      existing.dictionaryRole === activeUser.dictionaryRole &&
      existing.forumRole === activeUser.forumRole &&
      existing.isSuperadmin === activeUser.isSuperadmin &&
      existing.nickname === activeUser.nickname &&
      existing.avatarUrl === activeUser.avatarUrl
    ) {
      return users;
    }
    const updated = [...users];
    updated[idx] = {
      ...existing,
      nickname: activeUser.nickname,
      email: activeUser.email,
      avatarUrl: activeUser.avatarUrl,
      planTier: activeUser.planTier,
      dictionaryRole: activeUser.dictionaryRole,
      forumRole: activeUser.forumRole,
      isSuperadmin: activeUser.isSuperadmin,
    };
    return updated;
  }

  return [
    {
      id: activeUser.id,
      nickname: activeUser.nickname,
      email: activeUser.email,
      avatarUrl: activeUser.avatarUrl,
      planTier: activeUser.planTier,
      dictionaryRole: activeUser.dictionaryRole,
      forumRole: activeUser.forumRole,
      isSuperadmin: activeUser.isSuperadmin,
      createdAt: new Date().toISOString(),
    },
    ...users,
  ];
}

export interface UserAvatarLookup {
  byId: Map<string, string>;
  byNickname: Map<string, string>;
}

export function buildUserAvatarLookup(
  users: ManagedUserRecord[],
  currentUser?: UserProfile | null
): UserAvatarLookup {
  const byId = new Map<string, string>();
  const byNickname = new Map<string, string>();

  for (const u of users) {
    if (u.deletedAt || !u.avatarUrl || !isSafeAvatarSource(u.avatarUrl)) continue;
    if (u.id.trim()) byId.set(u.id.trim(), u.avatarUrl.trim());
    if (u.nickname.trim()) {
      byNickname.set(u.nickname.trim().toLowerCase(), u.avatarUrl.trim());
    }
  }

  if (currentUser) {
    const cleanId = currentUser.id.trim();
    const cleanNick = currentUser.nickname.trim().toLowerCase();
    if (currentUser.avatarUrl && isSafeAvatarSource(currentUser.avatarUrl)) {
      if (cleanId) byId.set(cleanId, currentUser.avatarUrl.trim());
      if (cleanNick) byNickname.set(cleanNick, currentUser.avatarUrl.trim());
    } else {
      if (cleanId) byId.delete(cleanId);
      if (cleanNick) byNickname.delete(cleanNick);
    }
  }

  return { byId, byNickname };
}

export function resolveUserAvatar(
  lookup: UserAvatarLookup,
  userId?: string | null,
  nickname?: string | null
): string | undefined {
  if (userId) {
    const byIdMatch = lookup.byId.get(userId.trim());
    if (byIdMatch) return byIdMatch;
  }
  if (nickname) {
    const byNickMatch = lookup.byNickname.get(nickname.trim().toLowerCase());
    if (byNickMatch) return byNickMatch;
  }
  return undefined;
}

export function getUserSearchMetrics(userId: string): UserSearchMetrics {
  if (typeof window === "undefined") {
    return { todayCount: 0, monthCount: 0, totalCount: 0 };
  }
  const todayKey = getTodayDateKey();
  const monthKey = getCurrentMonthKey();

  let todayCount = 0;
  try {
    const rawDaily = window.localStorage.getItem(
      getUserDailySearchStorageKey(userId)
    );
    if (rawDaily) {
      const parsed = safeJsonParse<{ date?: unknown; count?: unknown }>(
        rawDaily,
        "user-daily-search"
      );
      if (
        parsed &&
        parsed.date === todayKey &&
        typeof parsed.count === "number" &&
        Number.isFinite(parsed.count) &&
        parsed.count >= 0
      ) {
        todayCount = parsed.count;
      }
    }
  } catch {
    // ignore
  }

  let monthCount = todayCount;
  let totalCount = todayCount;
  try {
    const rawTotals = window.localStorage.getItem(USER_SEARCH_TOTALS_KEY);
    if (rawTotals) {
      const map = safeJsonParse<
        Record<
          string,
          { monthKey?: string; monthCount?: number; totalCount?: number }
        >
      >(rawTotals, "user-search-totals");
      const rec =
        map && Object.prototype.hasOwnProperty.call(map, userId)
          ? map[userId]
          : undefined;
      if (rec) {
        const safeMonth =
          typeof rec.monthCount === "number" && Number.isFinite(rec.monthCount)
            ? rec.monthCount
            : 0;
        const safeTotal =
          typeof rec.totalCount === "number" && Number.isFinite(rec.totalCount)
            ? rec.totalCount
            : 0;
        monthCount = rec.monthKey === monthKey ? safeMonth : todayCount;
        totalCount = Math.max(safeTotal, monthCount);
      }
    }
  } catch {
    // ignore
  }

  return { todayCount, monthCount, totalCount };
}

export function incrementUserSearchMetrics(userId: string): void {
  if (typeof window === "undefined") return;
  if (!userId || userId === "__proto__" || userId === "constructor" || userId === "prototype") {
    return;
  }
  const monthKey = getCurrentMonthKey();
  try {
    const rawTotals = window.localStorage.getItem(USER_SEARCH_TOTALS_KEY);
    const parsedMap = rawTotals
      ? safeJsonParse<
          Record<
            string,
            { monthKey: string; monthCount: number; totalCount: number }
          >
        >(rawTotals, "user-search-totals")
      : null;
    const map: Record<
      string,
      { monthKey: string; monthCount: number; totalCount: number }
    > = parsedMap && typeof parsedMap === "object" ? { ...parsedMap } : {};
    const prev = Object.prototype.hasOwnProperty.call(map, userId)
      ? map[userId]
      : { monthKey, monthCount: 0, totalCount: 0 };
    map[userId] = {
      monthKey,
      monthCount: (prev.monthKey === monthKey ? prev.monthCount : 0) + 1,
      totalCount: prev.totalCount + 1,
    };
    window.localStorage.setItem(USER_SEARCH_TOTALS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function getDefaultLanguages(): Language[] {
  return MOCK_LANGUAGES.filter((l) => l.isActive);
}
