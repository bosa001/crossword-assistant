import { describe, expect, it } from "vitest";
import { MOCK_MANAGED_USERS } from "@/lib/mocks/testFixtures";
import type { UserProfile } from "@/lib/types/domain";
import { tokenizeSafeComment } from "./format";
import {
  applyMentionCompletion,
  filterMentionCandidates,
  findActiveMention,
} from "./mentions";
import {
  appendModerationLog,
  canUserAccessTopic,
  deleteForumCategoryInState,
  deleteTopicWithPostsInState,
  filterAndSortTopics,
  getInitialForumState,
  getRecentForumPostsFromStore,
  getSelectableForumMembers,
  removeUserFromPrivateTopicsInState,
  sortTopicPosts,
  syncForumCategoriesInState,
  togglePostLikeInState,
  toggleTopicFavoriteInState,
  toggleTopicPinInState,
  updateTopicMetadataInState,
  upsertForumCategoryInState,
} from "./store";

const INVITED_USER: UserProfile = {
  id: "mock-user-1",
  nickname: "Sam_WordNerd",
  email: "sam@crossword-assistant.app",
  defaultLanguageCode: "en",
  planTier: "free",
  dictionaryRole: "user",
  forumRole: "user",
  isSuperadmin: false,
};

const OTHER_USER: UserProfile = {
  id: "user-random",
  nickname: "OutsiderUser",
  email: "outsider@example.com",
  defaultLanguageCode: "en",
  planTier: "free",
  dictionaryRole: "user",
  forumRole: "user",
  isSuperadmin: false,
};

