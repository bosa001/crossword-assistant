import { describe, expect, it } from "vitest";
import {
  MOCK_LANGUAGES,
  MOCK_MANAGED_USERS,
  MOCK_SUBMISSIONS,
  MOCK_WORDS,
} from "@/lib/mocks/testFixtures";
import type { DictionarySubmission, UserProfile } from "@/lib/types/domain";
import {
  FREE_MONTHLY_SUBMISSION_LIMIT,
  applyBulkSubmissionStatus,
  buildDeletedUserLookup,
  buildMergedSearchWords,
  buildUserAvatarLookup,
  canUserSubmitDictionaryEntry,
  countMonthlySubmissions,
  ensureUserInManagedList,
  filterDictionarySubmissions,
  findDeletedAccountMatch,
  findDuplicateWord,
  formatSubmissionDateTooltip,
  getDuplicateMeaningItems,
  getUserDailySearchStorageKey,
  getVisibleSubmissions,
  isAuthorDeleted,
  isEditorialChangeType,
  parseManualDateInput,
  resolveUserAvatar,
  restoreUserInList,
  searchLiveApprovedWords,
  softDeleteUserInList,
} from "./store";

const standardUser: UserProfile = {
  id: "mock-user-1",
  nickname: "Sam_WordNerd",
  email: "sam@crossword-assistant.app",
  defaultLanguageCode: "en",
  planTier: "free",
  dictionaryRole: "user",
  forumRole: "user",
  isSuperadmin: false,
};

const editorUser: UserProfile = {
  ...standardUser,
  id: "user-vocab",
  nickname: "VocabPro",
  dictionaryRole: "editor",
};

const superAdminUser: UserProfile = {
  ...standardUser,
  id: "user-lexicon",
  nickname: "LexiconWizard",
  email: "lexicon.wizard@example.com",
  dictionaryRole: "admin",
  forumRole: "admin",
  isSuperadmin: true,
};

