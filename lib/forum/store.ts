import {
  buildDeletedUserLookup,
  isAuthorDeleted,
} from "@/lib/dashboard/store";
import {
  completePendingBackgroundJobs,
  computeUserStatsAndBadges,
  createBackgroundJob,
  scheduleAsyncBackgroundFlush,
} from "@/lib/forum/jobs";
import {
  checkForumRateLimit,
  detectForumSpam,
  recordForumRateAction,
  type ForumSpamReason,
} from "@/lib/forum/rate-limit";
import {
  REACTION_TYPES,
  defaultForumSearchEngine,
  getTotalReactionsForPost,
} from "@/lib/forum/search";
import {
  MOCK_FORUM_CATEGORIES,
  MOCK_FORUM_DEFAULT_BOOKMARKS,
  MOCK_FORUM_DEFAULT_FAVORITES,
  MOCK_FORUM_DEFAULT_FLAGS,
  MOCK_FORUM_DEFAULT_NOTIFICATIONS,
  MOCK_FORUM_MODERATION_LOGS,
  MOCK_FORUM_POSTS,
  MOCK_FORUM_TOPICS,
  MOCK_MANAGED_USERS,
} from "@/lib/mocks/data";
import {
  safeJsonParse,
  sanitizePlainOutput,
  validateCategoryInput,
  validateForumCommentInput,
  validateForumTopicInput,
} from "@/lib/security/validation";
import type {
  ForumBackgroundJob,
  ForumCategory,
  ForumModerationAction,
  ForumModerationLogEntry,
  ForumNotification,
  ForumPost,
  ForumPostFlag,
  ForumPostFlagReason,
  ForumPostSort,
  ForumReactionType,
  ForumSearchFilters,
  ForumSearchHit,
  ForumTopic,
  ForumTopicSort,
  ForumTopicVisibility,
  ForumUserBadge,
  ForumUserStats,
  ManagedUserRecord,
  RecentForumPost,
  UserGroup,
  UserProfile,
} from "@/lib/types/domain";

export const FORUM_STORAGE_KEY = "ca-mock-forum-v1";
export const FORUM_UPDATED_EVENT = "ca-forum-updated";

export interface ForumStoreState {
  categories: ForumCategory[];
  topics: ForumTopic[];
  posts: ForumPost[];
  favoritesByUser: Record<string, number[]>;
  bookmarksByUser: Record<string, number[]>;
  moderationLogs: ForumModerationLogEntry[];
  notifications: ForumNotification[];
  userBadges: ForumUserBadge[];
  userStats: Record<string, ForumUserStats>;
  postFlags: ForumPostFlag[];
  backgroundJobs: ForumBackgroundJob[];
}

function hydrateGamification(
  topics: ForumTopic[],
  posts: ForumPost[],
  bookmarksByUser: Record<string, number[]>,
  existingBadges: ForumUserBadge[],
  existingNotifications: ForumNotification[]
) {
  return computeUserStatsAndBadges({
    topics,
    posts,
    bookmarksByUser,
    existingBadges,
    existingNotifications,
    nowIso: "2026-12-02T12:00:00.000Z",
  });
}

export function getInitialForumState(): ForumStoreState {
  const defaultFavorites = Array.isArray(MOCK_FORUM_DEFAULT_FAVORITES)
    ? MOCK_FORUM_DEFAULT_FAVORITES
    : [];
  const favoritesByUser = {
    "mock-user-1": [...defaultFavorites],
  };
  const bookmarksByUser: Record<string, number[]> = {
    ...(MOCK_FORUM_DEFAULT_BOOKMARKS ?? {}),
  };
  const topics = Array.isArray(MOCK_FORUM_TOPICS) ? MOCK_FORUM_TOPICS : [];
  const posts = Array.isArray(MOCK_FORUM_POSTS) ? MOCK_FORUM_POSTS : [];
  const defaultNotifications = Array.isArray(MOCK_FORUM_DEFAULT_NOTIFICATIONS)
    ? MOCK_FORUM_DEFAULT_NOTIFICATIONS
    : [];
  const gamification = hydrateGamification(
    topics,
    posts,
    bookmarksByUser,
    [],
    defaultNotifications
  );
  // Keep initial seeded notifications clean (seed notifications + any initial badges)
  return {
    categories: Array.isArray(MOCK_FORUM_CATEGORIES)
      ? MOCK_FORUM_CATEGORIES
      : [],
    topics,
    posts,
    favoritesByUser,
    bookmarksByUser,
    moderationLogs: Array.isArray(MOCK_FORUM_MODERATION_LOGS)
      ? MOCK_FORUM_MODERATION_LOGS
      : [],
    notifications: gamification.notifications,
    userBadges: gamification.userBadges,
    userStats: gamification.userStats,
    postFlags: Array.isArray(MOCK_FORUM_DEFAULT_FLAGS)
      ? [...MOCK_FORUM_DEFAULT_FLAGS]
      : [],
    backgroundJobs: [],
  };
}

export function isForumModerator(user: UserProfile | null): boolean {
  return Boolean(
    user &&
      (user.forumRole === "editor" ||
        user.forumRole === "admin" ||
        user.isSuperadmin)
  );
}

export function isTopicCreator(
  topic: ForumTopic,
  user: UserProfile | null
): boolean {
  if (!user) return false;
  return (
    topic.createdById === user.id ||
    topic.createdBy.trim().toLowerCase() === user.nickname.trim().toLowerCase()
  );
}

export const FORUM_POST_EDIT_WINDOW_MS = 60_000;

export function isWithinPostEditWindow(
  post: Pick<ForumPost, "createdAt">,
  nowMs = Date.now()
): boolean {
  const createdMs = Date.parse(post.createdAt);
  if (!Number.isFinite(createdMs)) return false;
  return nowMs >= createdMs - 5_000 && nowMs - createdMs <= FORUM_POST_EDIT_WINDOW_MS;
}

export function canUserManagePost(
  post: Pick<ForumPost, "createdById" | "createdBy" | "createdAt" | "deletedAt">,
  user: UserProfile | null,
  nowMs = Date.now()
): boolean {
  if (!user || post.deletedAt) return false;
  if (isForumModerator(user)) return true;
  const isAuthor =
    user.id === post.createdById ||
    user.nickname.trim().toLowerCase() === post.createdBy.trim().toLowerCase();
  if (!isAuthor) return false;
  return isWithinPostEditWindow(post, nowMs);
}

export function canUserManageTopic(
  topic: ForumTopic,
  user: UserProfile | null
): boolean {
  return isForumModerator(user) || isTopicCreator(topic, user);
}

export function canUserAccessTopic(
  topic: ForumTopic,
  user: UserProfile | null,
  userGroups: UserGroup[] = []
): boolean {
  if (topic.deletedAt) return false;
  if (topic.visibility !== "private") return true;
  if (!user) return false;

  const userNick = user.nickname.trim().toLowerCase();
  if (
    topic.createdById === user.id ||
    topic.createdBy.trim().toLowerCase() === userNick
  ) {
    return true;
  }

  if (topic.allowedUserIds?.includes(user.id)) {
    return true;
  }

  if (
    topic.allowedNicknames?.some(
      (nick) => nick.trim().toLowerCase() === userNick
    )
  ) {
    return true;
  }

  if (topic.allowedGroupIds?.length && userGroups.length > 0) {
    const matched = userGroups.some(
      (group) =>
        topic.allowedGroupIds!.includes(group.id) &&
        (group.memberUserIds.includes(user.id) ||
          group.memberNicknames.some(
            (nick) => nick.trim().toLowerCase() === userNick
          ))
    );
    if (matched) return true;
  }

  return false;
}

export interface ForumMemberOption {
  id?: string;
  nickname: string;
}

export function getSelectableForumMembers(
  state: ForumStoreState,
  managedUsers: ManagedUserRecord[] = MOCK_MANAGED_USERS,
  excludeUser?: UserProfile | null
): ForumMemberOption[] {
  const deletedLookup = buildDeletedUserLookup(managedUsers);
  const byLowerNick = new Map<string, ForumMemberOption>();

  const register = (nickname: string, id?: string) => {
    const clean = nickname.trim();
    if (!clean) return;
    if (isAuthorDeleted(deletedLookup, id, clean)) return;
    const key = clean.toLowerCase();
    const existing = byLowerNick.get(key);
    if (!existing) {
      byLowerNick.set(key, { id, nickname: clean });
    } else if (!existing.id && id) {
      byLowerNick.set(key, { id, nickname: existing.nickname });
    }
  };

  for (const u of managedUsers) {
    if (u.deletedAt) continue;
    register(u.nickname, u.id);
  }
  for (const topic of state.topics) {
    register(topic.createdBy, topic.createdById);
  }
  for (const post of state.posts) {
    register(post.createdBy, post.createdById);
  }

  const excludeLower = excludeUser?.nickname.trim().toLowerCase();
  return Array.from(byLowerNick.values())
    .filter((item) =>
      excludeLower ? item.nickname.toLowerCase() !== excludeLower : true
    )
    .sort((a, b) => a.nickname.localeCompare(b.nickname));
}

export function removeUserFromPrivateTopicsInState(
  state: ForumStoreState,
  target: { id?: string; nickname: string }
): { state: ForumStoreState; changed: boolean } {
  const targetId = target.id?.trim();
  const targetNickLower = target.nickname.trim().toLowerCase();
  let changed = false;

  const nextTopics = state.topics.map((topic) => {
    if (topic.visibility !== "private") return topic;

    const prevIds = topic.allowedUserIds ?? [];
    const prevNicks = topic.allowedNicknames ?? [];
    const nextIds = targetId
      ? prevIds.filter((uid) => uid !== targetId)
      : prevIds;
    const nextNicks = targetNickLower
      ? prevNicks.filter(
          (nick) => nick.trim().toLowerCase() !== targetNickLower
        )
      : prevNicks;

    if (nextIds.length !== prevIds.length || nextNicks.length !== prevNicks.length) {
      changed = true;
      return {
        ...topic,
        allowedUserIds: nextIds,
        allowedNicknames: nextNicks,
      };
    }
    return topic;
  });

  if (!changed) return { state, changed: false };
  return {
    state: {
      ...state,
      topics: nextTopics,
    },
    changed: true,
  };
}

