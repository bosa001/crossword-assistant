import { beforeEach, describe, expect, it } from "vitest";
import {
  createForumPostInState,
  deduplicatePostFlags,
  flagPostInState,
  getInitialForumState,
  mergeServerPostFlagsInState,
  resolvePostFlagInState,
} from "@/lib/forum/store";
import {
  addRuntimeServerForumReport,
  clearRuntimeServerForumReportsForTest,
  listRuntimeServerForumReports,
  resolveRuntimeServerForumReport,
  validateCreateForumReportPayload,
  validateResolveForumReportPayload,
} from "@/lib/forum/serverReports";
import type { ForumPostFlag, UserProfile } from "@/lib/types/domain";

const MEMBER: UserProfile = {
  id: "member-1",
  nickname: "WordSolver",
  email: "solver@example.com",
  defaultLanguageCode: "en",
  planTier: "free",
  dictionaryRole: "user",
  forumRole: "user",
  isSuperadmin: false,
};

const MODERATOR: UserProfile = {
  id: "mod-1",
  nickname: "ForumAdmin",
  email: "admin@example.com",
  defaultLanguageCode: "en",
  planTier: "paid",
  dictionaryRole: "user",
  forumRole: "admin",
  isSuperadmin: false,
};

describe("forum post reports review & moderation decisions", () => {
  beforeEach(() => {
    clearRuntimeServerForumReportsForTest();
  });

  it("supports resolve + delete, keep post, dismiss, reopen, and sanitized moderator notes", () => {
    let state = getInitialForumState();
    const createdPost = createForumPostInState(state, {
      topicId: 101,
      actor: MEMBER,
      content: "Suspicious promotional link inside reply",
      nowMs: 1_765_000_000_000,
    });
    expect(createdPost.error).toBeUndefined();
    state = createdPost.state;
    const postId = createdPost.post!.id;

    const flagged = flagPostInState(state, {
      postId,
      reporter: MEMBER,
      reason: "spam",
      details: "Looks like commercial spam",
      nowMs: 1_765_000_010_000,
    });
    expect(flagged.error).toBeUndefined();
    state = flagged.state;

    const flag = state.postFlags.find((f) => f.postId === postId)!;
    expect(flag.status).toBe("open");

    // Non-moderator cannot review reports
    const denied = resolvePostFlagInState(state, {
      flagId: flag.id,
      moderator: MEMBER,
      decision: "dismissed",
    });
    expect(denied.error).toBe("unauthorized");

    // Dismiss first, then reopen
    const dismissed = resolvePostFlagInState(state, {
      flagId: flag.id,
      moderator: MODERATOR,
      decision: "dismissed",
      resolutionNote: "Checked context <script>alert(1)</script> ok",
      nowIso: "2026-12-13T10:00:00.000Z",
    });
    expect(dismissed.error).toBeUndefined();
    state = dismissed.state;
    const dismissedFlag = state.postFlags.find((f) => f.id === flag.id)!;
    expect(dismissedFlag.status).toBe("dismissed");
    expect(dismissedFlag.resolvedByName).toBe("ForumAdmin");
    expect(dismissedFlag.resolutionNote).not.toContain("<script>");

    const reopened = resolvePostFlagInState(state, {
      flagId: flag.id,
      moderator: MODERATOR,
      decision: "open",
      resolutionNote: "Re-checking report",
      nowIso: "2026-12-13T10:05:00.000Z",
    });
    expect(reopened.error).toBeUndefined();
    state = reopened.state;
    const reopenedFlag = state.postFlags.find((f) => f.id === flag.id)!;
    expect(reopenedFlag.status).toBe("open");
    expect(reopenedFlag.resolvedById).toBeUndefined();
    expect(reopenedFlag.resolvedAt).toBeUndefined();

    // Resolve and remove post
    const topicBefore = state.topics.find((t) => t.id === 101)!;
    const resolvedDelete = resolvePostFlagInState(state, {
      flagId: flag.id,
      moderator: MODERATOR,
      decision: "resolved",
      deletePost: true,
      resolutionNote: "Removed spam post",
      nowIso: "2026-12-13T10:10:00.000Z",
    });
    expect(resolvedDelete.error).toBeUndefined();
    state = resolvedDelete.state;

    const finalFlag = state.postFlags.find((f) => f.id === flag.id)!;
    expect(finalFlag.status).toBe("resolved");
    expect(finalFlag.postDeletedByReport).toBe(true);
    expect(finalFlag.resolutionNote).toBe("Removed spam post");
    expect(state.posts.find((p) => p.id === postId)?.deletedAt).toBe(
      "2026-12-13T10:10:00.000Z"
    );
    expect(state.topics.find((t) => t.id === 101)!.postCount).toBe(
      topicBefore.postCount - 1
    );
  });

  it("merges cross-session server reports cleanly without duplicating or resurrecting closed reports", () => {
    const state = getInitialForumState();
    const firstFlag = state.postFlags[0];
    const resolvedLocal = resolvePostFlagInState(state, {
      flagId: firstFlag.id,
      moderator: MODERATOR,
      decision: "resolved",
      deletePost: false,
      nowIso: "2026-12-13T11:00:00.000Z",
    }).state;

    const serverReports: ForumPostFlag[] = [
      { ...firstFlag, status: "open" },
      {
        id: 8005,
        postId: 5004,
        topicId: 101,
        topicTitle: "General Crossword Discussion",
        postAuthorName: "Sam_WordNerd",
        postExcerpt: "Another reported post",
        reportedById: "user-other",
        reportedByName: "OtherMember",
        reason: "harassment",
        details: "Cross-session report",
        status: "open",
        createdAt: "2026-12-13T12:00:00.000Z",
      },
    ];

    const merged = mergeServerPostFlagsInState(resolvedLocal, serverReports);
    expect(merged.postFlags.find((f) => f.id === firstFlag.id)?.status).toBe(
      "resolved"
    );
    expect(merged.postFlags.some((f) => f.id === 8005)).toBe(true);
    expect(merged.postFlags.length).toBe(resolvedLocal.postFlags.length + 1);
  });

  it("validates server report payloads and prevents unsafe inputs or duplicate open reports", () => {
    const badCreate = validateCreateForumReportPayload({
      postId: 5004,
      topicId: 101,
      topicTitle: "<script>xss</script>",
      postAuthorName: "Sam",
      postExcerpt: "Hello",
      reason: "spam",
    });
    expect(badCreate.ok).toBe(false);

    const goodCreate = validateCreateForumReportPayload({
      postId: 5004,
      topicId: 101,
      topicTitle: "General Crossword Discussion",
      postAuthorName: "Sam_WordNerd",
      postExcerpt: "Post body text",
      reason: "off_topic",
      details: "Wrong forum section",
    });
    expect(goodCreate.ok).toBe(true);
    if (!goodCreate.ok) return;

    const added = addRuntimeServerForumReport(goodCreate.value, MEMBER);
    expect(added.report).toBeDefined();
    expect(added.report?.reportedById).toBe(MEMBER.id);

    const dup = addRuntimeServerForumReport(goodCreate.value, MEMBER);
    expect(dup.error).toBe("already_flagged");

    const list = listRuntimeServerForumReports();
    expect(list).toHaveLength(1);

    const badResolve = validateResolveForumReportPayload({
      flagId: added.report!.id,
      decision: "resolved",
      deletePost: false,
      resolutionNote: "<img src=x onerror=alert(1)>",
    });
    expect(badResolve.ok).toBe(false);

    const goodResolve = validateResolveForumReportPayload({
      flagId: added.report!.id,
      decision: "resolved",
      deletePost: true,
      resolutionNote: "Moved and removed",
    });
    expect(goodResolve.ok).toBe(true);
    if (!goodResolve.ok) return;

    const resolved = resolveRuntimeServerForumReport(
      goodResolve.value,
      MODERATOR
    );
    expect(resolved?.status).toBe("resolved");
    expect(resolved?.resolvedByName).toBe(MODERATOR.nickname);
    expect(resolved?.postDeletedByReport).toBe(true);
  });

  it("deduplicates local and server open reports across second boundaries and adopts canonical server ID", () => {
    const baseState = getInitialForumState();
    const localReport: ForumPostFlag = {
      id: 7003,
      postId: 5004,
      topicId: 101,
      topicTitle: "Tips for Advanced Filters",
      postAuthorName: "VocabPro",
      postExcerpt: "Sample post content",
      reportedById: MEMBER.id,
      reportedByName: MEMBER.nickname,
      reason: "harassment",
      details: "Duplicate test report",
      status: "open",
      createdAt: "2026-12-13T12:00:00.900Z",
    };

    const serverReport: ForumPostFlag = {
      ...localReport,
      id: 8001,
      createdAt: "2026-12-13T12:00:02.150Z",
    };

    const deduped = deduplicatePostFlags([
      localReport,
      serverReport,
      ...baseState.postFlags,
    ]);
    const matchingAfterDedupe = deduped.filter(
      (f) => f.postId === 5004 && f.reportedById === MEMBER.id
    );
    expect(matchingAfterDedupe).toHaveLength(1);
    expect(matchingAfterDedupe[0].id).toBe(8001);

    const stateWithLocal = {
      ...baseState,
      postFlags: [localReport, ...baseState.postFlags],
    };
    const merged = mergeServerPostFlagsInState(stateWithLocal, [serverReport]);
    const matchingAfterMerge = merged.postFlags.filter(
      (f) => f.postId === 5004 && f.reportedById === MEMBER.id
    );
    expect(matchingAfterMerge).toHaveLength(1);
    expect(matchingAfterMerge[0].id).toBe(8001);
  });
});