describe("forum store & safe formatter", () => {
  it("filters topics by category and search across titles and post bodies", () => {
    const state = getInitialForumState();

    const categoryMatches = filterAndSortTopics(state.topics, state.posts, {
      categoryId: 2,
    });
    expect(categoryMatches.every((t) => t.categoryId === 2)).toBe(true);

    const postContentMatches = filterAndSortTopics(state.topics, state.posts, {
      query: "Serendipity",
    });
    expect(postContentMatches.some((t) => t.id === 106)).toBe(true);
  });

  it("keeps pinned topics first and sorts by newest, active, and popular", () => {
    const state = getInitialForumState();

    const activeSorted = filterAndSortTopics(state.topics, state.posts, {
      sort: "active",
    });
    expect(activeSorted[0].isPinned).toBe(true);
    expect(activeSorted[0].id).toBe(101);
  });

  it("sorts topic comments by newest, oldest, and most liked", () => {
    const state = getInitialForumState();

    const mostLiked = sortTopicPosts(state.posts, 101, "most_liked");
    expect(mostLiked[0].id).toBe(5003);

    const oldest = sortTopicPosts(state.posts, 101, "oldest");
    expect(oldest[0].id).toBe(5001);
  });

  it("toggles topic favorites and post likes per user", () => {
    let state = getInitialForumState();
    state = toggleTopicFavoriteInState(state, "tester-1", 104);
    expect(state.favoritesByUser["tester-1"]).toContain(104);

    state = toggleTopicFavoriteInState(state, "tester-1", 104);
    expect(state.favoritesByUser["tester-1"]).not.toContain(104);

    state = togglePostLikeInState(state, "tester-1", 5001);
    const likedPost = state.posts.find((p) => p.id === 5001);
    expect(likedPost?.likedByUserIds).toContain("tester-1");
  });

  it("tokenizes safe markdown, @mentions, and strips unsafe URLs and emails", () => {
    const tokens = tokenizeSafeComment(
      "Try **bold** @PuzzleMaster! Email me at test@example.com or [ok](https://example.com) and [bad](javascript:alert(1))"
    );
    expect(tokens.some((t) => t.type === "bold" && t.text === "bold")).toBe(true);
    expect(
      tokens.some((t) => t.type === "mention" && t.username === "PuzzleMaster")
    ).toBe(true);
    expect(
      tokens.some((t) => t.type === "mention" && t.username.includes("example.com"))
    ).toBe(false);
    expect(
      tokens.some((t) => t.type === "link" && t.url === "https://example.com")
    ).toBe(true);
    expect(tokens.some((t) => t.type === "link" && t.url.includes("javascript:"))).toBe(
      false
    );
  });

  it("derives live recent forum posts respecting private topic visibility", () => {
    const state = getInitialForumState();
    const guestRecent = getRecentForumPostsFromStore(
      state.topics,
      state.posts,
      10,
      undefined,
      null
    );
    expect(guestRecent.some((p) => p.topicId === 108)).toBe(false);

    const invitedRecent = getRecentForumPostsFromStore(
      state.topics,
      state.posts,
      10,
      undefined,
      INVITED_USER
    );
    expect(invitedRecent.some((p) => p.topicId === 108)).toBe(true);
  });

  it("enforces private topic access for creator and invited nicknames only", () => {
    const state = getInitialForumState();
    const privateTopic = state.topics.find((t) => t.id === 108)!;

    expect(canUserAccessTopic(privateTopic, null)).toBe(false);
    expect(canUserAccessTopic(privateTopic, OTHER_USER)).toBe(false);
    expect(canUserAccessTopic(privateTopic, INVITED_USER)).toBe(true);

    const guestTopics = filterAndSortTopics(state.topics, state.posts, {
      user: null,
    });
    expect(guestTopics.some((t) => t.id === 108)).toBe(false);

    const invitedTopics = filterAndSortTopics(state.topics, state.posts, {
      user: INVITED_USER,
    });
    expect(invitedTopics.some((t) => t.id === 108)).toBe(true);
  });

  it("detects and completes @username mentions while ignoring email addresses", () => {
    expect(findActiveMention("mail user@exa", 13)).toBeNull();

    const active = findActiveMention("Hello @puz", 10);
    expect(active).toEqual({ start: 6, end: 10, query: "puz" });

    const matches = filterMentionCandidates(
      ["AlexMorgan", "PuzzleGuru", "PuzzleMaster"],
      active!.query
    );
    expect(matches).toEqual(["PuzzleGuru", "PuzzleMaster"]);

    const applied = applyMentionCompletion("Hello @puz world", active!, "PuzzleMaster");
    expect(applied.nextText).toBe("Hello @PuzzleMaster  world");
  });

  it("prepends moderation log entries and collects selectable nicknames", () => {
    const state = getInitialForumState();
    const members = getSelectableForumMembers(state, undefined, INVITED_USER);
    expect(members.some((m) => m.nickname === "VocabPro")).toBe(true);
    expect(members.some((m) => m.nickname === INVITED_USER.nickname)).toBe(false);

    const logs = appendModerationLog(state.moderationLogs, {
      action: "lock",
      actorName: "LexiconWizard",
      actorId: "user-lexicon",
      topicId: 101,
      topicTitle: "General Crossword Discussion",
    });
    expect(logs[0].action).toBe("lock");
    expect(logs.length).toBe(state.moderationLogs.length + 1);
  });

  it("excludes soft-deleted users from selectable members and strips them from private topics while preserving posts", () => {
    const state = getInitialForumState();
    const managedWithDeleted = MOCK_MANAGED_USERS.map((u) =>
      u.id === "mock-user-1"
        ? { ...u, deletedAt: "2026-12-03T12:00:00.000Z", deletedBy: "LexiconWizard" }
        : u
    );

    // Sam_WordNerd authored topic 104 and posts, yet must NOT appear in pickers/mentions once soft-deleted
    const selectable = getSelectableForumMembers(state, managedWithDeleted, null);
    expect(selectable.some((m) => m.nickname === "Sam_WordNerd")).toBe(false);
    expect(selectable.some((m) => m.nickname === "VocabPro")).toBe(true);

    // Strip Sam_WordNerd from private topic 108 roster
    const cleaned = removeUserFromPrivateTopicsInState(state, {
      id: "mock-user-1",
      nickname: "Sam_WordNerd",
    });
    expect(cleaned.changed).toBe(true);
    const topic108 = cleaned.state.topics.find((t) => t.id === 108)!;
    expect(topic108.allowedUserIds ?? []).not.toContain("mock-user-1");
    expect(topic108.allowedNicknames ?? []).not.toContain("Sam_WordNerd");
    // Existing forum posts authored by Sam_WordNerd remain intact
    expect(
      cleaned.state.posts.some(
        (p) => p.createdBy === "Sam_WordNerd" && !p.deletedAt
      )
    ).toBe(true);
  });

  it("creates, edits, translates, and safely deletes forum categories", () => {
    const state = getInitialForumState();

    const created = upsertForumCategoryInState(state, {
      slug: "",
      nameEn: "Cryptic Clues",
      nameSl: "Kriptični namigi",
      descriptionEn: "Wordplay and cryptic indicators.",
      descriptionSl: "Besedne igre in kriptični namigi.",
    });
    expect(created.error).toBeUndefined();
    const addedCat = created.state.categories.find(
      (c) => c.slug === "cryptic-clues"
    );
    expect(addedCat?.nameSl).toBe("Kriptični namigi");

    const dup = upsertForumCategoryInState(created.state, {
      slug: "cryptic-clues",
      nameEn: "Another",
      nameSl: "Druga",
      descriptionEn: "",
      descriptionSl: "",
    });
    expect(dup.error).toBe("duplicate_slug");

    // Same slug IS allowed in a different language ("sl")
    const slSameSlug = upsertForumCategoryInState(created.state, {
      slug: "cryptic-clues",
      languageCode: "sl",
      nameEn: "Cryptic Clues (SL)",
      nameSl: "Kriptični namigi (SL)",
      descriptionEn: "Slovenian cryptic clues.",
      descriptionSl: "Slovenski kriptični namigi.",
    });
    expect(slSameSlug.error).toBeUndefined();
    const addedSlCat = slSameSlug.state.categories.find(
      (c) => c.slug === "cryptic-clues" && c.languageCode === "sl"
    );
    expect(addedSlCat).toBeTruthy();

    // Duplicate slug within "sl" is blocked
    const slDup = upsertForumCategoryInState(slSameSlug.state, {
      slug: "cryptic-clues",
      languageCode: "sl",
      nameEn: "Duplicate SL",
      nameSl: "Podvojena SL",
      descriptionEn: "",
      descriptionSl: "",
    });
    expect(slDup.error).toBe("duplicate_slug");

    // Filtering topics by category languageCode scopes results cleanly
    const slTopics = filterAndSortTopics(
      slSameSlug.state.topics,
      slSameSlug.state.posts,
      {
        languageCode: "sl",
        categories: slSameSlug.state.categories,
      }
    );
    expect(slTopics).toHaveLength(0);
    const enTopics = filterAndSortTopics(
      slSameSlug.state.topics,
      slSameSlug.state.posts,
      {
        languageCode: "en",
        categories: slSameSlug.state.categories,
      }
    );
    expect(enTopics.length).toBeGreaterThan(0);

    // syncForumCategoriesInState keeps reference when unchanged
    expect(
      syncForumCategoriesInState(slSameSlug.state, slSameSlug.state.categories)
    ).toBe(slSameSlug.state);

    // Category 1 has active topics -> blocked
    const blockedDelete = deleteForumCategoryInState(created.state, 1);
    expect(blockedDelete.error).toBe("in_use");

    // Newly added category has 0 topics -> deletable
    const cleanDelete = deleteForumCategoryInState(created.state, addedCat!.id);
    expect(cleanDelete.error).toBeUndefined();
    expect(
      cleanDelete.state.categories.some((c) => c.id === addedCat!.id)
    ).toBe(false);
  });

  it("updates topic metadata, toggles pin status, and deletes topic with all its posts", () => {
    const state = getInitialForumState();
    const moderator: UserProfile = {
      ...INVITED_USER,
      id: "user-lexicon",
      nickname: "LexiconWizard",
      forumRole: "admin",
      isSuperadmin: true,
    };

    // Unauthorized outsider cannot edit or delete someone else's topic (104 by Sam_WordNerd)
    const blockedEdit = updateTopicMetadataInState(state, {
      topicId: 104,
      actor: OTHER_USER,
      title: "Hacked",
      description: "Nope",
      categoryId: 1,
      visibility: "public",
    });
    expect(blockedEdit.error).toBe("unauthorized");

    // Creator (INVITED_USER = Sam_WordNerd) can edit topic 104 metadata and switch to private
    const creatorEdit = updateTopicMetadataInState(state, {
      topicId: 104,
      actor: INVITED_USER,
      title: "Community Word Suggestions (Updated)",
      description: "Updated bilingual word suggestions.",
      categoryId: 2,
      visibility: "private",
      allowedNicknames: ["VocabPro"],
      allowedUserIds: ["user-vocab"],
      isPinned: true,
    });
    expect(creatorEdit.error).toBeUndefined();
    const updated104 = creatorEdit.state.topics.find((t) => t.id === 104)!;
    expect(updated104.title).toBe("Community Word Suggestions (Updated)");
    expect(updated104.categoryId).toBe(2);
    expect(updated104.visibility).toBe("private");
    expect(updated104.allowedNicknames).toEqual(["VocabPro"]);
    expect(updated104.isPinned).toBe(true);

    // Moderator can toggle pin on topic 101 ("General Crossword Discussion")
    const unpinned = toggleTopicPinInState(creatorEdit.state, 101, moderator);
    expect(unpinned.error).toBeUndefined();
    expect(unpinned.state.topics.find((t) => t.id === 101)?.isPinned).toBe(false);
    expect(unpinned.state.moderationLogs[0].action).toBe("unpin");

    // Any signed-in user can also toggle pin to pin a topic to the top of the list
    const rePinned = toggleTopicPinInState(unpinned.state, 101, INVITED_USER);
    expect(rePinned.error).toBeUndefined();
    expect(rePinned.state.topics.find((t) => t.id === 101)?.isPinned).toBe(true);
    expect(rePinned.state.moderationLogs[0].action).toBe("pin");

    // Unauthenticated guest cannot toggle pin
    const guestPin = toggleTopicPinInState(rePinned.state, 101, null);
    expect(guestPin.error).toBe("unauthorized");

    // Creator deleting topic 104 deletes the topic AND all its posts & favorites
    const deleted = deleteTopicWithPostsInState(rePinned.state, 104, INVITED_USER);
    expect(deleted.error).toBeUndefined();
    expect(deleted.deletedPostCount).toBeGreaterThan(0);
    expect(deleted.state.topics.find((t) => t.id === 104)?.deletedAt).toBeTruthy();
    expect(
      deleted.state.posts.filter((p) => p.topicId === 104 && !p.deletedAt)
    ).toHaveLength(0);
    expect(deleted.state.favoritesByUser["mock-user-1"]).not.toContain(104);
    expect(deleted.state.moderationLogs[0].action).toBe("delete_topic");
  });
});
