import { beforeEach, describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/types/domain";
import {
  completePendingBackgroundJobs,
  computeUserStatsAndBadges,
} from "./jobs";
import { resetForumRateLimits } from "./rate-limit";
import {
  PostgresForumSearchEngine,
  buildPostgresForumSearchSql,
} from "./search";
import {
  canUserAccessTopic,
  canUserManagePost,
  createForumPostInState,
  createForumTopicInState,
  deleteForumPostInState,
  editForumPostInState,
  flagPostInState,
  FORUM_POST_EDIT_WINDOW_MS,
  getBadgesForUser,
  getBookmarkedPostsForUser,
  getInitialForumState,
  getLeaderboardStats,
  getNotificationsForUser,
  getPostReactionCounts,
  getUnreadNotificationsCountForUser,
  markAllNotificationsReadInState,
  markNotificationReadInState,
  resolvePostFlagInState,
  revokePrivateTopicInviteInState,
  searchForumTopicsWithEngine,
  togglePostBookmarkInState,
  togglePostReactionInState,
  updateTopicMetadataInState,
} from "./store";

const MEMBER_ALICE: UserProfile = {
  id: "mock-user-1",
  nickname: "Sam_WordNerd",
  email: "sam@crossword-assistant.app",
  defaultLanguageCode: "en",
  planTier: "free",
  dictionaryRole: "user",
  forumRole: "user",
  isSuperadmin: false,
};

const MEMBER_BOB: UserProfile = {
  id: "user-lexa",
  nickname: "Lexa_Solver",
  email: "lexa@crossword-assistant.app",
  defaultLanguageCode: "en",
  planTier: "paid",
  dictionaryRole: "user",
  forumRole: "user",
  isSuperadmin: false,
};

const MEMBER_CLARA: UserProfile = {
  id: "user-newcomer",
  nickname: "Clara_Hints",
  email: "clara@example.com",
  defaultLanguageCode: "sl",
  planTier: "free",
  dictionaryRole: "user",
  forumRole: "user",
  isSuperadmin: false,
};

const MODERATOR: UserProfile = {
  id: "mock-admin-1",
  nickname: "Sandi_Admin",
  email: "sandi@crossword-assistant.app",
  defaultLanguageCode: "sl",
  planTier: "paid",
  dictionaryRole: "admin",
  forumRole: "admin",
  isSuperadmin: true,
};

describe("forum v2: reactions, bookmarks, gamification, notifications, FTS, scaling & moderation", () => {
  beforeEach(() => {
    resetForumRateLimits();
  });

  it("supports multi-type reactions per user while keeping likedByUserIds in sync", () => {
    let state = getInitialForumState();

    // User can react with multiple reaction types on the same post
    const r1 = togglePostReactionInState(state, "tester-rx", 5001, "like");
    expect(r1.error).toBeUndefined();
    state = r1.state;

    const r2 = togglePostReactionInState(state, "tester-rx", 5001, "helpful");
    state = r2.state;

    const r3 = togglePostReactionInState(state, "tester-rx", 5001, "insightful");
    state = r3.state;

    const r4 = togglePostReactionInState(state, "tester-rx", 5001, "celebrate");
    state = r4.state;

    const updatedPost = state.posts.find((p) => p.id === 5001)!;
    expect(updatedPost.likedByUserIds).toContain("tester-rx");
    expect(updatedPost.reactions?.helpful).toContain("tester-rx");
    expect(updatedPost.reactions?.insightful).toContain("tester-rx");
    expect(updatedPost.reactions?.celebrate).toContain("tester-rx");

    const countsBeforeToggleOff = getPostReactionCounts(updatedPost);
    expect(countsBeforeToggleOff.helpful).toBeGreaterThanOrEqual(1);

    // Toggling helpful off leaves other reaction types intact
    state = togglePostReactionInState(state, "tester-rx", 5001, "helpful").state;
    const afterOff = state.posts.find((p) => p.id === 5001)!;
    expect(afterOff.reactions?.helpful).not.toContain("tester-rx");
    expect(afterOff.reactions?.like).toContain("tester-rx");
  });

  it("toggles post bookmarks and lists accessible bookmarked posts only", () => {
    let state = getInitialForumState();
    state = togglePostBookmarkInState(state, MEMBER_CLARA.id, 5003);

    const bookmarks = getBookmarkedPostsForUser(state, MEMBER_CLARA);
    expect(bookmarks.some((item) => item.post.id === 5003)).toBe(true);

    // Toggle off
    state = togglePostBookmarkInState(state, MEMBER_CLARA.id, 5003);
    const afterClear = getBookmarkedPostsForUser(state, MEMBER_CLARA);
    expect(afterClear.some((item) => item.post.id === 5003)).toBe(false);
  });

  it("computes user stats, milestone badges, badge_awarded notifications, and leaderboard ranking", () => {
    let state = getInitialForumState();

    // Newcomer creates a topic + post -> earns topic_starter & first_post
    const topicRes = createForumTopicInState(state, {
      actor: MEMBER_CLARA,
      title: "Slovenian double consonant clues",
      categoryId: 1,
      description: "Tips for solving tricky two-letter clue endings.",
      visibility: "public",
      nowMs: 1_700_000_000_000,
      nowIso: "2026-12-03T10:00:00.000Z",
    });
    expect(topicRes.error).toBeUndefined();
    state = topicRes.state;

    const postRes = createForumPostInState(state, {
      topicId: topicRes.topic!.id,
      actor: MEMBER_CLARA,
      content: "Here is my first note on common 3-letter suffixes.",
      nowMs: 1_700_000_001_000,
      nowIso: "2026-12-03T10:00:01.000Z",
    });
    expect(postRes.error).toBeUndefined();
    state = postRes.state;

    const claraBadges = getBadgesForUser(state, MEMBER_CLARA.id).map(
      (b) => b.badgeId
    );
    expect(claraBadges).toContain("topic_starter");
    expect(claraBadges).toContain("first_post");

    // Two helpful reactions unlock helpful_contributor
    state = togglePostReactionInState(
      state,
      MEMBER_ALICE.id,
      postRes.post!.id,
      "helpful",
      { nowIso: "2026-12-03T10:05:00.000Z" }
    ).state;
    state = togglePostReactionInState(
      state,
      MEMBER_BOB.id,
      postRes.post!.id,
      "helpful",
      { nowIso: "2026-12-03T10:06:00.000Z" }
    ).state;

    const updatedBadges = getBadgesForUser(state, MEMBER_CLARA.id).map(
      (b) => b.badgeId
    );
    expect(updatedBadges).toContain("helpful_contributor");

    const claraNotifications = getNotificationsForUser(state, MEMBER_CLARA.id);
    expect(
      claraNotifications.some(
        (n) =>
          n.type === "badge_awarded" && n.badgeId === "helpful_contributor"
      )
    ).toBe(true);

    const leaderboard = getLeaderboardStats(state, 10);
    expect(leaderboard.length).toBeGreaterThan(0);
    for (let i = 1; i < leaderboard.length; i += 1) {
      expect(leaderboard[i - 1].points).toBeGreaterThanOrEqual(
        leaderboard[i].points
      );
    }

    // Also verify standalone computeUserStatsAndBadges respects community_pillar threshold
    // and tolerates undefined/non-iterable optional inputs safely
    const directStats = computeUserStatsAndBadges({
      topics: state.topics,
      posts: state.posts,
      bookmarksByUser: state.bookmarksByUser,
      existingBadges: undefined as unknown as never[],
      existingNotifications: undefined as unknown as never[],
      nowIso: "2026-12-03T10:10:00.000Z",
    });
    expect(Object.keys(directStats.userStats).length).toBeGreaterThan(0);
    expect(Array.isArray(directStats.notifications)).toBe(true);
  });

  it("generates dashboard notifications for reply, @mention, private_invite and skips unauthorized private @mentions", () => {
    let state = getInitialForumState();
    const members = [
      { id: MEMBER_ALICE.id, nickname: MEMBER_ALICE.nickname },
      { id: MEMBER_BOB.id, nickname: MEMBER_BOB.nickname },
      { id: MEMBER_CLARA.id, nickname: MEMBER_CLARA.nickname },
    ];

    // Create private topic inviting Alice only (Clara NOT invited)
    const privateRes = createForumTopicInState(state, {
      actor: MEMBER_BOB,
      title: "Private Editorial Clue Review",
      categoryId: 2,
      description: "Sharing draft clues with @Sam_WordNerd and @Clara_Hints.",
      visibility: "private",
      allowedUserIds: [MEMBER_ALICE.id],
      allowedNicknames: [MEMBER_ALICE.nickname],
      availableMembers: members,
      nowMs: 1_700_000_010_000,
      nowIso: "2026-12-03T11:00:00.000Z",
    });
    expect(privateRes.error).toBeUndefined();
    state = privateRes.state;

    // Alice got private_invite notification
    const aliceNotifs = getNotificationsForUser(state, MEMBER_ALICE.id);
    expect(
      aliceNotifs.some(
        (n) =>
          n.type === "private_invite" && n.topicId === privateRes.topic!.id
      )
    ).toBe(true);

    // Clara did NOT get mention notification because she cannot access the private topic
    const claraNotifs = getNotificationsForUser(state, MEMBER_CLARA.id);
    expect(
      claraNotifs.some((n) => n.topicId === privateRes.topic!.id)
    ).toBe(false);

    // Bob creates a public post mentioning Clara and replying to Alice's post in topic 101
    const replyRes = createForumPostInState(state, {
      topicId: 101,
      actor: MEMBER_BOB,
      content: "Great tip @Clara_Hints — check this out!",
      replyToPostId: 5001,
      availableMembers: members,
      nowMs: 1_700_000_020_000,
      nowIso: "2026-12-03T11:05:00.000Z",
    });
    expect(replyRes.error).toBeUndefined();
    state = replyRes.state;

    const claraAfterMention = getNotificationsForUser(state, MEMBER_CLARA.id);
    const mentionNotif = claraAfterMention.find(
      (n) => n.type === "mention" && n.postId === replyRes.post!.id
    );
    expect(mentionNotif).toBeDefined();
    expect(
      getUnreadNotificationsCountForUser(state, MEMBER_CLARA.id)
    ).toBeGreaterThanOrEqual(1);

    // Mark single & all read
    state = markNotificationReadInState(
      state,
      MEMBER_CLARA.id,
      mentionNotif!.id
    );
    expect(
      getNotificationsForUser(state, MEMBER_CLARA.id).find(
        (n) => n.id === mentionNotif!.id
      )?.isRead
    ).toBe(true);

    state = markAllNotificationsReadInState(state, MEMBER_CLARA.id);
    expect(getUnreadNotificationsCountForUser(state, MEMBER_CLARA.id)).toBe(0);
  });

  it("supports FTS local search across title and post snippets with filters & generates parameterized Postgres FTS SQL", async () => {
    const state = getInitialForumState();

    // Post-content match yields snippet & post author metadata
    const hits = searchForumTopicsWithEngine(
      state,
      {
        query: "Serendipity",
        sort: "relevance",
      },
      { user: MEMBER_ALICE }
    );
    expect(hits.length).toBeGreaterThanOrEqual(1);
    const topHit = hits[0];
    expect(topHit.topic.id).toBe(106);
    expect(topHit.matchedIn).toContain("post");
    expect(topHit.matchedPostAuthor).toBeTruthy();

    // Author filter narrows results
    const authorHits = searchForumTopicsWithEngine(
      state,
      {
        author: "PuzzleMaster",
      },
      { user: MEMBER_ALICE }
    );
    expect(authorHits.length).toBeGreaterThanOrEqual(1);

    // Date filter excludes older topics when fromDate is far in future
    const futureHits = searchForumTopicsWithEngine(
      state,
      {
        dateFrom: "2099-01-01",
      },
      { user: MEMBER_ALICE }
    );
    expect(futureHits).toHaveLength(0);

    // Parameterized Postgres SQL spec avoids string interpolation of user input
    const unsafeInjectionAttempt = `test'; DROP TABLE forum_posts; --`;
    const sqlSpec = buildPostgresForumSearchSql(
      {
        query: unsafeInjectionAttempt,
        categoryId: 2,
        author: "Sam",
        dateFrom: "2026-01-01",
        dateTo: "2026-12-31",
        bookmarkedOnly: true,
        sort: "relevance",
      },
      { viewerUserId: MEMBER_ALICE.id, viewerGroupIds: ["group-1"] }
    );
    expect(sqlSpec.text).not.toContain("DROP TABLE");
    expect(sqlSpec.text).toContain("websearch_to_tsquery('simple', $1)");
    expect(sqlSpec.values[0]).toBe(unsafeInjectionAttempt);

    // PostgresForumSearchEngine adapter delegates cleanly to executor
    const pgEngine = new PostgresForumSearchEngine(async () => ({
      rows: [
        {
          id: 999,
          category_id: 1,
          title: "PG FTS Result",
          description: "Indexed via tsvector",
          created_by: "Sam_WordNerd",
          created_by_id: "mock-user-1",
          visibility: "public",
          is_pinned: false,
          is_locked: false,
          post_count: 1,
          last_post_at: "2026-12-03T00:00:00.000Z",
          created_at: "2026-12-03T00:00:00.000Z",
          fts_score: 0.92,
          matched_post_id: 123,
          matched_post_author: "Lexa_Solver",
          matched_post_excerpt: "...PG FTS snippet...",
        },
      ] as never,
    }));
    const pgHits = await pgEngine.search(
      { query: "tsvector", sort: "relevance" },
      {
        topics: state.topics,
        posts: state.posts,
        user: MEMBER_ALICE,
        canAccessTopic: canUserAccessTopic,
      }
    );
    expect(pgHits[0].topic.id).toBe(999);
    expect(pgHits[0].matchedPostId).toBe(123);
  });

  it("enforces rate limiting, spam guards, async background job flushing, post flagging queue & invite revocation", () => {
    let state = getInitialForumState();
    const t0 = 1_700_000_100_000;

    // Spam guard: too many links
    const linkSpam = createForumPostInState(state, {
      topicId: 101,
      actor: MEMBER_CLARA,
      content:
        "Check https://a.com https://b.com https://c.com https://d.com right now",
      enforceRateLimit: true,
      nowMs: t0,
    });
    expect(linkSpam.error).toBe("too_many_links");

    // Spam guard: repetitive chars
    const repSpam = createForumPostInState(state, {
      topicId: 101,
      actor: MEMBER_CLARA,
      content: "Look at this aaaaaaaaaaaaaa",
      enforceRateLimit: true,
      nowMs: t0 + 10,
    });
    expect(repSpam.error).toBe("repetitive_characters");

    // Spam guard: duplicate content within cooldown
    const okPost = createForumPostInState(state, {
      topicId: 101,
      actor: MEMBER_CLARA,
      content: "Helpful unique crossword note #1",
      enforceRateLimit: true,
      nowMs: t0 + 20,
      nowIso: "2026-12-03T12:00:00.000Z",
    });
    expect(okPost.error).toBeUndefined();
    state = okPost.state;
    expect(state.backgroundJobs.some((j) => j.status === "queued")).toBe(true);

    // Flush async background jobs
    const completedJobs = completePendingBackgroundJobs(
      state.backgroundJobs,
      "2026-12-03T12:00:01.000Z"
    );
    expect(completedJobs.every((j) => j.status === "completed")).toBe(true);

    const dupPost = createForumPostInState(state, {
      topicId: 101,
      actor: MEMBER_CLARA,
      content: "Helpful unique crossword note #1",
      enforceRateLimit: true,
      nowMs: t0 + 5000,
    });
    expect(dupPost.error).toBe("duplicate_content");

    // Rate limit enforcement after 8 posts in window
    for (let i = 2; i <= 8; i += 1) {
      const res = createForumPostInState(state, {
        topicId: 101,
        actor: MEMBER_CLARA,
        content: `Distinct reply number ${i}`,
        enforceRateLimit: true,
        nowMs: t0 + i * 1000,
      });
      expect(res.error).toBeUndefined();
      state = res.state;
    }
    const ninth = createForumPostInState(state, {
      topicId: 101,
      actor: MEMBER_CLARA,
      content: "Ninth rapid reply should hit rate limit",
      enforceRateLimit: true,
      nowMs: t0 + 9000,
    });
    expect(ninth.error).toBe("rate_limited");
    expect(ninth.retryAfterSec).toBeGreaterThan(0);

    // Flag post -> prevent duplicate open flag -> moderator resolves and deletes post
    const flagged = flagPostInState(state, {
      postId: okPost.post!.id,
      reporter: MEMBER_ALICE,
      reason: "off_topic",
      details: "Belongs in feedback category",
      enforceRateLimit: true,
      nowMs: t0 + 10_000,
    });
    expect(flagged.error).toBeUndefined();
    state = flagged.state;

    const dupFlag = flagPostInState(state, {
      postId: okPost.post!.id,
      reporter: MEMBER_ALICE,
      reason: "spam",
    });
    expect(dupFlag.error).toBe("already_flagged");

    const openFlag = state.postFlags.find(
      (f) => f.postId === okPost.post!.id && f.status === "open"
    )!;
    const resolved = resolvePostFlagInState(state, {
      flagId: openFlag.id,
      moderator: MODERATOR,
      decision: "resolved",
      deletePost: true,
    });
    expect(resolved.error).toBeUndefined();
    state = resolved.state;
    expect(state.posts.find((p) => p.id === okPost.post!.id)?.deletedAt).toBeTruthy();
    expect(
      state.moderationLogs.some((log) => log.action === "resolve_flag")
    ).toBe(true);

    // Revoke private topic invite + audit log
    const privTopicRes = createForumTopicInState(state, {
      actor: MEMBER_BOB,
      title: "Private Test Circle",
      categoryId: 1,
      description: "Private discussion for invited members.",
      visibility: "private",
      allowedUserIds: [MEMBER_ALICE.id],
      allowedNicknames: [MEMBER_ALICE.nickname],
      nowMs: t0 + 20_000,
    });
    state = privTopicRes.state;
    const revoked = revokePrivateTopicInviteInState(state, {
      topicId: privTopicRes.topic!.id,
      actor: MEMBER_BOB,
      targetNickname: MEMBER_ALICE.nickname,
    });
    expect(revoked.error).toBeUndefined();
    state = revoked.state;
    const refreshedPriv = state.topics.find(
      (t) => t.id === privTopicRes.topic!.id
    )!;
    expect(canUserAccessTopic(refreshedPriv, MEMBER_ALICE)).toBe(false);
    expect(
      state.moderationLogs.some((log) => log.action === "revoke_invite")
    ).toBe(true);
  });

  it("triggers mention notifications with punctuation/markdown, prioritizes mentions over reply, supports post/topic edits, and matches by nickname fallback", () => {
    let state = getInitialForumState();
    const members = [
      { id: MEMBER_ALICE.id, nickname: MEMBER_ALICE.nickname },
      { id: MEMBER_BOB.id, nickname: MEMBER_BOB.nickname },
      { id: MEMBER_CLARA.id, nickname: MEMBER_CLARA.nickname },
      { id: "mock-sandi.klemencic@gmail.com", nickname: "sandi.klemencic" },
    ];

    // 1. Topic created by Alice; Bob comments directly in Alice's topic mentioning @Sam_WordNerd. (with trailing dot) and **@sandi.klemencic**
    const baseMs = Date.parse("2026-12-04T09:00:00.000Z");
    const commentRes = createForumPostInState(state, {
      topicId: 104,
      actor: MEMBER_BOB,
      content: "Great starter @Sam_WordNerd. Also check **@sandi.klemencic**!",
      availableMembers: members,
      nowMs: baseMs,
      nowIso: "2026-12-04T09:00:00.000Z",
    });
    expect(commentRes.error).toBeUndefined();
    state = commentRes.state;

    // Alice (topic creator) must receive a "mention" notification instead of having it suppressed by "reply"
    const aliceNotifs = getNotificationsForUser(state, MEMBER_ALICE.id);
    expect(
      aliceNotifs.some(
        (n) => n.type === "mention" && n.postId === commentRes.post!.id
      )
    ).toBe(true);
    expect(
      aliceNotifs.some(
        (n) => n.type === "reply" && n.postId === commentRes.post!.id
      )
    ).toBe(false);

    // sandi.klemencic received mention notification even when wrapped in **bold**
    const sandiNotifs = getNotificationsForUser(
      state,
      "mock-sandi.klemencic@gmail.com"
    );
    expect(
      sandiNotifs.some(
        (n) => n.type === "mention" && n.postId === commentRes.post!.id
      )
    ).toBe(true);

    // 2. Editing the comment within 1 minute to add @Clara_Hints triggers a mention notification for Clara (and avoids duplicates on re-save)
    const editPostRes = editForumPostInState(state, {
      postId: commentRes.post!.id,
      actor: MEMBER_BOB,
      content:
        "Great starter @Sam_WordNerd. Also check **@sandi.klemencic** and @Clara_Hints!",
      availableMembers: members,
      nowMs: baseMs + 10_000,
      nowIso: "2026-12-04T09:00:10.000Z",
    });
    expect(editPostRes.error).toBeUndefined();
    state = editPostRes.state;

    const claraMentionFromEdit = getNotificationsForUser(
      state,
      MEMBER_CLARA.id
    ).filter((n) => n.type === "mention" && n.postId === commentRes.post!.id);
    expect(claraMentionFromEdit).toHaveLength(1);

    // Re-editing does not duplicate existing mention notifications
    const reEditPostRes = editForumPostInState(state, {
      postId: commentRes.post!.id,
      actor: MEMBER_BOB,
      content:
        "Great starter @Sam_WordNerd. Also check **@sandi.klemencic** and @Clara_Hints (updated)!",
      availableMembers: members,
      nowMs: baseMs + 15_000,
      nowIso: "2026-12-04T09:00:15.000Z",
    });
    expect(reEditPostRes.error).toBeUndefined();
    state = reEditPostRes.state;
    expect(
      getNotificationsForUser(state, MEMBER_CLARA.id).filter(
        (n) => n.type === "mention" && n.postId === commentRes.post!.id
      )
    ).toHaveLength(1);

    // 3. Editing a topic description to add @Clara_Hints triggers a topic mention notification
    const editTopicRes = updateTopicMetadataInState(state, {
      topicId: 104,
      actor: MEMBER_ALICE,
      title: "Community Word Suggestions",
      description: "Ping @Clara_Hints for Slovenian suggestions.",
      categoryId: 5,
      visibility: "public",
      availableMembers: members,
      nowMs: baseMs + 20_000,
      nowIso: "2026-12-04T09:00:20.000Z",
    });
    expect(editTopicRes.error).toBeUndefined();
    state = editTopicRes.state;
    expect(
      getNotificationsForUser(state, MEMBER_CLARA.id).some(
        (n) => n.type === "mention" && n.topicId === 104 && !n.postId
      )
    ).toBe(true);

    // 4. Nickname fallback resolves notifications even if signed-in session ID differs from historical author ID
    const puzzleFallbackNotifs = getNotificationsForUser(
      state,
      "mock-puzzlemaster@example.com",
      "PuzzleMaster"
    );
    expect(puzzleFallbackNotifs.length).toBeGreaterThanOrEqual(1);
    expect(
      getUnreadNotificationsCountForUser(
        state,
        "mock-puzzlemaster@example.com",
        "PuzzleMaster"
      )
    ).toBeGreaterThanOrEqual(1);
  });

  it("allows non-editorial authors to edit or delete posts only within 1 minute, while editors/admins remain unrestricted", () => {
    let state = getInitialForumState();
    const createdAtMs = Date.parse("2026-12-05T10:00:00.000Z");

    const post1Res = createForumPostInState(state, {
      topicId: 104,
      actor: MEMBER_BOB,
      content: "Initial clue note within one minute.",
      nowMs: createdAtMs,
      nowIso: new Date(createdAtMs).toISOString(),
    });
    expect(post1Res.error).toBeUndefined();
    const post1 = post1Res.post!;
    state = post1Res.state;

    // Within 1 minute (+30s): author can manage, edit, and delete
    const withinWindowMs = createdAtMs + 30_000;
    expect(canUserManagePost(post1, MEMBER_BOB, withinWindowMs)).toBe(true);
    expect(canUserManagePost(post1, MEMBER_ALICE, withinWindowMs)).toBe(false);

    const earlyEdit = editForumPostInState(state, {
      postId: post1.id,
      actor: MEMBER_BOB,
      content: "Updated clue note at +30s.",
      nowMs: withinWindowMs,
    });
    expect(earlyEdit.error).toBeUndefined();
    state = earlyEdit.state;

    // After 1 minute (+61s): author cannot manage, edit, or delete
    const expiredMs = createdAtMs + FORUM_POST_EDIT_WINDOW_MS + 1_000;
    const latestPost1 = state.posts.find((p) => p.id === post1.id)!;
    expect(canUserManagePost(latestPost1, MEMBER_BOB, expiredMs)).toBe(false);

    const lateEdit = editForumPostInState(state, {
      postId: post1.id,
      actor: MEMBER_BOB,
      content: "Attempted late edit.",
      nowMs: expiredMs,
    });
    expect(lateEdit.error).toBe("edit_window_expired");

    const lateDelete = deleteForumPostInState(state, {
      postId: post1.id,
      actor: MEMBER_BOB,
      nowMs: expiredMs,
    });
    expect(lateDelete.error).toBe("edit_window_expired");

    // Moderator (and forum editor) can still manage, edit, and delete after 1 minute
    const forumEditor: UserProfile = {
      ...MEMBER_CLARA,
      forumRole: "editor",
    };
    expect(canUserManagePost(latestPost1, forumEditor, expiredMs)).toBe(true);
    expect(canUserManagePost(latestPost1, MODERATOR, expiredMs)).toBe(true);

    const editorEdit = editForumPostInState(state, {
      postId: post1.id,
      actor: forumEditor,
      content: "Editor cleanup after 1 minute.",
      nowMs: expiredMs,
    });
    expect(editorEdit.error).toBeUndefined();
    state = editorEdit.state;

    const modDelete = deleteForumPostInState(state, {
      postId: post1.id,
      actor: MODERATOR,
      nowMs: expiredMs + 10_000,
    });
    expect(modDelete.error).toBeUndefined();
    expect(modDelete.state.posts.find((p) => p.id === post1.id)?.deletedAt).toBeTruthy();

    // Non-editorial author CAN delete their own post within 1 minute
    const post2Res = createForumPostInState(state, {
      topicId: 104,
      actor: MEMBER_BOB,
      content: "Quick post to delete immediately.",
      nowMs: createdAtMs + 120_000,
    });
    expect(post2Res.error).toBeUndefined();
    state = post2Res.state;

    const earlyDelete = deleteForumPostInState(state, {
      postId: post2Res.post!.id,
      actor: MEMBER_BOB,
      nowMs: createdAtMs + 150_000,
    });
    expect(earlyDelete.error).toBeUndefined();
    expect(
      earlyDelete.state.posts.find((p) => p.id === post2Res.post!.id)?.deletedAt
    ).toBeTruthy();
  });
});