export function getForumCategories(): ForumCategory[] {
  return MOCK_FORUM_CATEGORIES;
}

export function slugifyCategory(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function normalizeForumCategory(cat: ForumCategory): ForumCategory {
  const cleanLang =
    typeof cat.languageCode === "string" && cat.languageCode.trim()
      ? cat.languageCode.trim().toLowerCase()
      : "en";
  return {
    ...cat,
    languageCode: cleanLang,
    ...(typeof cat.sortOrder === "number" && Number.isFinite(cat.sortOrder)
      ? { sortOrder: Math.round(cat.sortOrder) }
      : {}),
  };
}

export function syncForumCategoriesInState(
  state: ForumStoreState,
  nextCategories: ForumCategory[]
): ForumStoreState {
  if (!Array.isArray(nextCategories) || nextCategories.length === 0) {
    return state;
  }
  const normalized = nextCategories.map(normalizeForumCategory);
  if (normalized.length === state.categories.length) {
    const identical = normalized.every((cat, idx) => {
      const prev = state.categories[idx];
      if (!prev) return false;
      return (
        prev.id === cat.id &&
        prev.slug === cat.slug &&
        (prev.languageCode || "en").toLowerCase() === cat.languageCode &&
        prev.nameEn === cat.nameEn &&
        prev.nameSl === cat.nameSl &&
        prev.descriptionEn === cat.descriptionEn &&
        prev.descriptionSl === cat.descriptionSl &&
        (prev.sortOrder ?? undefined) === (cat.sortOrder ?? undefined)
      );
    });
    if (identical) return state;
  }
  return {
    ...state,
    categories: normalized,
  };
}

export function upsertForumCategoryInState(
  state: ForumStoreState,
  input: {
    id?: number;
    slug: string;
    languageCode?: string;
    nameEn: string;
    nameSl: string;
    descriptionEn: string;
    descriptionSl: string;
    sortOrder?: number;
  }
): {
  state: ForumStoreState;
  error?:
    | "invalid_fields"
    | "invalid_language"
    | "too_long"
    | "unsafe_input"
    | "invalid_slug"
    | "duplicate_slug";
} {
  const check = validateCategoryInput(
    {
      slug: input.slug,
      languageCode: input.languageCode,
      nameEn: input.nameEn,
      nameSl: input.nameSl,
      descriptionEn: input.descriptionEn,
      descriptionSl: input.descriptionSl,
    },
    "forum-categories"
  );
  if (!check.ok) {
    if (check.errorCode === "unsafe_input") {
      return { state, error: "unsafe_input" };
    }
    if (check.errorCode === "too_long") {
      return { state, error: "too_long" };
    }
    if (check.errorCode === "invalid_language") {
      return { state, error: "invalid_language" };
    }
    return { state, error: "invalid_fields" };
  }

  const cleanLanguageCode = check.value.languageCode;
  const cleanNameEn = check.value.nameEn;
  const cleanNameSl = check.value.nameSl;
  const cleanDescEn = check.value.descriptionEn;
  const cleanDescSl = check.value.descriptionSl;
  const cleanSlug = slugifyCategory(check.value.slug || cleanNameEn);

  if (!cleanSlug) {
    return { state, error: "invalid_slug" };
  }

  const duplicate = state.categories.find(
    (c) =>
      c.slug.toLowerCase() === cleanSlug &&
      (c.languageCode || "en").trim().toLowerCase() === cleanLanguageCode &&
      c.id !== input.id
  );
  if (duplicate) {
    return { state, error: "duplicate_slug" };
  }

  const cleanSortOrder =
    typeof input.sortOrder === "number" && Number.isFinite(input.sortOrder)
      ? Math.round(input.sortOrder)
      : undefined;

  if (input.id !== undefined) {
    return {
      state: {
        ...state,
        categories: state.categories.map((c) =>
          c.id === input.id
            ? {
                ...c,
                slug: cleanSlug,
                languageCode: cleanLanguageCode,
                nameEn: cleanNameEn,
                nameSl: cleanNameSl,
                descriptionEn: cleanDescEn,
                descriptionSl: cleanDescSl,
                ...(cleanSortOrder !== undefined
                  ? { sortOrder: cleanSortOrder }
                  : {}),
              }
            : c
        ),
      },
    };
  }

  const nextId =
    state.categories.reduce((max, c) => Math.max(max, c.id), 0) + 1;

  return {
    state: {
      ...state,
      categories: [
        ...state.categories,
        {
          id: nextId,
          slug: cleanSlug,
          languageCode: cleanLanguageCode,
          nameEn: cleanNameEn,
          nameSl: cleanNameSl,
          descriptionEn: cleanDescEn,
          descriptionSl: cleanDescSl,
          sortOrder: cleanSortOrder ?? nextId,
        },
      ],
    },
  };
}

export function deleteForumCategoryInState(
  state: ForumStoreState,
  categoryId: number
): { state: ForumStoreState; error?: "in_use" | "last_category" } {
  if (state.categories.length <= 1) {
    return { state, error: "last_category" };
  }
  const hasTopics = state.topics.some(
    (t) => !t.deletedAt && t.categoryId === categoryId
  );
  if (hasTopics) {
    return { state, error: "in_use" };
  }
  return {
    state: {
      ...state,
      categories: state.categories.filter((c) => c.id !== categoryId),
    },
  };
}

export function searchForumTopicsWithEngine(
  state: ForumStoreState,
  filters: ForumSearchFilters,
  options: {
    user?: UserProfile | null;
    userGroups?: UserGroup[];
  } = {}
): ForumSearchHit[] {
  const result = defaultForumSearchEngine.search(filters, {
    topics: state.topics,
    posts: state.posts,
    categories: state.categories,
    bookmarksByUser: state.bookmarksByUser,
    user: options.user ?? null,
    userGroups: options.userGroups ?? [],
    canAccessTopic: canUserAccessTopic,
  });
  return Array.isArray(result) ? result : [];
}

export function filterAndSortTopics(
  topics: ForumTopic[],
  posts: ForumPost[],
  options: {
    categoryId?: number | "all";
    languageCode?: string | "all";
    categories?: ForumCategory[];
    query?: string;
    author?: string;
    dateFrom?: string;
    dateTo?: string;
    sort?: ForumTopicSort;
    user?: UserProfile | null;
    userGroups?: UserGroup[];
    bookmarksByUser?: Record<string, number[]>;
    bookmarkedOnly?: boolean;
  }
): ForumTopic[] {
  const hits = defaultForumSearchEngine.search(
    {
      categoryId: options.categoryId ?? "all",
      languageCode: options.languageCode ?? "all",
      query: options.query ?? "",
      author: options.author ?? "",
      dateFrom: options.dateFrom ?? "",
      dateTo: options.dateTo ?? "",
      sort: options.sort ?? "newest",
      bookmarkedOnly: options.bookmarkedOnly ?? false,
    },
    {
      topics,
      posts,
      categories: options.categories,
      bookmarksByUser: options.bookmarksByUser,
      user: options.user ?? null,
      userGroups: options.userGroups ?? [],
      canAccessTopic: canUserAccessTopic,
    }
  );
  return Array.isArray(hits) ? hits.map((h) => h.topic) : [];
}

export function sortTopicPosts(
  posts: ForumPost[],
  topicId: number,
  sort: ForumPostSort
): ForumPost[] {
  const active = posts.filter((p) => p.topicId === topicId && !p.deletedAt);
  return [...active].sort((a, b) => {
    if (sort === "oldest") {
      return a.createdAt.localeCompare(b.createdAt);
    }
    if (sort === "most_liked") {
      const diff =
        getTotalReactionsForPost(b) - getTotalReactionsForPost(a);
      if (diff !== 0) return diff;
      return a.createdAt.localeCompare(b.createdAt);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export const DEFAULT_FORUM_NOW_MS = Date.parse("2026-12-02T12:00:00.000Z");

export function formatRelativeTimePair(
  iso: string,
  nowMs = DEFAULT_FORUM_NOW_MS
): { en: string; sl: string } {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return { en: "recently", sl: "nedavno" };
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return { en: "just now", sl: "pravkar" };
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return { en: `${mins}m ago`, sl: `pred ${mins} min` };
  const hours = Math.floor(mins / 60);
  if (hours < 24) return { en: `${hours}h ago`, sl: `pred ${hours} u` };
  const days = Math.floor(hours / 24);
  if (days < 30) return { en: `${days}d ago`, sl: `pred ${days} d` };
  const months = Math.floor(days / 30);
  return { en: `${months}mo ago`, sl: `pred ${months} mes.` };
}

export function getInitials(name: string): string {
  const parts = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "U";
}

export function getRecentForumPostsFromStore(
  topics: ForumTopic[],
  posts: ForumPost[],
  limit = 5,
  nowMs = DEFAULT_FORUM_NOW_MS,
  user: UserProfile | null = null
): RecentForumPost[] {
  const topicById = new Map<number, ForumTopic>();
  for (const t of topics) {
    if (canUserAccessTopic(t, user)) topicById.set(t.id, t);
  }

  const activePosts = posts
    .filter((p) => !p.deletedAt && topicById.has(p.topicId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return activePosts.slice(0, limit).map((post) => {
    const topic = topicById.get(post.topicId)!;
    const rel = formatRelativeTimePair(post.createdAt, nowMs);
    return {
      id: post.id,
      topicId: topic.id,
      topicTitle: topic.title,
      authorId: post.createdById,
      authorName: post.createdBy,
      authorInitials: getInitials(post.createdBy),
      timeAgoEn: rel.en,
      timeAgoSl: rel.sl,
      excerpt: post.content
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt) => (alt ? `[${alt}]` : ""))
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/[*_`]/g, ""),
    };
  });
}

export function getUserFavoriteTopicIds(
  state: ForumStoreState,
  userId: string | undefined
): number[] {
  if (!userId) return [];
  return state.favoritesByUser[userId] ?? [];
}

export function toggleTopicFavoriteInState(
  state: ForumStoreState,
  userId: string,
  topicId: number
): ForumStoreState {
  const current = state.favoritesByUser[userId] ?? [];
  const exists = current.includes(topicId);
  const nextIds = exists
    ? current.filter((id) => id !== topicId)
    : [topicId, ...current];

  return {
    ...state,
    favoritesByUser: {
      ...state.favoritesByUser,
      [userId]: nextIds,
    },
  };
}

export function getPostReactionUsers(
  post: ForumPost,
  reactionType: ForumReactionType
): string[] {
  if (post.reactions && Array.isArray(post.reactions[reactionType])) {
    return post.reactions[reactionType]!;
  }
  if (reactionType === "like") {
    return post.likedByUserIds;
  }
  return [];
}

export function getPostReactionCounts(
  post: ForumPost
): Record<ForumReactionType, number> {
  return {
    like: getPostReactionUsers(post, "like").length,
    helpful: getPostReactionUsers(post, "helpful").length,
    insightful: getPostReactionUsers(post, "insightful").length,
    celebrate: getPostReactionUsers(post, "celebrate").length,
  };
}

export function togglePostReactionInState(
  state: ForumStoreState,
  userId: string,
  postId: number,
  reactionType: ForumReactionType,
  options: { enforceRateLimit?: boolean; nowMs?: number; nowIso?: string } = {}
): {
  state: ForumStoreState;
  error?: "rate_limited";
  retryAfterSec?: number;
} {
  if (options.enforceRateLimit) {
    const rate = checkForumRateLimit(userId, "toggle_reaction", options.nowMs);
    if (!rate.allowed) {
      return { state, error: "rate_limited", retryAfterSec: rate.retryAfterSec };
    }
    recordForumRateAction(userId, "toggle_reaction", options.nowMs);
  }

  const nowIso = options.nowIso ?? new Date().toISOString();

  const nextPosts = state.posts.map((post) => {
    if (post.id !== postId) return post;
    const baseReactions: Record<ForumReactionType, string[]> = {
      like: [...getPostReactionUsers(post, "like")],
      helpful: [...getPostReactionUsers(post, "helpful")],
      insightful: [...getPostReactionUsers(post, "insightful")],
      celebrate: [...getPostReactionUsers(post, "celebrate")],
    };
    const current = baseReactions[reactionType];
    const hasReacted = current.includes(userId);
    baseReactions[reactionType] = hasReacted
      ? current.filter((id) => id !== userId)
      : [...current, userId];

    return {
      ...post,
      likedByUserIds: baseReactions.like,
      reactions: baseReactions,
    };
  });

  const gamification = computeUserStatsAndBadges({
    topics: state.topics,
    posts: nextPosts,
    bookmarksByUser: state.bookmarksByUser,
    existingBadges: state.userBadges,
    existingNotifications: state.notifications,
    nowIso,
  });

  return {
    state: {
      ...state,
      posts: nextPosts,
      userStats: gamification.userStats,
      userBadges: gamification.userBadges,
      notifications: gamification.notifications,
      backgroundJobs: [
        createBackgroundJob(
          "recompute_gamification",
          `reaction:${reactionType}:post:${postId}`,
          nowIso
        ),
        ...state.backgroundJobs,
      ].slice(0, 40),
    },
  };
}

export function togglePostLikeInState(
  state: ForumStoreState,
  userId: string,
  postId: number
): ForumStoreState {
  return togglePostReactionInState(state, userId, postId, "like").state;
}

export function getUserBookmarkedPostIds(
  state: ForumStoreState,
  userId: string | undefined
): number[] {
  if (!userId) return [];
  return state.bookmarksByUser[userId] ?? [];
}

export function togglePostBookmarkInState(
  state: ForumStoreState,
  userId: string,
  postId: number,
  nowIso = new Date().toISOString()
): ForumStoreState {
  const current = state.bookmarksByUser[userId] ?? [];
  const exists = current.includes(postId);
  const nextIds = exists
    ? current.filter((id) => id !== postId)
    : [postId, ...current];

  const nextBookmarks = {
    ...state.bookmarksByUser,
    [userId]: nextIds,
  };

  const gamification = computeUserStatsAndBadges({
    topics: state.topics,
    posts: state.posts,
    bookmarksByUser: nextBookmarks,
    existingBadges: state.userBadges,
    existingNotifications: state.notifications,
    nowIso,
  });

  return {
    ...state,
    bookmarksByUser: nextBookmarks,
    userStats: gamification.userStats,
    userBadges: gamification.userBadges,
    notifications: gamification.notifications,
  };
}

export function getBookmarkedPostsForUser(
  state: ForumStoreState,
  user: UserProfile | null,
  userGroups: UserGroup[] = []
): Array<{ post: ForumPost; topic: ForumTopic }> {
  if (!user) return [];
  const postIds = getUserBookmarkedPostIds(state, user.id);
  const topicById = new Map<number, ForumTopic>();
  for (const t of state.topics) {
    if (canUserAccessTopic(t, user, userGroups)) {
      topicById.set(t.id, t);
    }
  }
  const postById = new Map<number, ForumPost>();
  for (const p of state.posts) {
    if (!p.deletedAt) postById.set(p.id, p);
  }

  const items: Array<{ post: ForumPost; topic: ForumTopic }> = [];
  for (const pid of postIds) {
    const post = postById.get(pid);
    if (!post) continue;
    const topic = topicById.get(post.topicId);
    if (!topic) continue;
    items.push({ post, topic });
  }
  return items;
}

export function extractMentionedMembers(
  content: string,
  members: ForumMemberOption[],
  excludeUserId?: string,
  excludeNickname?: string
): ForumMemberOption[] {
  const excludedNickLower = excludeNickname?.trim().toLowerCase();
  const byLower = new Map<string, ForumMemberOption>();
  for (const m of members) {
    const nickLower = m.nickname.trim().toLowerCase();
    if (!nickLower) continue;
    if (excludeUserId && m.id === excludeUserId) continue;
    if (excludedNickLower && nickLower === excludedNickLower) continue;
    byLower.set(nickLower, m);
  }

  const found = new Map<string, ForumMemberOption>();
  const regex = /(?:^|(?<![\p{L}\p{N}_.-]))@([\p{L}\p{N}_.-]{1,40})/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const rawLower = match[1].toLowerCase();
    const trimmedLower = rawLower.replace(/[.-]+$/g, "");
    const candidate =
      byLower.get(rawLower) ??
      (trimmedLower ? byLower.get(trimmedLower) : undefined);
    if (candidate) {
      found.set(candidate.nickname.trim().toLowerCase(), candidate);
    }
  }
  return Array.from(found.values());
}

function buildExcerpt(content: string): string {
  return sanitizePlainOutput(
    content
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt) => (alt ? `[${alt}]` : ""))
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*_`]/g, ""),
    160
  );
}

export function createForumTopicInState(
  state: ForumStoreState,
  input: {
    actor: UserProfile;
    title: string;
    categoryId: number;
    description: string;
    visibility: ForumTopicVisibility;
    allowedUserIds?: string[];
    allowedNicknames?: string[];
    allowedGroupIds?: string[];
    allowedGroupNames?: string[];
    availableMembers?: ForumMemberOption[];
    userGroups?: UserGroup[];
    enforceRateLimit?: boolean;
    nowMs?: number;
    nowIso?: string;
  }
): {
  state: ForumStoreState;
  topic?: ForumTopic;
  error?:
    | "invalid_fields"
    | "too_long"
    | "unsafe_input"
    | "rate_limited"
    | ForumSpamReason;
  retryAfterSec?: number;
} {
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = input.nowIso ?? new Date(nowMs).toISOString();

  const validation = validateForumTopicInput(
    { title: input.title, description: input.description },
    "forum-topic-create"
  );
  if (!validation.ok) {
    if (validation.errorCode === "unsafe_input") {
      return { state, error: "unsafe_input" };
    }
    if (validation.errorCode === "too_long") {
      return { state, error: "too_long" };
    }
    return { state, error: "invalid_fields" };
  }

  const spamCheck = detectForumSpam({
    content: `${validation.value.title} ${validation.value.description}`,
    userId: input.actor.id,
    nowMs,
  });
  if (!spamCheck.ok) {
    return { state, error: spamCheck.reason };
  }

  if (input.enforceRateLimit) {
    const rate = checkForumRateLimit(input.actor.id, "create_topic", nowMs);
    if (!rate.allowed) {
      return { state, error: "rate_limited", retryAfterSec: rate.retryAfterSec };
    }
    recordForumRateAction(input.actor.id, "create_topic", nowMs);
  }

  const nextId = Math.max(0, ...state.topics.map((topic) => topic.id)) + 1;
  const createdTopic: ForumTopic = {
    id: nextId,
    categoryId: input.categoryId,
    title: validation.value.title,
    description: validation.value.description,
    createdBy: input.actor.nickname,
    createdById: input.actor.id,
    visibility: input.visibility,
    allowedUserIds:
      input.visibility === "private" ? input.allowedUserIds : undefined,
    allowedNicknames:
      input.visibility === "private" ? input.allowedNicknames : undefined,
    allowedGroupIds:
      input.visibility === "private" && input.allowedGroupIds?.length
        ? input.allowedGroupIds
        : undefined,
    allowedGroupNames:
      input.visibility === "private" && input.allowedGroupNames?.length
        ? input.allowedGroupNames
        : undefined,
    isPinned: false,
    isLocked: false,
    postCount: 0,
    lastPostAt: nowIso,
    createdAt: nowIso,
  };

  const nextTopics = [createdTopic, ...state.topics];
  const nextNotifications = [...state.notifications];

  // Generate private_invite notifications
  if (input.visibility === "private") {
    const invitedIds = input.allowedUserIds ?? [];
    const invitedNicks = input.allowedNicknames ?? [];
    const seenRecipients = new Set<string>([input.actor.id]);

    for (let i = 0; i < invitedNicks.length; i += 1) {
      const nick = invitedNicks[i];
      const uid =
        invitedIds[i] ??
        input.availableMembers?.find(
          (m) => m.nickname.toLowerCase() === nick.toLowerCase()
        )?.id;
      if (!uid || seenRecipients.has(uid)) continue;
      seenRecipients.add(uid);
      nextNotifications.unshift({
        id: `notif-invite-${nextId}-${uid}-${nowMs}`,
        recipientUserId: uid,
        recipientNickname: nick,
        type: "private_invite",
        actorId: input.actor.id,
        actorName: input.actor.nickname,
        topicId: createdTopic.id,
        topicTitle: createdTopic.title,
        excerpt: buildExcerpt(createdTopic.description),
        isRead: false,
        createdAt: nowIso,
      });
    }
  }

  // Generate mention notifications from topic title & description
  const members = input.availableMembers ?? getSelectableForumMembers(state);
  const mentioned = extractMentionedMembers(
    `${validation.value.title}\n${validation.value.description}`,
    members,
    input.actor.id,
    input.actor.nickname
  );
  for (const target of mentioned) {
    if (!target.id) continue;
    const pseudoUser: UserProfile = {
      id: target.id,
      nickname: target.nickname,
      email: "",
      defaultLanguageCode: "en",
      planTier: "free",
      dictionaryRole: "user",
      forumRole: "user",
      isSuperadmin: false,
    };
    if (!canUserAccessTopic(createdTopic, pseudoUser, input.userGroups ?? [])) {
      continue;
    }
    nextNotifications.unshift({
      id: `notif-mention-topic-${nextId}-${target.id}-${nowMs}`,
      recipientUserId: target.id,
      recipientNickname: target.nickname,
      type: "mention",
      actorId: input.actor.id,
      actorName: input.actor.nickname,
      topicId: createdTopic.id,
      topicTitle: createdTopic.title,
      excerpt: buildExcerpt(createdTopic.description),
      isRead: false,
      createdAt: nowIso,
    });
  }

  const gamification = computeUserStatsAndBadges({
    topics: nextTopics,
    posts: state.posts,
    bookmarksByUser: state.bookmarksByUser,
    existingBadges: state.userBadges,
    existingNotifications: nextNotifications,
    nowIso,
  });

  return {
    topic: createdTopic,
    state: {
      ...state,
      topics: nextTopics,
      userStats: gamification.userStats,
      userBadges: gamification.userBadges,
      notifications: gamification.notifications,
      backgroundJobs: [
        createBackgroundJob(
          "sync_search_index",
          `topic:${createdTopic.id}`,
          nowIso
        ),
        createBackgroundJob(
          "dispatch_notifications",
          `topic:${createdTopic.id}`,
          nowIso
        ),
        ...state.backgroundJobs,
      ].slice(0, 40),
    },
  };
}

export function createForumPostInState(
  state: ForumStoreState,
  input: {
    topicId: number;
    actor: UserProfile;
    content: string;
    replyToPostId?: number;
    availableMembers?: ForumMemberOption[];
    userGroups?: UserGroup[];
    enforceRateLimit?: boolean;
    nowMs?: number;
    nowIso?: string;
  }
): {
  state: ForumStoreState;
  post?: ForumPost;
  error?:
    | "not_found"
    | "locked"
    | "unauthorized"
    | "required"
    | "too_long"
    | "unsafe_input"
    | "rate_limited"
    | ForumSpamReason;
  retryAfterSec?: number;
} {
  const topic = state.topics.find((t) => t.id === input.topicId && !t.deletedAt);
  if (!topic) return { state, error: "not_found" };
  if (topic.isLocked) return { state, error: "locked" };
  if (!canUserAccessTopic(topic, input.actor, input.userGroups ?? [])) {
    return { state, error: "unauthorized" };
  }

  const validation = validateForumCommentInput(
    input.content,
    "forum-comment-create"
  );
  if (!validation.ok) {
    return { state, error: validation.errorCode };
  }

  const nowMs = input.nowMs ?? Date.now();
  const nowIso = input.nowIso ?? new Date(nowMs).toISOString();

  const spamCheck = detectForumSpam({
    content: validation.value,
    userId: input.actor.id,
    recentPosts: state.posts,
    nowMs,
  });
  if (!spamCheck.ok) {
    return { state, error: spamCheck.reason };
  }

  if (input.enforceRateLimit) {
    const rate = checkForumRateLimit(input.actor.id, "create_post", nowMs);
    if (!rate.allowed) {
      return { state, error: "rate_limited", retryAfterSec: rate.retryAfterSec };
    }
    recordForumRateAction(input.actor.id, "create_post", nowMs);
  }

  const nextPostId = Math.max(0, ...state.posts.map((post) => post.id)) + 1;
  const newPost: ForumPost = {
    id: nextPostId,
    topicId: topic.id,
    createdBy: input.actor.nickname,
    createdById: input.actor.id,
    content: validation.value,
    replyToPostId: input.replyToPostId,
    likedByUserIds: [],
    reactions: { like: [], helpful: [], insightful: [], celebrate: [] },
    isEdited: false,
    createdAt: nowIso,
  };

  const nextPosts = [...state.posts, newPost];
  const activeCount = nextPosts.filter(
    (p) => p.topicId === topic.id && !p.deletedAt
  ).length;
  const nextTopics = state.topics.map((item) =>
    item.id === topic.id
      ? { ...item, postCount: activeCount, lastPostAt: nowIso }
      : item
  );

  const nextNotifications = [...state.notifications];
  const notifiedUserIds = new Set<string>([input.actor.id]);
  const notifiedNickLowers = new Set<string>([
    input.actor.nickname.trim().toLowerCase(),
  ]);

  // 1. Mention notifications (@username) — prioritize explicit @mentions over generic reply notice
  const members = input.availableMembers ?? getSelectableForumMembers(state);
  const mentioned = extractMentionedMembers(
    validation.value,
    members,
    input.actor.id,
    input.actor.nickname
  );
  for (const target of mentioned) {
    if (!target.id) continue;
    const targetNickLower = target.nickname.trim().toLowerCase();
    if (
      notifiedUserIds.has(target.id) ||
      notifiedNickLowers.has(targetNickLower)
    ) {
      continue;
    }
    const pseudoUser: UserProfile = {
      id: target.id,
      nickname: target.nickname,
      email: "",
      defaultLanguageCode: "en",
      planTier: "free",
      dictionaryRole: "user",
      forumRole: "user",
      isSuperadmin: false,
    };
    if (!canUserAccessTopic(topic, pseudoUser, input.userGroups ?? [])) {
      continue;
    }
    notifiedUserIds.add(target.id);
    notifiedNickLowers.add(targetNickLower);
    nextNotifications.unshift({
      id: `notif-mention-${nextPostId}-${target.id}-${nowMs}`,
      recipientUserId: target.id,
      recipientNickname: target.nickname,
      type: "mention",
      actorId: input.actor.id,
      actorName: input.actor.nickname,
      topicId: topic.id,
      topicTitle: topic.title,
      postId: newPost.id,
      excerpt: buildExcerpt(newPost.content),
      isRead: false,
      createdAt: nowIso,
    });
  }

  // 2. Reply notification (target parent post author or topic creator unless already notified via @mention)
  const parentPost = input.replyToPostId
    ? state.posts.find((p) => p.id === input.replyToPostId && !p.deletedAt)
    : undefined;
  const replyRecipientId = parentPost?.createdById ?? topic.createdById;
  const replyRecipientNick = parentPost?.createdBy ?? topic.createdBy;
  const replyNickLower = replyRecipientNick?.trim().toLowerCase() ?? "";

  if (
    replyRecipientId &&
    !notifiedUserIds.has(replyRecipientId) &&
    (!replyNickLower || !notifiedNickLowers.has(replyNickLower))
  ) {
    notifiedUserIds.add(replyRecipientId);
    if (replyNickLower) notifiedNickLowers.add(replyNickLower);
    nextNotifications.unshift({
      id: `notif-reply-${nextPostId}-${replyRecipientId}-${nowMs}`,
      recipientUserId: replyRecipientId,
      recipientNickname: replyRecipientNick,
      type: "reply",
      actorId: input.actor.id,
      actorName: input.actor.nickname,
      topicId: topic.id,
      topicTitle: topic.title,
      postId: newPost.id,
      excerpt: buildExcerpt(newPost.content),
      isRead: false,
      createdAt: nowIso,
    });
  }

  const gamification = computeUserStatsAndBadges({
    topics: nextTopics,
    posts: nextPosts,
    bookmarksByUser: state.bookmarksByUser,
    existingBadges: state.userBadges,
    existingNotifications: nextNotifications,
    nowIso,
  });

  return {
    post: newPost,
    state: {
      ...state,
      topics: nextTopics,
      posts: nextPosts,
      userStats: gamification.userStats,
      userBadges: gamification.userBadges,
      notifications: gamification.notifications,
      backgroundJobs: [
        createBackgroundJob(
          "recompute_gamification",
          `post:${newPost.id}`,
          nowIso
        ),
        createBackgroundJob("sync_search_index", `post:${newPost.id}`, nowIso),
        createBackgroundJob(
          "dispatch_notifications",
          `post:${newPost.id}`,
          nowIso
        ),
        ...state.backgroundJobs,
      ].slice(0, 40),
    },
  };
}

export function editForumPostInState(
  state: ForumStoreState,
  input: {
    postId: number;
    actor: UserProfile | null;
    content: string;
    availableMembers?: ForumMemberOption[];
    userGroups?: UserGroup[];
    nowMs?: number;
    nowIso?: string;
  }
): {
  state: ForumStoreState;
  post?: ForumPost;
  error?:
    | "not_found"
    | "unauthorized"
    | "edit_window_expired"
    | "required"
    | "too_long"
    | "unsafe_input";
} {
  const targetPost = state.posts.find(
    (p) => p.id === input.postId && !p.deletedAt
  );
  if (!targetPost) return { state, error: "not_found" };
  const topic = state.topics.find(
    (t) => t.id === targetPost.topicId && !t.deletedAt
  );
  if (!topic) return { state, error: "not_found" };
  if (!input.actor) return { state, error: "unauthorized" };

  const nowMs =
    input.nowMs ??
    (input.nowIso ? Date.parse(input.nowIso) || Date.now() : Date.now());
  const nowIso = input.nowIso ?? new Date(nowMs).toISOString();

  const isMod = isForumModerator(input.actor);
  const isAuthor =
    input.actor.id === targetPost.createdById ||
    input.actor.nickname.trim().toLowerCase() ===
      targetPost.createdBy.trim().toLowerCase();
  if (!isMod) {
    if (!isAuthor) return { state, error: "unauthorized" };
    if (!isWithinPostEditWindow(targetPost, nowMs)) {
      return { state, error: "edit_window_expired" };
    }
  }

  const validation = validateForumCommentInput(
    input.content,
    "forum-comment-edit"
  );
  if (!validation.ok) {
    return { state, error: validation.errorCode };
  }
  const updatedPost: ForumPost = {
    ...targetPost,
    content: validation.value,
    isEdited: true,
  };

  const members = input.availableMembers ?? getSelectableForumMembers(state);
  const previousMentioned = extractMentionedMembers(
    targetPost.content,
    members,
    input.actor.id,
    input.actor.nickname
  );
  const prevMentionLowers = new Set(
    previousMentioned.map((m) => m.nickname.trim().toLowerCase())
  );
  const nextMentioned = extractMentionedMembers(
    validation.value,
    members,
    input.actor.id,
    input.actor.nickname
  );

  const nextNotifications = [...state.notifications];
  for (const target of nextMentioned) {
    if (!target.id) continue;
    const nickLower = target.nickname.trim().toLowerCase();
    if (prevMentionLowers.has(nickLower)) continue;

    const alreadyNotifiedForPost = nextNotifications.some(
      (n) =>
        n.type === "mention" &&
        n.postId === targetPost.id &&
        (n.recipientUserId === target.id ||
          n.recipientNickname?.trim().toLowerCase() === nickLower)
    );
    if (alreadyNotifiedForPost) continue;

    const pseudoUser: UserProfile = {
      id: target.id,
      nickname: target.nickname,
      email: "",
      defaultLanguageCode: "en",
      planTier: "free",
      dictionaryRole: "user",
      forumRole: "user",
      isSuperadmin: false,
    };
    if (!canUserAccessTopic(topic, pseudoUser, input.userGroups ?? [])) {
      continue;
    }

    nextNotifications.unshift({
      id: `notif-mention-edit-${targetPost.id}-${target.id}-${nowMs}`,
      recipientUserId: target.id,
      recipientNickname: target.nickname,
      type: "mention",
      actorId: input.actor.id,
      actorName: input.actor.nickname,
      topicId: topic.id,
      topicTitle: topic.title,
      postId: targetPost.id,
      excerpt: buildExcerpt(updatedPost.content),
      isRead: false,
      createdAt: nowIso,
    });
  }

  const shouldLog =
    isForumModerator(input.actor) &&
    targetPost.createdById !== input.actor.id;

  return {
    post: updatedPost,
    state: {
      ...state,
      posts: state.posts.map((p) => (p.id === targetPost.id ? updatedPost : p)),
      notifications: nextNotifications.slice(0, 120),
      moderationLogs: shouldLog
        ? appendModerationLog(state.moderationLogs ?? [], {
            action: "edit_post",
            actorName: input.actor.nickname,
            actorId: input.actor.id,
            topicId: topic.id,
            topicTitle: topic.title,
            postId: targetPost.id,
            details: `Edited post by ${targetPost.createdBy}`,
            createdAt: nowIso,
          })
        : state.moderationLogs ?? [],
    },
  };
}

export function deleteForumPostInState(
  state: ForumStoreState,
  input: {
    postId: number;
    actor: UserProfile | null;
    nowMs?: number;
    nowIso?: string;
  }
): {
  state: ForumStoreState;
  error?: "not_found" | "unauthorized" | "edit_window_expired";
} {
  const targetPost = state.posts.find(
    (p) => p.id === input.postId && !p.deletedAt
  );
  if (!targetPost) return { state, error: "not_found" };
  const topic = state.topics.find(
    (t) => t.id === targetPost.topicId && !t.deletedAt
  );
  if (!topic) return { state, error: "not_found" };
  if (!input.actor) return { state, error: "unauthorized" };

  const nowMs =
    input.nowMs ??
    (input.nowIso ? Date.parse(input.nowIso) || Date.now() : Date.now());
  const nowIso = input.nowIso ?? new Date(nowMs).toISOString();

  const isMod = isForumModerator(input.actor);
  const isAuthor =
    input.actor.id === targetPost.createdById ||
    input.actor.nickname.trim().toLowerCase() ===
      targetPost.createdBy.trim().toLowerCase();
  if (!isMod) {
    if (!isAuthor) return { state, error: "unauthorized" };
    if (!isWithinPostEditWindow(targetPost, nowMs)) {
      return { state, error: "edit_window_expired" };
    }
  }

  const nextPosts = state.posts.map((p) =>
    p.id === input.postId ? { ...p, deletedAt: nowIso } : p
  );
  const remainingForTopic = nextPosts
    .filter((p) => p.topicId === topic.id && !p.deletedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const shouldLog = isMod && targetPost.createdById !== input.actor.id;

  return {
    state: {
      ...state,
      posts: nextPosts,
      topics: state.topics.map((item) =>
        item.id === topic.id
          ? {
              ...item,
              postCount: remainingForTopic.length,
              lastPostAt: remainingForTopic[0]?.createdAt ?? item.createdAt,
            }
          : item
      ),
      moderationLogs: shouldLog
        ? appendModerationLog(state.moderationLogs ?? [], {
            action: "delete_post",
            actorName: input.actor.nickname,
            actorId: input.actor.id,
            topicId: topic.id,
            topicTitle: topic.title,
            postId: input.postId,
            details: `Removed post by ${targetPost.createdBy}`,
            createdAt: nowIso,
          })
        : state.moderationLogs ?? [],
    },
  };
}

export function appendModerationLog(
  logs: ForumModerationLogEntry[],
  entry: {
    action: ForumModerationAction;
    actorName: string;
    actorId: string;
    topicId: number;
    topicTitle: string;
    postId?: number;
    details?: string;
    createdAt?: string;
  }
): ForumModerationLogEntry[] {
  const nextId = Math.max(9000, ...logs.map((l) => l.id)) + 1;
  const createdAt = entry.createdAt ?? new Date().toISOString();
  const nextEntry: ForumModerationLogEntry = {
    id: nextId,
    action: entry.action,
    actorName: entry.actorName,
    actorId: entry.actorId,
    topicId: entry.topicId,
    topicTitle: entry.topicTitle,
    postId: entry.postId,
    details: entry.details,
    createdAt,
  };
  return [nextEntry, ...logs].slice(0, 100);
}

export function revokePrivateTopicInviteInState(
  state: ForumStoreState,
  input: {
    topicId: number;
    actor: UserProfile | null;
    targetNickname?: string;
    targetGroupId?: string;
    nowIso?: string;
  }
): { state: ForumStoreState; error?: "not_found" | "unauthorized" } {
  const target = state.topics.find((t) => t.id === input.topicId && !t.deletedAt);
  if (!target) return { state, error: "not_found" };
  if (!input.actor || !canUserManageTopic(target, input.actor)) {
    return { state, error: "unauthorized" };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  let nextNicknames = target.allowedNicknames ?? [];
  let nextUserIds = target.allowedUserIds ?? [];
  let nextGroupIds = target.allowedGroupIds ?? [];
  let nextGroupNames = target.allowedGroupNames ?? [];
  let revokedLabel = "";

  if (input.targetNickname) {
    const lower = input.targetNickname.trim().toLowerCase();
    const idx = nextNicknames.findIndex((n) => n.trim().toLowerCase() === lower);
    if (idx !== -1) {
      revokedLabel = nextNicknames[idx];
      nextNicknames = nextNicknames.filter((_, i) => i !== idx);
      nextUserIds = nextUserIds.filter((_, i) => i !== idx);
    }
  }

  if (input.targetGroupId) {
    const gIdx = nextGroupIds.findIndex((gid) => gid === input.targetGroupId);
    if (gIdx !== -1) {
      revokedLabel = nextGroupNames[gIdx] ?? input.targetGroupId;
      nextGroupIds = nextGroupIds.filter((gid) => gid !== input.targetGroupId);
      nextGroupNames = nextGroupNames.filter((_, i) => i !== gIdx);
    }
  }

  return {
    state: {
      ...state,
      topics: state.topics.map((item) =>
        item.id === target.id
          ? {
              ...item,
              allowedNicknames: nextNicknames,
              allowedUserIds: nextUserIds,
              allowedGroupIds: nextGroupIds.length ? nextGroupIds : undefined,
              allowedGroupNames: nextGroupNames.length ? nextGroupNames : undefined,
            }
          : item
      ),
      moderationLogs: revokedLabel
        ? appendModerationLog(state.moderationLogs ?? [], {
            action: "revoke_invite",
            actorName: input.actor.nickname,
            actorId: input.actor.id,
            topicId: target.id,
            topicTitle: target.title,
            details: `Revoked access for ${revokedLabel}`,
            createdAt: nowIso,
          })
        : state.moderationLogs ?? [],
    },
  };
}

export function flagPostInState(
  state: ForumStoreState,
  input: {
    postId: number;
    reporter: UserProfile | null;
    reason: ForumPostFlagReason;
    details?: string;
    enforceRateLimit?: boolean;
    nowMs?: number;
    nowIso?: string;
  }
): {
  state: ForumStoreState;
  error?:
    | "unauthorized"
    | "not_found"
    | "already_flagged"
    | "unsafe_input"
    | "rate_limited";
  retryAfterSec?: number;
} {
  if (!input.reporter) return { state, error: "unauthorized" };

  const post = state.posts.find((p) => p.id === input.postId && !p.deletedAt);
  if (!post) return { state, error: "not_found" };
  const topic = state.topics.find((t) => t.id === post.topicId && !t.deletedAt);
  if (!topic) return { state, error: "not_found" };

  const alreadyOpen = state.postFlags.some(
    (f) =>
      f.postId === post.id &&
      f.reportedById === input.reporter!.id &&
      f.status === "open"
  );
  if (alreadyOpen) {
    return { state, error: "already_flagged" };
  }

  const nowMs = input.nowMs ?? Date.now();
  const nowIso = input.nowIso ?? new Date(nowMs).toISOString();

  if (input.enforceRateLimit) {
    const rate = checkForumRateLimit(input.reporter.id, "flag_post", nowMs);
    if (!rate.allowed) {
      return { state, error: "rate_limited", retryAfterSec: rate.retryAfterSec };
    }
    recordForumRateAction(input.reporter.id, "flag_post", nowMs);
  }

  const cleanDetails = sanitizePlainOutput(input.details ?? "", 300).trim();
  const nextFlagId =
    Math.max(7000, ...state.postFlags.map((f) => f.id)) + 1;

  const newFlag: ForumPostFlag = {
    id: nextFlagId,
    postId: post.id,
    topicId: topic.id,
    topicTitle: topic.title,
    postAuthorName: post.createdBy,
    postExcerpt: buildExcerpt(post.content),
    reportedById: input.reporter.id,
    reportedByName: input.reporter.nickname,
    reason: input.reason,
    details: cleanDetails || undefined,
    status: "open",
    createdAt: nowIso,
  };

  return {
    state: {
      ...state,
      postFlags: [newFlag, ...state.postFlags],
      moderationLogs: appendModerationLog(state.moderationLogs ?? [], {
        action: "flag_post",
        actorName: input.reporter.nickname,
        actorId: input.reporter.id,
        topicId: topic.id,
        topicTitle: topic.title,
        postId: post.id,
        details: `Flagged (${input.reason})${cleanDetails ? `: ${cleanDetails}` : ""}`,
        createdAt: nowIso,
      }),
    },
  };
}

export function resolvePostFlagInState(
  state: ForumStoreState,
  input: {
    flagId: number;
    moderator: UserProfile | null;
    decision: "resolved" | "dismissed" | "open";
    deletePost?: boolean;
    resolutionNote?: string;
    nowIso?: string;
  }
): { state: ForumStoreState; error?: "unauthorized" | "not_found" } {
  if (!input.moderator || !isForumModerator(input.moderator)) {
    return { state, error: "unauthorized" };
  }
  const flag = state.postFlags.find((f) => f.id === input.flagId);
  if (!flag) return { state, error: "not_found" };

  const nowIso = input.nowIso ?? new Date().toISOString();
  const cleanNote = sanitizePlainOutput(input.resolutionNote ?? "", 300).trim();
  let nextPosts = state.posts;
  let nextTopics = state.topics;
  let nextLogs = state.moderationLogs ?? [];

  if (input.decision === "open") {
    nextLogs = appendModerationLog(nextLogs, {
      action: "flag_post",
      actorName: input.moderator.nickname,
      actorId: input.moderator.id,
      topicId: flag.topicId,
      topicTitle: flag.topicTitle,
      postId: flag.postId,
      details: cleanNote
        ? `Reopened report #${flag.id} (${flag.reason}): ${cleanNote}`
        : `Reopened report #${flag.id} (${flag.reason}) for review`,
      createdAt: nowIso,
    });

    const nextFlags = state.postFlags.map((f) =>
      f.id === flag.id
        ? {
            ...f,
            status: "open" as const,
            resolvedById: undefined,
            resolvedByName: undefined,
            resolvedAt: undefined,
            resolutionNote: cleanNote || undefined,
          }
        : f
    );

    return {
      state: {
        ...state,
        postFlags: nextFlags,
        moderationLogs: nextLogs,
      },
    };
  }

  let deletedPostInAction = false;
  if (input.decision === "resolved" && input.deletePost) {
    const targetPost = state.posts.find((p) => p.id === flag.postId);
    if (targetPost && !targetPost.deletedAt) {
      deletedPostInAction = true;
      nextPosts = state.posts.map((p) =>
        p.id === flag.postId && !p.deletedAt ? { ...p, deletedAt: nowIso } : p
      );
      const remainingForTopic = nextPosts
        .filter((p) => p.topicId === flag.topicId && !p.deletedAt)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      nextTopics = state.topics.map((t) =>
        t.id === flag.topicId
          ? {
              ...t,
              postCount: remainingForTopic.length,
              lastPostAt: remainingForTopic[0]?.createdAt ?? t.createdAt,
            }
          : t
      );
    }
  }

  const baseDetail =
    input.decision === "resolved" && deletedPostInAction
      ? `Resolved report (${flag.reason}) and removed post by ${flag.postAuthorName}`
      : `${input.decision === "resolved" ? "Resolved" : "Dismissed"} report (${flag.reason})`;

  nextLogs = appendModerationLog(nextLogs, {
    action: input.decision === "resolved" ? "resolve_flag" : "dismiss_flag",
    actorName: input.moderator.nickname,
    actorId: input.moderator.id,
    topicId: flag.topicId,
    topicTitle: flag.topicTitle,
    postId: flag.postId,
    details: cleanNote ? `${baseDetail} — ${cleanNote}` : baseDetail,
    createdAt: nowIso,
  });

  const nextFlags = state.postFlags.map((f) =>
    f.id === flag.id
      ? {
          ...f,
          status: input.decision,
          resolvedById: input.moderator!.id,
          resolvedByName: input.moderator!.nickname,
          resolvedAt: nowIso,
          resolutionNote: cleanNote || undefined,
          postDeletedByReport: deletedPostInAction
            ? true
            : f.postDeletedByReport,
        }
      : f
  );

  return {
    state: {
      ...state,
      posts: nextPosts,
      topics: nextTopics,
      postFlags: nextFlags,
      moderationLogs: nextLogs,
    },
  };
}

function isSameReporter(a: ForumPostFlag, b: ForumPostFlag): boolean {
  if (a.reportedById && b.reportedById && a.reportedById === b.reportedById) {
    return true;
  }
  const nickA = a.reportedByName.trim().toLowerCase();
  const nickB = b.reportedByName.trim().toLowerCase();
  return Boolean(nickA && nickB && nickA === nickB);
}

function isSameOpenOrNearDuplicateFlag(
  a: ForumPostFlag,
  b: ForumPostFlag
): boolean {
  if (a.id === b.id) return true;
  if (a.postId !== b.postId || !isSameReporter(a, b)) return false;

  // A user can only hold one open report per post.
  if (a.status === "open" && b.status === "open") {
    return true;
  }

  // Same submission mirrored across client and server clocks (2-minute window).
  if (a.reason === b.reason && a.status === b.status) {
    const tA = Date.parse(a.createdAt);
    const tB = Date.parse(b.createdAt);
    if (Number.isFinite(tA) && Number.isFinite(tB) && Math.abs(tA - tB) <= 120_000) {
      return true;
    }
  }

  return false;
}

export function deduplicatePostFlags(flags: ForumPostFlag[]): ForumPostFlag[] {
  if (!Array.isArray(flags)) return [];
  if (flags.length <= 1) return [...flags];
  const deduped: ForumPostFlag[] = [];
  for (const item of flags) {
    const idx = deduped.findIndex((existing) =>
      isSameOpenOrNearDuplicateFlag(existing, item)
    );
    if (idx === -1) {
      deduped.push(item);
      continue;
    }
    const existing = deduped[idx];
    // Prefer canonical server ID (>= 8000) or resolved/most recent entry.
    const itemScore =
      (item.status !== "open" ? 4 : 0) +
      (item.id >= 8000 ? 2 : 0) +
      (item.createdAt > existing.createdAt ? 1 : 0);
    const existingScore =
      (existing.status !== "open" ? 4 : 0) +
      (existing.id >= 8000 ? 2 : 0) +
      (existing.createdAt >= item.createdAt ? 1 : 0);
    if (itemScore > existingScore) {
      deduped[idx] = {
        ...existing,
        ...item,
        details: item.details ?? existing.details,
        resolutionNote: item.resolutionNote ?? existing.resolutionNote,
      };
    }
  }
  return deduped;
}

export function mergeServerPostFlagsInState(
  state: ForumStoreState,
  serverFlags: ForumPostFlag[]
): ForumStoreState {
  if (!Array.isArray(serverFlags) || serverFlags.length === 0) {
    return state;
  }

  let changed = false;
  const merged = [...deduplicatePostFlags(state.postFlags)];
  if (merged.length !== state.postFlags.length) {
    changed = true;
  }

  for (const srv of serverFlags) {
    const localIdx = merged.findIndex((f) =>
      isSameOpenOrNearDuplicateFlag(f, srv)
    );

    if (localIdx === -1) {
      const collidesId = merged.some((f) => f.id === srv.id);
      const nextId = collidesId
        ? Math.max(7000, ...merged.map((f) => f.id)) + 1
        : srv.id;
      merged.unshift({ ...srv, id: nextId });
      changed = true;
      continue;
    }

    const local = merged[localIdx];
    const srvResolvedMs = srv.resolvedAt ? Date.parse(srv.resolvedAt) : 0;
    const localResolvedMs = local.resolvedAt ? Date.parse(local.resolvedAt) : 0;
    const shouldAdoptServerId =
      srv.id >= 8000 &&
      local.id < 8000 &&
      !merged.some((other, i) => i !== localIdx && other.id === srv.id);
    const shouldAdoptResolution =
      local.status === "open" &&
      srv.status !== "open" &&
      srvResolvedMs >= localResolvedMs;

    if (shouldAdoptServerId || shouldAdoptResolution) {
      merged[localIdx] = {
        ...local,
        id: shouldAdoptServerId ? srv.id : local.id,
        status: shouldAdoptResolution ? srv.status : local.status,
        resolvedById: shouldAdoptResolution
          ? srv.resolvedById
          : local.resolvedById,
        resolvedByName: shouldAdoptResolution
          ? srv.resolvedByName
          : local.resolvedByName,
        resolvedAt: shouldAdoptResolution ? srv.resolvedAt : local.resolvedAt,
        resolutionNote: shouldAdoptResolution
          ? srv.resolutionNote
          : local.resolutionNote,
        postDeletedByReport:
          (shouldAdoptResolution ? srv.postDeletedByReport : undefined) ??
          local.postDeletedByReport,
      };
      changed = true;
    }
  }

  if (!changed) return state;

  const finalFlags = deduplicatePostFlags(merged).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  return {
    ...state,
    postFlags: finalFlags,
  };
}

function doesNotificationMatchUser(
  n: ForumNotification,
  userId: string,
  userNickname?: string
): boolean {
  if (n.recipientUserId === userId) return true;
  const nickLower = userNickname?.trim().toLowerCase();
  if (nickLower && n.recipientNickname?.trim().toLowerCase() === nickLower) {
    return true;
  }
  return false;
}

export function getNotificationsForUser(
  state: ForumStoreState,
  userId: string | undefined,
  userNickname?: string
): ForumNotification[] {
  if (!userId && !userNickname?.trim()) return [];
  const safeUserId = userId ?? "";
  return state.notifications
    .filter((n) => doesNotificationMatchUser(n, safeUserId, userNickname))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getUnreadNotificationsCountForUser(
  state: ForumStoreState,
  userId: string | undefined,
  userNickname?: string
): number {
  if (!userId && !userNickname?.trim()) return 0;
  const safeUserId = userId ?? "";
  return state.notifications.filter(
    (n) => doesNotificationMatchUser(n, safeUserId, userNickname) && !n.isRead
  ).length;
}

export function markNotificationReadInState(
  state: ForumStoreState,
  userId: string,
  notificationId: string,
  userNickname?: string
): ForumStoreState {
  return {
    ...state,
    notifications: state.notifications.map((n) =>
      n.id === notificationId &&
      doesNotificationMatchUser(n, userId, userNickname)
        ? { ...n, isRead: true }
        : n
    ),
  };
}

export function markAllNotificationsReadInState(
  state: ForumStoreState,
  userId: string,
  userNickname?: string
): ForumStoreState {
  return {
    ...state,
    notifications: state.notifications.map((n) =>
      doesNotificationMatchUser(n, userId, userNickname) && !n.isRead
        ? { ...n, isRead: true }
        : n
    ),
  };
}

export function getBadgesForUser(
  state: ForumStoreState,
  userId: string | undefined
): ForumUserBadge[] {
  if (!userId) return [];
  return state.userBadges.filter((b) => b.userId === userId);
}

export function getLeaderboardStats(
  state: ForumStoreState,
  limit = 10
): ForumUserStats[] {
  return Object.values(state.userStats)
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.helpfulReceived !== a.helpfulReceived) {
        return b.helpfulReceived - a.helpfulReceived;
      }
      return b.postsCount - a.postsCount;
    })
    .slice(0, limit);
}

export function updateTopicMetadataInState(
  state: ForumStoreState,
  input: {
    topicId: number;
    actor: UserProfile | null;
    title: string;
    description: string;
    categoryId: number;
    visibility: ForumTopicVisibility;
    allowedNicknames?: string[];
    allowedUserIds?: string[];
    allowedGroupIds?: string[];
    allowedGroupNames?: string[];
    availableMembers?: ForumMemberOption[];
    userGroups?: UserGroup[];
    isPinned?: boolean;
    isLocked?: boolean;
    nowMs?: number;
    nowIso?: string;
  }
): {
  state: ForumStoreState;
  error?:
    | "not_found"
    | "unauthorized"
    | "invalid_fields"
    | "too_long"
    | "unsafe_input";
} {
  const target = state.topics.find((t) => t.id === input.topicId && !t.deletedAt);
  if (!target) return { state, error: "not_found" };
  if (!input.actor || !canUserManageTopic(target, input.actor)) {
    return { state, error: "unauthorized" };
  }

  const check = validateForumTopicInput(
    { title: input.title, description: input.description },
    "forum-topic-edit"
  );
  if (!check.ok) {
    if (check.errorCode === "unsafe_input") {
      return { state, error: "unsafe_input" };
    }
    if (check.errorCode === "too_long") {
      return { state, error: "too_long" };
    }
    return { state, error: "invalid_fields" };
  }

  const cleanTitle = check.value.title;
  const cleanDescription = check.value.description;

  const canMod = isForumModerator(input.actor);
  const nextPinned =
    input.isPinned !== undefined ? input.isPinned : target.isPinned;
  const nextLocked =
    canMod && input.isLocked !== undefined ? input.isLocked : target.isLocked;
  const prevVisibility: ForumTopicVisibility = target.visibility ?? "public";
  const nextVisibility: ForumTopicVisibility = input.visibility;

  const cleanAllowedNicknames =
    nextVisibility === "private"
      ? Array.from(
          new Set(
            (input.allowedNicknames ?? [])
              .map((n) => n.trim())
              .filter(
                (n) =>
                  Boolean(n) &&
                  n.toLowerCase() !== target.createdBy.trim().toLowerCase()
              )
          )
        )
      : undefined;

  const cleanAllowedUserIds =
    nextVisibility === "private"
      ? Array.from(new Set(input.allowedUserIds ?? []))
      : undefined;

  const cleanAllowedGroupIds =
    nextVisibility === "private" && input.allowedGroupIds?.length
      ? Array.from(new Set(input.allowedGroupIds))
      : undefined;

  const cleanAllowedGroupNames =
    nextVisibility === "private" && input.allowedGroupNames?.length
      ? Array.from(new Set(input.allowedGroupNames))
      : undefined;

  const nowMs = input.nowMs ?? (input.nowIso ? Date.parse(input.nowIso) || Date.now() : Date.now());
  const nowIso = input.nowIso ?? new Date(nowMs).toISOString();
  let nextLogs = state.moderationLogs ?? [];
  const nextNotifications = [...state.notifications];

  const updatedTopic: ForumTopic = {
    ...target,
    title: cleanTitle,
    description: cleanDescription,
    categoryId: input.categoryId,
    visibility: nextVisibility,
    allowedNicknames: cleanAllowedNicknames,
    allowedUserIds: cleanAllowedUserIds,
    allowedGroupIds: cleanAllowedGroupIds,
    allowedGroupNames: cleanAllowedGroupNames,
    isPinned: nextPinned,
    isLocked: nextLocked,
  };

  if (nextVisibility === "private") {
    const prevSet = new Set(target.allowedUserIds ?? []);
    const nextIds = cleanAllowedUserIds ?? [];
    const nextNicks = cleanAllowedNicknames ?? [];
    for (let i = 0; i < nextIds.length; i += 1) {
      const uid = nextIds[i];
      if (!uid || uid === input.actor.id || prevSet.has(uid)) continue;
      nextNotifications.unshift({
        id: `notif-invite-edit-${target.id}-${uid}-${Date.parse(nowIso) || 0}`,
        recipientUserId: uid,
        recipientNickname: nextNicks[i] ?? uid,
        type: "private_invite",
        actorId: input.actor.id,
        actorName: input.actor.nickname,
        topicId: target.id,
        topicTitle: cleanTitle,
        isRead: false,
        createdAt: nowIso,
      });
    }
  }

  // Generate mention notifications for newly added @mentions in topic title/description
  const members = input.availableMembers ?? getSelectableForumMembers(state);
  const previousMentioned = extractMentionedMembers(
    `${target.title}\n${target.description}`,
    members,
    input.actor.id,
    input.actor.nickname
  );
  const prevMentionLowers = new Set(
    previousMentioned.map((m) => m.nickname.trim().toLowerCase())
  );
  const nextMentioned = extractMentionedMembers(
    `${cleanTitle}\n${cleanDescription}`,
    members,
    input.actor.id,
    input.actor.nickname
  );
  for (const mentionedMember of nextMentioned) {
    if (!mentionedMember.id) continue;
    const nickLower = mentionedMember.nickname.trim().toLowerCase();
    if (prevMentionLowers.has(nickLower)) continue;

    const alreadyNotified = nextNotifications.some(
      (n) =>
        n.type === "mention" &&
        n.topicId === target.id &&
        !n.postId &&
        (n.recipientUserId === mentionedMember.id ||
          n.recipientNickname?.trim().toLowerCase() === nickLower)
    );
    if (alreadyNotified) continue;

    const pseudoUser: UserProfile = {
      id: mentionedMember.id,
      nickname: mentionedMember.nickname,
      email: "",
      defaultLanguageCode: "en",
      planTier: "free",
      dictionaryRole: "user",
      forumRole: "user",
      isSuperadmin: false,
    };
    if (!canUserAccessTopic(updatedTopic, pseudoUser, input.userGroups ?? [])) {
      continue;
    }

    nextNotifications.unshift({
      id: `notif-mention-topic-edit-${target.id}-${mentionedMember.id}-${nowMs}`,
      recipientUserId: mentionedMember.id,
      recipientNickname: mentionedMember.nickname,
      type: "mention",
      actorId: input.actor.id,
      actorName: input.actor.nickname,
      topicId: target.id,
      topicTitle: cleanTitle,
      excerpt: buildExcerpt(cleanDescription),
      isRead: false,
      createdAt: nowIso,
    });
  }

  if (nextPinned !== target.isPinned) {
    nextLogs = appendModerationLog(nextLogs, {
      action: nextPinned ? "pin" : "unpin",
      actorName: input.actor.nickname,
      actorId: input.actor.id,
      topicId: target.id,
      topicTitle: cleanTitle,
      createdAt: nowIso,
    });
  }
  if (nextLocked !== target.isLocked) {
    nextLogs = appendModerationLog(nextLogs, {
      action: nextLocked ? "lock" : "unlock",
      actorName: input.actor.nickname,
      actorId: input.actor.id,
      topicId: target.id,
      topicTitle: cleanTitle,
      createdAt: nowIso,
    });
  }
  if (nextVisibility !== prevVisibility) {
    nextLogs = appendModerationLog(nextLogs, {
      action: "visibility_change",
      actorName: input.actor.nickname,
      actorId: input.actor.id,
      topicId: target.id,
      topicTitle: cleanTitle,
      details: `${prevVisibility} -> ${nextVisibility}`,
      createdAt: nowIso,
    });
  }
  if (
    cleanTitle !== target.title ||
    cleanDescription !== target.description ||
    input.categoryId !== target.categoryId
  ) {
    nextLogs = appendModerationLog(nextLogs, {
      action: "edit_topic",
      actorName: input.actor.nickname,
      actorId: input.actor.id,
      topicId: target.id,
      topicTitle: cleanTitle,
      details:
        cleanTitle !== target.title
          ? `Renamed from "${target.title}"`
          : "Updated topic metadata",
      createdAt: nowIso,
    });
  }

  return {
    state: {
      ...state,
      topics: state.topics.map((item) =>
        item.id === target.id ? updatedTopic : item
      ),
      moderationLogs: nextLogs,
      notifications: nextNotifications.slice(0, 120),
    },
  };
}

export function toggleTopicPinInState(
  state: ForumStoreState,
  topicId: number,
  actor: UserProfile | null,
  nowIso?: string
): { state: ForumStoreState; error?: "not_found" | "unauthorized" } {
  const target = state.topics.find((t) => t.id === topicId && !t.deletedAt);
  if (!target) return { state, error: "not_found" };
  if (!actor) {
    return { state, error: "unauthorized" };
  }
  const nextPinned = !target.isPinned;
  return {
    state: {
      ...state,
      topics: state.topics.map((item) =>
        item.id === topicId ? { ...item, isPinned: nextPinned } : item
      ),
      moderationLogs: appendModerationLog(state.moderationLogs ?? [], {
        action: nextPinned ? "pin" : "unpin",
        actorName: actor.nickname,
        actorId: actor.id,
        topicId: target.id,
        topicTitle: target.title,
        createdAt: nowIso,
      }),
    },
  };
}

export function toggleTopicLockInState(
  state: ForumStoreState,
  topicId: number,
  actor: UserProfile | null,
  nowIso?: string
): { state: ForumStoreState; error?: "not_found" | "unauthorized" } {
  const target = state.topics.find((t) => t.id === topicId && !t.deletedAt);
  if (!target) return { state, error: "not_found" };
  if (!actor || !isForumModerator(actor)) {
    return { state, error: "unauthorized" };
  }
  const nextLocked = !target.isLocked;
  return {
    state: {
      ...state,
      topics: state.topics.map((item) =>
        item.id === topicId ? { ...item, isLocked: nextLocked } : item
      ),
      moderationLogs: appendModerationLog(state.moderationLogs ?? [], {
        action: nextLocked ? "lock" : "unlock",
        actorName: actor.nickname,
        actorId: actor.id,
        topicId: target.id,
        topicTitle: target.title,
        createdAt: nowIso,
      }),
    },
  };
}

export function deleteTopicWithPostsInState(
  state: ForumStoreState,
  topicId: number,
  actor: UserProfile | null,
  nowIso = new Date().toISOString()
): {
  state: ForumStoreState;
  deletedPostCount: number;
  error?: "not_found" | "unauthorized";
} {
  const target = state.topics.find((t) => t.id === topicId && !t.deletedAt);
  if (!target) return { state, deletedPostCount: 0, error: "not_found" };
  if (!actor || !canUserManageTopic(target, actor)) {
    return { state, deletedPostCount: 0, error: "unauthorized" };
  }

  let deletedPostCount = 0;
  const deletedPostIds = new Set<number>();
  const nextPosts = state.posts.map((post) => {
    if (post.topicId === topicId && !post.deletedAt) {
      deletedPostCount += 1;
      deletedPostIds.add(post.id);
      return { ...post, deletedAt: nowIso };
    }
    return post;
  });

  const nextFavorites: Record<string, number[]> = {};
  for (const [uid, ids] of Object.entries(state.favoritesByUser)) {
    nextFavorites[uid] = ids.filter((id) => id !== topicId);
  }

  const nextBookmarks: Record<string, number[]> = {};
  for (const [uid, ids] of Object.entries(state.bookmarksByUser)) {
    nextBookmarks[uid] = ids.filter((pid) => !deletedPostIds.has(pid));
  }

  return {
    deletedPostCount,
    state: {
      ...state,
      topics: state.topics.map((item) =>
        item.id === topicId
          ? { ...item, deletedAt: nowIso, postCount: 0 }
          : item
      ),
      posts: nextPosts,
      favoritesByUser: nextFavorites,
      bookmarksByUser: nextBookmarks,
      moderationLogs: appendModerationLog(state.moderationLogs ?? [], {
        action: "delete_topic",
        actorName: actor.nickname,
        actorId: actor.id,
        topicId: target.id,
        topicTitle: target.title,
        details: `Deleted topic and ${deletedPostCount} post(s)`,
        createdAt: nowIso,
      }),
    },
  };
}

export function loadForumState(): ForumStoreState {
  if (typeof window === "undefined") return getInitialForumState();
  try {
    const raw = window.localStorage.getItem(FORUM_STORAGE_KEY);
    if (raw) {
      const parsed = safeJsonParse<Partial<ForumStoreState>>(
        raw,
        "forum-storage"
      );
      if (
        parsed &&
        typeof parsed === "object" &&
        Array.isArray(parsed.topics) &&
        Array.isArray(parsed.posts)
      ) {
        const bookmarksByUser =
          parsed.bookmarksByUser && typeof parsed.bookmarksByUser === "object"
            ? parsed.bookmarksByUser
            : MOCK_FORUM_DEFAULT_BOOKMARKS;
        const notifications = Array.isArray(parsed.notifications)
          ? parsed.notifications
          : MOCK_FORUM_DEFAULT_NOTIFICATIONS;
        const existingBadges = Array.isArray(parsed.userBadges)
          ? parsed.userBadges
          : [];
        const hasValidStats =
          parsed.userStats &&
          typeof parsed.userStats === "object" &&
          Object.keys(parsed.userStats).length > 0;
        const computed = hasValidStats
          ? null
          : hydrateGamification(
              parsed.topics,
              parsed.posts,
              bookmarksByUser,
              existingBadges,
              notifications
            );

        return {
          categories:
            Array.isArray(parsed.categories) && parsed.categories.length > 0
              ? parsed.categories.map(normalizeForumCategory)
              : MOCK_FORUM_CATEGORIES,
          topics: parsed.topics,
          posts: parsed.posts,
          favoritesByUser:
            parsed.favoritesByUser && typeof parsed.favoritesByUser === "object"
              ? parsed.favoritesByUser
              : {},
          bookmarksByUser,
          moderationLogs: Array.isArray(parsed.moderationLogs)
            ? parsed.moderationLogs
            : MOCK_FORUM_MODERATION_LOGS,
          notifications: computed ? computed.notifications : notifications,
          userBadges: computed ? computed.userBadges : existingBadges,
          userStats: computed ? computed.userStats : parsed.userStats!,
          postFlags: Array.isArray(parsed.postFlags)
            ? deduplicatePostFlags(parsed.postFlags)
            : MOCK_FORUM_DEFAULT_FLAGS,
          backgroundJobs: Array.isArray(parsed.backgroundJobs)
            ? parsed.backgroundJobs
            : [],
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return getInitialForumState();
}

export function saveForumState(state: ForumStoreState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FORUM_STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent(FORUM_UPDATED_EVENT));

    if (state.backgroundJobs.some((j) => j.status === "queued")) {
      scheduleAsyncBackgroundFlush(() => {
        const latest = loadForumState();
        if (!latest.backgroundJobs.some((j) => j.status === "queued")) return;
        const flushed: ForumStoreState = {
          ...latest,
          backgroundJobs: completePendingBackgroundJobs(latest.backgroundJobs),
        };
        window.localStorage.setItem(FORUM_STORAGE_KEY, JSON.stringify(flushed));
        window.dispatchEvent(new CustomEvent(FORUM_UPDATED_EVENT));
      });
    }
  } catch {
    // ignore storage errors
  }
}

export { REACTION_TYPES, getTotalReactionsForPost };