describe("dashboard store", () => {
  it("detects duplicate words case-insensitively within the same language", () => {
    const match = findDuplicateWord(
      MOCK_WORDS,
      MOCK_SUBMISSIONS,
      MOCK_LANGUAGES,
      "  serendipity ",
      "en"
    );
    expect(match).not.toBeNull();
    expect(match?.word).toBe("Serendipity");
    expect(match?.frequencyTier).toBe("high");
    expect(match?.meanings.length).toBeGreaterThanOrEqual(2);
    expect(match?.meaningItems).toEqual(
      match?.meanings.map((meaning) => ({
        id: expect.any(Number),
        meaning,
      }))
    );
    expect(getDuplicateMeaningItems(match)).toEqual(match?.meaningItems);
    expect(
      getDuplicateMeaningItems({
        existingWordId: 9,
        word: "Test",
        languageCode: "en",
        frequencyTier: "low",
        meanings: ["Legacy meaning"],
      })
    ).toEqual([{ meaning: "Legacy meaning" }]);

    const otherLang = findDuplicateWord(
      MOCK_WORDS,
      MOCK_SUBMISSIONS,
      MOCK_LANGUAGES,
      "serendipity",
      "sl"
    );
    expect(otherLang).toBeNull();
  });

  it("counts monthly submissions per user and month key", () => {
    const count = countMonthlySubmissions(
      MOCK_SUBMISSIONS,
      standardUser.id,
      standardUser.nickname,
      "2026-12"
    );
    expect(count).toBe(2);
  });

  it("scopes submissions to author for standard users and exposes all to editors", () => {
    const userVisible = getVisibleSubmissions(MOCK_SUBMISSIONS, standardUser);
    expect(userVisible.every((s) => s.submittedBy === "Sam_WordNerd")).toBe(true);

    const editorVisible = getVisibleSubmissions(MOCK_SUBMISSIONS, editorUser);
    expect(editorVisible.length).toBe(MOCK_SUBMISSIONS.length);
  });

  it("merges approved submissions into the searchable dictionary", () => {
    const customSubs: DictionarySubmission[] = [
      {
        id: 2001,
        type: "WORD",
        word: "Zenith",
        languageCode: "en",
        meaning: "The highest point reached by a celestial object.",
        status: "approved",
        submittedBy: "Sam_WordNerd",
        submittedById: "mock-user-1",
        createdAt: "2026-12-02T10:00:00.000Z",
      },
      {
        id: 2002,
        type: "WORD",
        word: "PendingOnly",
        languageCode: "en",
        meaning: "Should not appear in search.",
        status: "pending",
        submittedBy: "Sam_WordNerd",
        submittedById: "mock-user-1",
        createdAt: "2026-12-02T10:00:00.000Z",
      },
    ];

    const merged = buildMergedSearchWords(MOCK_WORDS, customSubs);
    expect(merged.some((w) => w.word === "Zenith")).toBe(true);
    expect(merged.some((w) => w.word === "PendingOnly")).toBe(false);
  });

  it("defaults to pending submissions and supports user chips, date range, type, and language filters", () => {
    const defaultPending = filterDictionarySubmissions(MOCK_SUBMISSIONS);
    expect(defaultPending.length).toBeGreaterThan(0);
    expect(defaultPending.every((s) => s.status === "pending")).toBe(true);

    const byUserQuery = filterDictionarySubmissions(MOCK_SUBMISSIONS, {
      status: "all",
      submittedByQuery: "@sam_",
    });
    expect(byUserQuery.map((s) => s.id)).toEqual([1004, 1006]);

    const bySelectedUsers = filterDictionarySubmissions(MOCK_SUBMISSIONS, {
      status: "all",
      submittedByUsers: ["Sam_WordNerd", "VocabPro"],
    });
    expect(bySelectedUsers.map((s) => s.id)).toEqual([1003, 1004, 1006]);

    const byDateRange = filterDictionarySubmissions(MOCK_SUBMISSIONS, {
      status: "all",
      dateFrom: "28.11.2026",
      dateTo: "2026-12-01",
    });
    expect(byDateRange.map((s) => s.id)).toEqual([1002, 1004, 1005]);

    const bySingleFrom = filterDictionarySubmissions(MOCK_SUBMISSIONS, {
      status: "all",
      dateFrom: "2026-12-02",
    });
    expect(bySingleFrom.map((s) => s.id)).toEqual([1003, 1006]);

    const byTypeAndLang = filterDictionarySubmissions(MOCK_SUBMISSIONS, {
      status: "all",
      type: "MEANING",
      languageCode: "sl",
    });
    expect(byTypeAndLang.map((s) => s.id)).toEqual([1003]);

    const combined = filterDictionarySubmissions(MOCK_SUBMISSIONS, {
      status: "pending",
      type: "WORD",
      languageCode: "sl",
      submittedByUsers: ["Sam_WordNerd"],
      dateFrom: "02.12.2026",
      dateTo: "02.12.2026",
    });
    expect(combined.map((s) => s.id)).toEqual([1006]);
  });

  it("parses manual ISO and European date inputs and rejects invalid calendar dates", () => {
    expect(parseManualDateInput("2026-12-02")).toBe("2026-12-02");
    expect(parseManualDateInput("2.12.2026")).toBe("2026-12-02");
    expect(parseManualDateInput("02/12/2026")).toBe("2026-12-02");
    expect(parseManualDateInput("2026.5.9")).toBe("2026-05-09");
    expect(parseManualDateInput("31.02.2026")).toBeNull();
    expect(parseManualDateInput("2026-13-01")).toBeNull();
    expect(parseManualDateInput("2026-1")).toBeNull();
  });

  it("formats submission timestamps deterministically in UTC for hover tooltips", () => {
    const enFormatted = formatSubmissionDateTooltip("2026-12-02T08:30:00.000Z", "en");
    const slFormatted = formatSubmissionDateTooltip("2026-12-02T08:30:00.000Z", "sl");
    expect(enFormatted).toContain("2026");
    expect(enFormatted).toContain("UTC");
    expect(slFormatted).toContain("2026");
    expect(slFormatted).toContain("UTC");
  });

  it("soft-deletes and restores users, blocks self-delete, and resolves deleted author lookups", () => {
    const selfRes = softDeleteUserInList(
      MOCK_MANAGED_USERS,
      superAdminUser.id,
      superAdminUser
    );
    expect(selfRes.error).toBe("self_delete");

    const delRes = softDeleteUserInList(
      MOCK_MANAGED_USERS,
      "user-vocab",
      superAdminUser,
      "2026-12-03T12:00:00.000Z"
    );
    expect(delRes.error).toBeUndefined();
    expect(delRes.deletedUser?.deletedAt).toBe("2026-12-03T12:00:00.000Z");
    expect(delRes.deletedUser?.deletedBy).toBe("LexiconWizard");

    const lookup = buildDeletedUserLookup(delRes.users);
    expect(isAuthorDeleted(lookup, "user-vocab", undefined)).toBe(true);
    expect(isAuthorDeleted(lookup, undefined, "  vocabpro ")).toBe(true);
    expect(isAuthorDeleted(lookup, "user-guru", "PuzzleGuru")).toBe(false);

    expect(
      findDeletedAccountMatch(delRes.users, { email: "vocab.pro@example.com" })
        ?.id
    ).toBe("user-vocab");
    expect(
      findDeletedAccountMatch(delRes.users, { nickname: "VOCABPRO" })?.id
    ).toBe("user-vocab");
    expect(
      findDeletedAccountMatch(delRes.users, { nickname: "PuzzleGuru" })
    ).toBeNull();

    // Preserves both approved and pending dictionary submissions for deleted users
    const pendingFromDeleted = filterDictionarySubmissions(MOCK_SUBMISSIONS, {
      status: "pending",
      submittedByUsers: ["VocabPro"],
    });
    expect(pendingFromDeleted.length).toBeGreaterThan(0);

    const customApproved: DictionarySubmission[] = [
      ...MOCK_SUBMISSIONS,
      {
        id: 2999,
        type: "WORD",
        word: "Ephemeral",
        languageCode: "en",
        meaning: "Lasting for a very short time.",
        status: "approved",
        submittedBy: "VocabPro",
        submittedById: "user-vocab",
        createdAt: "2026-12-03T09:00:00.000Z",
      },
    ];
    expect(
      buildMergedSearchWords(MOCK_WORDS, customApproved).some(
        (w) => w.word === "Ephemeral"
      )
    ).toBe(true);

    // Restoring clears deleted flags and removes account from deleted lookup
    const restoreRes = restoreUserInList(delRes.users, "user-vocab");
    expect(restoreRes.error).toBeUndefined();
    expect(restoreRes.restoredUser?.deletedAt).toBeUndefined();
    expect(restoreRes.restoredUser?.deletedBy).toBeUndefined();
    expect(
      findDeletedAccountMatch(restoreRes.users, { id: "user-vocab" })
    ).toBeNull();
  });

  it("applies bulk status updates only to pending items when approving or declining", () => {
    const res = applyBulkSubmissionStatus(
      MOCK_SUBMISSIONS,
      [1001, 1003, 1006],
      "approved"
    );
    // 1001 is already approved in mock data; only pending items 1003 & 1006 update
    expect(res.updatedCount).toBe(2);
    expect(res.submissions.find((s) => s.id === 1003)?.status).toBe("approved");
    expect(res.submissions.find((s) => s.id === 1006)?.status).toBe("approved");

    // Approved cannot become declined, and declined cannot become approved
    const declinedTarget = MOCK_SUBMISSIONS.find((s) => s.status === "declined");
    const approvedTarget = MOCK_SUBMISSIONS.find((s) => s.status === "approved");
    if (approvedTarget) {
      const cannotDeclineApproved = applyBulkSubmissionStatus(
        MOCK_SUBMISSIONS,
        [approvedTarget.id],
        "declined"
      );
      expect(cannotDeclineApproved.updatedCount).toBe(0);
    }
    if (declinedTarget) {
      const cannotApproveDeclined = applyBulkSubmissionStatus(
        MOCK_SUBMISSIONS,
        [declinedTarget.id],
        "approved"
      );
      expect(cannotApproveDeclined.updatedCount).toBe(0);
    }

    const noOp = applyBulkSubmissionStatus(MOCK_SUBMISSIONS, [], "declined");
    expect(noOp.updatedCount).toBe(0);
    expect(noOp.submissions).toBe(MOCK_SUBMISSIONS);
  });

  it("syncs user avatars into managed users and scopes daily search storage keys per user", () => {
    const withAvatar: UserProfile = {
      ...standardUser,
      avatarUrl: "data:image/png;base64,abc",
    };
    const synced = ensureUserInManagedList(MOCK_MANAGED_USERS, withAvatar);
    const lookup = buildUserAvatarLookup(synced, withAvatar);

    expect(
      resolveUserAvatar(lookup, standardUser.id, standardUser.nickname)
    ).toBe("data:image/png;base64,abc");
    expect(
      resolveUserAvatar(lookup, undefined, "  sam_wordnerd ")
    ).toBe("data:image/png;base64,abc");

    const withoutAvatar = ensureUserInManagedList(synced, standardUser);
    const clearedLookup = buildUserAvatarLookup(withoutAvatar, standardUser);
    expect(
      resolveUserAvatar(clearedLookup, standardUser.id, standardUser.nickname)
    ).toBeUndefined();

    expect(getUserDailySearchStorageKey("user-a")).not.toBe(
      getUserDailySearchStorageKey("user-b")
    );
  });

  it("evaluates dictionary submission eligibility for guests, free users within or at quota, and paid users", () => {
    expect(canUserSubmitDictionaryEntry(null, MOCK_SUBMISSIONS, "2026-12")).toBe(
      false
    );
    expect(
      canUserSubmitDictionaryEntry(standardUser, MOCK_SUBMISSIONS, "2026-12")
    ).toBe(true);

    const cappedSubs: DictionarySubmission[] = Array.from(
      { length: FREE_MONTHLY_SUBMISSION_LIMIT },
      (_, idx) => ({
        id: 3000 + idx,
        type: "WORD",
        word: `Test${idx}`,
        languageCode: "en",
        meaning: "Meaning",
        status: "pending",
        submittedBy: standardUser.nickname,
        submittedById: standardUser.id,
        createdAt: "2026-12-03T10:00:00.000Z",
      })
    );
    expect(
      canUserSubmitDictionaryEntry(standardUser, cappedSubs, "2026-12")
    ).toBe(false);

    const paidUser: UserProfile = { ...standardUser, planTier: "paid" };
    expect(canUserSubmitDictionaryEntry(paidUser, cappedSubs, "2026-12")).toBe(
      true
    );
  });

  it("applies approved EDIT_* and DELETE_* changes to live words, duplicate checks, and search lookup while ignoring pending changes", () => {
    const editorialSubs: DictionarySubmission[] = [
      // Pending edit must NOT change live dictionary yet
      {
        id: 4001,
        type: "EDIT_WORD",
        word: "IgnoredRename",
        languageCode: "en",
        meaning: "Painful or aching.",
        status: "pending",
        submittedBy: editorUser.nickname,
        submittedById: editorUser.id,
        createdAt: "2026-12-05T09:00:00.000Z",
        existingWordId: 5,
        previousWord: "Sore",
      },
      // Approved EDIT_MEANING updates one meaning on Serendipity (id: 1, meaningId: 102)
      {
        id: 4002,
        type: "EDIT_MEANING",
        word: "Serendipity",
        languageCode: "en",
        meaning: "Happy unexpected discovery.",
        status: "approved",
        submittedBy: editorUser.nickname,
        submittedById: editorUser.id,
        createdAt: "2026-12-05T09:05:00.000Z",
        existingWordId: 1,
        targetMeaningId: 102,
        previousWord: "Serendipity",
        previousMeaning: "Good fortune; lucky discovery.",
      },
      // Approved EDIT_WORD renames Enigma (id: 8) -> Mystery
      {
        id: 4003,
        type: "EDIT_WORD",
        word: "Mystery",
        languageCode: "en",
        meaning: "A person or thing that is mysterious or difficult to understand.",
        status: "approved",
        submittedBy: editorUser.nickname,
        submittedById: editorUser.id,
        createdAt: "2026-12-05T09:10:00.000Z",
        existingWordId: 8,
        previousWord: "Enigma",
      },
      // Approved DELETE_MEANING removes one meaning on Siren (id: 4, meaningId: 108) while keeping 107
      {
        id: 4004,
        type: "DELETE_MEANING",
        word: "Siren",
        languageCode: "en",
        meaning: "A mythical creature who lured sailors.",
        status: "approved",
        submittedBy: editorUser.nickname,
        submittedById: editorUser.id,
        createdAt: "2026-12-05T09:15:00.000Z",
        existingWordId: 4,
        targetMeaningId: 108,
        previousWord: "Siren",
        previousMeaning: "A mythical creature who lured sailors.",
      },
      // Approved DELETE_WORD removes Ward (id: 7) entirely
      {
        id: 4005,
        type: "DELETE_WORD",
        word: "Ward",
        languageCode: "en",
        meaning: "A separate room in a hospital.",
        status: "approved",
        submittedBy: editorUser.nickname,
        submittedById: editorUser.id,
        createdAt: "2026-12-05T09:20:00.000Z",
        existingWordId: 7,
        previousWord: "Ward",
      },
      // Approved DELETE_MEANING on single-meaning Word (id: 6, meaningId: 110) removes the parent word too
      {
        id: 4006,
        type: "DELETE_MEANING",
        word: "Word",
        languageCode: "en",
        meaning: "A single distinct meaningful element of speech or writing.",
        status: "approved",
        submittedBy: editorUser.nickname,
        submittedById: editorUser.id,
        createdAt: "2026-12-05T09:25:00.000Z",
        existingWordId: 6,
        targetMeaningId: 110,
        previousWord: "Word",
        previousMeaning: "A single distinct meaningful element of speech or writing.",
      },
    ];

    const merged = buildMergedSearchWords(MOCK_WORDS, editorialSubs);

    // Pending rename did not apply
    expect(merged.some((w) => w.word === "Sore")).toBe(true);
    expect(merged.some((w) => w.word === "IgnoredRename")).toBe(false);

    // Serendipity kept meaning 101 and updated meaning 102
    const serendipity = merged.find((w) => w.id === 1);
    expect(serendipity?.meanings.map((m) => m.meaning)).toContain(
      "Happy unexpected discovery."
    );
    expect(serendipity?.meanings.map((m) => m.meaning)).not.toContain(
      "Good fortune; lucky discovery."
    );

    // Enigma renamed to Mystery
    expect(merged.some((w) => w.word === "Enigma")).toBe(false);
    expect(merged.some((w) => w.word === "Mystery")).toBe(true);
    expect(
      findDuplicateWord(MOCK_WORDS, editorialSubs, MOCK_LANGUAGES, "Enigma", "en")
    ).toBeNull();
    expect(
      findDuplicateWord(MOCK_WORDS, editorialSubs, MOCK_LANGUAGES, "Mystery", "en")
        ?.word
    ).toBe("Mystery");

    // Siren retained remaining meaning after single meaning deletion
    const siren = merged.find((w) => w.id === 4);
    expect(siren?.meanings).toHaveLength(1);
    expect(siren?.meanings[0].id).toBe(107);

    // Ward deleted cleanly; Word removed because its only meaning was deleted
    expect(merged.some((w) => w.word === "Ward")).toBe(false);
    expect(merged.some((w) => w.word === "Word")).toBe(false);
    expect(
      findDuplicateWord(MOCK_WORDS, editorialSubs, MOCK_LANGUAGES, "Ward", "en")
    ).toBeNull();

    // Live lookup finds renamed entry and excludes deleted entries
    const mysteryLookup = searchLiveApprovedWords(
      MOCK_WORDS,
      editorialSubs,
      "mys",
      "en"
    );
    expect(mysteryLookup.map((w) => w.word)).toContain("Mystery");
    const wardLookup = searchLiveApprovedWords(
      MOCK_WORDS,
      editorialSubs,
      "ward",
      "en"
    );
    expect(wardLookup).toHaveLength(0);

    // Editorial changes do NOT consume monthly contributor quota
    expect(isEditorialChangeType("EDIT_WORD")).toBe(true);
    expect(isEditorialChangeType("WORD")).toBe(false);
    expect(
      countMonthlySubmissions(
        editorialSubs,
        editorUser.id,
        editorUser.nickname,
        "2026-12"
      )
    ).toBe(0);
  });
});


