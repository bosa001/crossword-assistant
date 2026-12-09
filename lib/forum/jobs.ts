import type {
  ForumBackgroundJob,
  ForumBackgroundJobType,
  ForumBadgeId,
  ForumNotification,
  ForumPost,
  ForumReactionType,
  ForumTopic,
  ForumUserBadge,
  ForumUserStats,
} from "@/lib/types/domain";

export const FORUM_BADGE_DEFINITIONS: Array<{
  id: ForumBadgeId;
  thresholdLabel: string;
}> = [
  { id: "first_post", thresholdLabel: "1+ posts" },
  { id: "topic_starter", thresholdLabel: "1+ topics" },
  { id: "helpful_contributor", thresholdLabel: "2+ helpful reactions" },
  { id: "insightful_voice", thresholdLabel: "2+ insightful/celebrate reactions" },
  { id: "community_pillar", thresholdLabel: "50+ community points" },
];

const ALL_REACTION_TYPES: ForumReactionType[] = [
  "like",
  "helpful",
  "insightful",
  "celebrate",
];

function getPostReactionsForStats(
  post: ForumPost,
  type: ForumReactionType
): string[] {
  if (post.reactions && Array.isArray(post.reactions[type])) {
    return post.reactions[type]!;
  }
  if (type === "like") {
    return post.likedByUserIds;
  }
  return [];
}

/**
 * Recomputes `forum_user_stats` and awards any newly unlocked `forum_user_badges`
 * alongside `badge_awarded` dashboard notifications.
 */
export function computeUserStatsAndBadges(input: {
  topics: ForumTopic[];
  posts: ForumPost[];
  bookmarksByUser: Record<string, number[]>;
  existingBadges: ForumUserBadge[];
  existingNotifications: ForumNotification[];
  nowIso?: string;
}): {
  userStats: Record<string, ForumUserStats>;
  userBadges: ForumUserBadge[];
  newlyAwardedBadges: ForumUserBadge[];
  notifications: ForumNotification[];
} {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const topics = Array.isArray(input.topics) ? input.topics : [];
  const posts = Array.isArray(input.posts) ? input.posts : [];
  const bookmarksByUser =
    input.bookmarksByUser && typeof input.bookmarksByUser === "object"
      ? input.bookmarksByUser
      : {};
  const existingBadges = Array.isArray(input.existingBadges)
    ? input.existingBadges
    : [];
  const existingNotifications = Array.isArray(input.existingNotifications)
    ? input.existingNotifications
    : [];
  const statsMap = new Map<string, ForumUserStats>();

  const ensureUser = (userId: string, nickname: string): ForumUserStats => {
    const existing = statsMap.get(userId);
    if (existing) {
      if (nickname && !existing.userNickname) {
        existing.userNickname = nickname;
      }
      return existing;
    }
    const created: ForumUserStats = {
      userId,
      userNickname: nickname,
      topicsCount: 0,
      postsCount: 0,
      reactionsReceived: 0,
      helpfulReceived: 0,
      bookmarksReceived: 0,
      points: 0,
      updatedAt: nowIso,
    };
    statsMap.set(userId, created);
    return created;
  };

  // Count bookmarks per post
  const bookmarkCountByPost = new Map<number, number>();
  for (const postIds of Object.values(bookmarksByUser)) {
    if (!Array.isArray(postIds)) continue;
    for (const pid of postIds) {
      bookmarkCountByPost.set(pid, (bookmarkCountByPost.get(pid) ?? 0) + 1);
    }
  }

  for (const topic of topics) {
    if (topic.deletedAt) continue;
    const s = ensureUser(topic.createdById, topic.createdBy);
    s.topicsCount += 1;
  }

  const insightfulOrCelebrateByUser = new Map<string, number>();

  for (const post of posts) {
    if (post.deletedAt) continue;
    const s = ensureUser(post.createdById, post.createdBy);
    s.postsCount += 1;

    for (const rType of ALL_REACTION_TYPES) {
      const count = getPostReactionsForStats(post, rType).length;
      s.reactionsReceived += count;
      if (rType === "helpful") {
        s.helpfulReceived += count;
      }
      if (rType === "insightful" || rType === "celebrate") {
        insightfulOrCelebrateByUser.set(
          post.createdById,
          (insightfulOrCelebrateByUser.get(post.createdById) ?? 0) + count
        );
      }
    }

    s.bookmarksReceived += bookmarkCountByPost.get(post.id) ?? 0;
  }

  for (const s of statsMap.values()) {
    s.points =
      s.topicsCount * 10 +
      s.postsCount * 5 +
      s.reactionsReceived * 4 +
      s.helpfulReceived * 6 +
      s.bookmarksReceived * 5;
  }

  const existingKeys = new Set(
    existingBadges.map((b) => `${b.userId}:${b.badgeId}`)
  );
  const nextBadges = [...existingBadges];
  const newlyAwardedBadges: ForumUserBadge[] = [];
  const nextNotifications = [...existingNotifications];

  const maybeAward = (
    stats: ForumUserStats,
    badgeId: ForumBadgeId,
    condition: boolean
  ) => {
    if (!condition) return;
    const key = `${stats.userId}:${badgeId}`;
    if (existingKeys.has(key)) return;
    existingKeys.add(key);

    const badge: ForumUserBadge = {
      id: `badge-${stats.userId}-${badgeId}`,
      userId: stats.userId,
      userNickname: stats.userNickname,
      badgeId,
      awardedAt: nowIso,
    };
    nextBadges.push(badge);
    newlyAwardedBadges.push(badge);

    nextNotifications.unshift({
      id: `notif-badge-${stats.userId}-${badgeId}-${Date.parse(nowIso) || 0}`,
      recipientUserId: stats.userId,
      recipientNickname: stats.userNickname,
      type: "badge_awarded",
      badgeId,
      isRead: false,
      createdAt: nowIso,
    });
  };

  for (const stats of statsMap.values()) {
    maybeAward(stats, "first_post", stats.postsCount >= 1);
    maybeAward(stats, "topic_starter", stats.topicsCount >= 1);
    maybeAward(stats, "helpful_contributor", stats.helpfulReceived >= 2);
    maybeAward(
      stats,
      "insightful_voice",
      (insightfulOrCelebrateByUser.get(stats.userId) ?? 0) >= 2
    );
    maybeAward(stats, "community_pillar", stats.points >= 50);
  }

  const userStats: Record<string, ForumUserStats> = {};
  for (const [uid, stats] of statsMap.entries()) {
    userStats[uid] = stats;
  }

  return {
    userStats,
    userBadges: nextBadges,
    newlyAwardedBadges,
    notifications: nextNotifications.slice(0, 120),
  };
}

export function createBackgroundJob(
  type: ForumBackgroundJobType,
  payloadSummary: string,
  nowIso = new Date().toISOString()
): ForumBackgroundJob {
  const rand = Math.random().toString(36).slice(2, 7);
  return {
    id: `job-${type}-${Date.parse(nowIso) || 0}-${rand}`,
    type,
    status: "queued",
    payloadSummary,
    createdAt: nowIso,
  };
}

export function completePendingBackgroundJobs(
  jobs: ForumBackgroundJob[],
  nowIso = new Date().toISOString()
): ForumBackgroundJob[] {
  return jobs
    .map((job) =>
      job.status === "queued"
        ? { ...job, status: "completed" as const, completedAt: nowIso }
        : job
    )
    .slice(0, 40);
}

/**
 * Schedules a non-blocking microtask callback to finalize async background work
 * outside the immediate interaction call stack when running in the browser.
 */
export function scheduleAsyncBackgroundFlush(callback: () => void): void {
  if (typeof queueMicrotask === "function") {
    queueMicrotask(callback);
  } else {
    Promise.resolve().then(callback);
  }
}
