import type {
  ForumCategory,
  ForumPost,
  ForumReactionType,
  ForumSearchFilters,
  ForumSearchHit,
  ForumTopic,
  UserGroup,
  UserProfile,
} from "@/lib/types/domain";

export const REACTION_TYPES: ForumReactionType[] = [
  "like",
  "helpful",
  "insightful",
  "celebrate",
];

export interface ForumSearchContext {
  topics: ForumTopic[];
  posts: ForumPost[];
  categories?: ForumCategory[];
  bookmarksByUser?: Record<string, number[]>;
  user?: UserProfile | null;
  userGroups?: UserGroup[];
  canAccessTopic: (
    topic: ForumTopic,
    user: UserProfile | null,
    userGroups?: UserGroup[]
  ) => boolean;
}

/**
 * Pluggable search interface so the forum can switch between local FTS,
 * PostgreSQL FTS (`PostgresForumSearchEngine`), or an external engine
 * (Meilisearch / Algolia / Elasticsearch) without changing callers.
 */
export interface ForumSearchEngine {
  readonly engineName: "local-fts" | "postgres-fts" | "external";
  search(
    filters: ForumSearchFilters,
    context: ForumSearchContext
  ): Promise<ForumSearchHit[]> | ForumSearchHit[];
}

export interface PostgresSqlQuerySpec {
  text: string;
  values: unknown[];
}

export type PostgresQueryExecutor = <T = Record<string, unknown>>(
  sql: string,
  values: unknown[]
) => Promise<{ rows: T[] }>;

function foldText(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function stripFormattingForIndex(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, " $1 ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, " $1 ")
    .replace(/[*_`>#~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeFtsQuery(rawQuery: string): {
  phrases: string[];
  terms: string[];
} {
  const clean = foldText(rawQuery.trim());
  if (!clean) return { phrases: [], terms: [] };

  const phrases: string[] = [];
  const remainder = clean.replace(/"([^"]+)"/g, (_, inner: string) => {
    const phrase = inner.trim();
    if (phrase) phrases.push(phrase);
    return " ";
  });

  const terms = remainder
    .split(/[^a-z0-9_]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 1);

  return { phrases, terms };
}

function scoreTextFts(
  haystackRaw: string,
  parsedQuery: { phrases: string[]; terms: string[] },
  weight: number
): number {
  const haystack = foldText(stripFormattingForIndex(haystackRaw));
  if (!haystack) return 0;

  let score = 0;
  for (const phrase of parsedQuery.phrases) {
    if (!haystack.includes(phrase)) return 0;
    score += weight * 2.5;
  }

  if (parsedQuery.terms.length === 0) {
    return score;
  }

  let matchedTerms = 0;
  for (const term of parsedQuery.terms) {
    if (haystack.includes(term)) {
      matchedTerms += 1;
      // Prefix / whole-word boost similar to PostgreSQL ts_rank_cd
      const wordBoundaryRegex = new RegExp(`\\b${term}`);
      score += wordBoundaryRegex.test(haystack) ? weight * 1.4 : weight * 0.9;
    }
  }

  if (matchedTerms === 0 && parsedQuery.phrases.length === 0) {
    return 0;
  }

  // Require all query terms unless 3+ terms (soft AND threshold)
  if (
    parsedQuery.terms.length <= 2 &&
    matchedTerms < parsedQuery.terms.length
  ) {
    return 0;
  }
  if (
    parsedQuery.terms.length > 2 &&
    matchedTerms < Math.ceil(parsedQuery.terms.length * 0.6)
  ) {
    return 0;
  }

  return score;
}

export function getTotalReactionsForPost(post: ForumPost): number {
  if (!post.reactions) {
    return post.likedByUserIds.length;
  }
  const seen = new Set<string>();
  let total = 0;
  for (const type of REACTION_TYPES) {
    const list =
      type === "like"
        ? post.reactions.like ?? post.likedByUserIds
        : post.reactions[type] ?? [];
    for (const uid of list) {
      total += 1;
      seen.add(`${type}:${uid}`);
    }
  }
  return Math.max(total, seen.size);
}

export function computeTopicPopularityScore(
  topic: ForumTopic,
  topicPosts: ForumPost[],
  bookmarkedPostIds: Set<number>
): number {
  const totalReactions = topicPosts.reduce(
    (sum, p) => sum + getTotalReactionsForPost(p),
    0
  );
  const bookmarkBoost = topicPosts.reduce(
    (sum, p) => sum + (bookmarkedPostIds.has(p.id) ? 2 : 0),
    0
  );
  return totalReactions * 2 + bookmarkBoost + topic.postCount * 1.5;
}

function makeExcerpt(raw: string, queryTerms: string[]): string {
  const plain = stripFormattingForIndex(raw);
  if (plain.length <= 160) return plain;

  const lower = foldText(plain);
  let matchIdx = -1;
  for (const term of queryTerms) {
    const idx = lower.indexOf(term);
    if (idx !== -1 && (matchIdx === -1 || idx < matchIdx)) {
      matchIdx = idx;
    }
  }
  if (matchIdx <= 35) {
    return `${plain.slice(0, 157)}...`;
  }
  const start = Math.max(0, matchIdx - 35);
  return `...${plain.slice(start, start + 154)}...`;
}

export function searchForumTopicsLocal(
  filters: ForumSearchFilters,
  context: ForumSearchContext
): ForumSearchHit[] {
  const {
    query = "",
    categoryId = "all",
    languageCode = "all",
    author = "",
    dateFrom = "",
    dateTo = "",
    sort = "newest",
    bookmarkedOnly = false,
  } = filters;

  const cleanLangFilter =
    typeof languageCode === "string" && languageCode.trim().toLowerCase() !== "all"
      ? languageCode.trim().toLowerCase()
      : null;

  const allowedCategoryIdsForLang =
    cleanLangFilter && Array.isArray(context.categories) && context.categories.length > 0
      ? new Set(
          context.categories
            .filter(
              (c) => (c.languageCode || "en").trim().toLowerCase() === cleanLangFilter
            )
            .map((c) => c.id)
        )
      : null;

  const parsedQuery = tokenizeFtsQuery(query);
  const hasQuery =
    parsedQuery.phrases.length > 0 || parsedQuery.terms.length > 0;
  const authorNeedle = foldText(author.trim());

  const fromMs = dateFrom ? Date.parse(`${dateFrom}T00:00:00.000Z`) : NaN;
  const toMs = dateTo ? Date.parse(`${dateTo}T23:59:59.999Z`) : NaN;

  const userBookmarkedPostIds = new Set<number>(
    context.user && context.bookmarksByUser
      ? context.bookmarksByUser[context.user.id] ?? []
      : []
  );

  const allBookmarkedPostIds = new Set<number>();
  if (context.bookmarksByUser) {
    for (const ids of Object.values(context.bookmarksByUser)) {
      for (const id of ids) allBookmarkedPostIds.add(id);
    }
  }

  const activePostsByTopic = new Map<number, ForumPost[]>();
  for (const post of context.posts) {
    if (post.deletedAt) continue;
    const list = activePostsByTopic.get(post.topicId);
    if (list) list.push(post);
    else activePostsByTopic.set(post.topicId, [post]);
  }

  const hits: ForumSearchHit[] = [];

  for (const topic of context.topics) {
    if (!context.canAccessTopic(topic, context.user ?? null, context.userGroups)) {
      continue;
    }
    if (categoryId !== "all" && topic.categoryId !== categoryId) {
      continue;
    }
    if (allowedCategoryIdsForLang && !allowedCategoryIdsForLang.has(topic.categoryId)) {
      continue;
    }

    const topicPosts = activePostsByTopic.get(topic.id) ?? [];

    if (bookmarkedOnly) {
      if (!context.user) continue;
      const hasBookmark = topicPosts.some((p) => userBookmarkedPostIds.has(p.id));
      if (!hasBookmark) continue;
    }

    if (authorNeedle) {
      const topicAuthorMatches = foldText(topic.createdBy).includes(authorNeedle);
      const postAuthorMatches = topicPosts.some((p) =>
        foldText(p.createdBy).includes(authorNeedle)
      );
      if (!topicAuthorMatches && !postAuthorMatches) {
        continue;
      }
    }

    if (!Number.isNaN(fromMs) || !Number.isNaN(toMs)) {
      const topicActivityMs = Date.parse(topic.lastPostAt || topic.createdAt);
      const createdMs = Date.parse(topic.createdAt);
      const referenceMs = Number.isNaN(topicActivityMs)
        ? createdMs
        : topicActivityMs;
      if (!Number.isNaN(fromMs) && referenceMs < fromMs) continue;
      if (!Number.isNaN(toMs) && createdMs > toMs) continue;
    }

    if (!hasQuery) {
      hits.push({
        topic,
        score: 0,
        matchedIn: [],
      });
      continue;
    }

    const titleScore = scoreTextFts(topic.title, parsedQuery, 4.0);
    const descScore = scoreTextFts(topic.description, parsedQuery, 2.0);

    let bestPostScore = 0;
    let bestPost: ForumPost | undefined;
    for (const post of topicPosts) {
      const pScore = scoreTextFts(post.content, parsedQuery, 1.5);
      if (pScore > bestPostScore) {
        bestPostScore = pScore;
        bestPost = post;
      }
    }

    const totalScore = titleScore + descScore + bestPostScore;
    if (totalScore <= 0) continue;

    const matchedIn: ("title" | "description" | "post")[] = [];
    if (titleScore > 0) matchedIn.push("title");
    if (descScore > 0) matchedIn.push("description");
    if (bestPostScore > 0) matchedIn.push("post");

    hits.push({
      topic,
      score: Number(totalScore.toFixed(2)),
      matchedIn,
      matchedPostId: bestPost?.id,
      matchedPostAuthor: bestPost?.createdBy,
      matchedPostExcerpt: bestPost
        ? makeExcerpt(bestPost.content, [
            ...parsedQuery.phrases,
            ...parsedQuery.terms,
          ])
        : undefined,
    });
  }

  return hits.sort((a, b) => {
    // Keep pinned topics surfaced unless user explicitly sorts by relevance/popular
    if (sort !== "relevance" && a.topic.isPinned !== b.topic.isPinned) {
      return a.topic.isPinned ? -1 : 1;
    }

    if (sort === "relevance" && hasQuery) {
      if (b.score !== a.score) return b.score - a.score;
      return b.topic.lastPostAt.localeCompare(a.topic.lastPostAt);
    }
    if (sort === "active") {
      if (b.topic.postCount !== a.topic.postCount) {
        return b.topic.postCount - a.topic.postCount;
      }
      return b.topic.lastPostAt.localeCompare(a.topic.lastPostAt);
    }
    if (sort === "popular") {
      const scoreA = computeTopicPopularityScore(
        a.topic,
        activePostsByTopic.get(a.topic.id) ?? [],
        allBookmarkedPostIds
      );
      const scoreB = computeTopicPopularityScore(
        b.topic,
        activePostsByTopic.get(b.topic.id) ?? [],
        allBookmarkedPostIds
      );
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.topic.lastPostAt.localeCompare(a.topic.lastPostAt);
    }

    if (hasQuery && b.score !== a.score && sort === "newest") {
      return b.topic.lastPostAt.localeCompare(a.topic.lastPostAt);
    }
    return b.topic.lastPostAt.localeCompare(a.topic.lastPostAt);
  });
}

export class LocalForumSearchEngine implements ForumSearchEngine {
  readonly engineName = "local-fts" as const;

  search(
    filters: ForumSearchFilters,
    context: ForumSearchContext
  ): ForumSearchHit[] {
    return searchForumTopicsLocal(filters, context);
  }
}

/**
 * Generates a strictly parameterized PostgreSQL FTS query using `websearch_to_tsquery`
 * and GIN-indexed `search_vector` columns on `forum_topics` and `forum_posts`.
 */
export function buildPostgresForumSearchSql(
  filters: ForumSearchFilters,
  options: { viewerUserId?: string; viewerGroupIds?: string[]; limit?: number } = {}
): PostgresSqlQuerySpec {
  const values: unknown[] = [];
  const addParam = (val: unknown): string => {
    values.push(val);
    return `$${values.length}`;
  };

  const queryText = (filters.query ?? "").trim();
  const hasQuery = queryText.length > 0;
  const queryParam = hasQuery ? addParam(queryText) : null;
  const viewerIdParam = addParam(options.viewerUserId ?? "");
  const viewerGroupsParam = addParam(options.viewerGroupIds ?? []);

  const conditions: string[] = ["t.deleted_at IS NULL"];
  conditions.push(
    `(t.visibility = 'public' OR t.created_by_id = ${viewerIdParam} OR EXISTS (` +
      `SELECT 1 FROM forum_topic_invitations inv ` +
      `WHERE inv.topic_id = t.id AND inv.revoked_at IS NULL ` +
      `AND (inv.user_id = ${viewerIdParam} OR inv.group_id = ANY(${viewerGroupsParam}))` +
      `))`
  );

  if (filters.categoryId !== undefined && filters.categoryId !== "all") {
    conditions.push(`t.category_id = ${addParam(filters.categoryId)}`);
  }

  if (
    typeof filters.languageCode === "string" &&
    filters.languageCode.trim() &&
    filters.languageCode.trim().toLowerCase() !== "all"
  ) {
    conditions.push(
      `EXISTS (SELECT 1 FROM forum_categories c_lang WHERE c_lang.id = t.category_id AND LOWER(c_lang.language_code) = LOWER(${addParam(
        filters.languageCode.trim()
      )}))`
    );
  }

  if (filters.author?.trim()) {
    const authorLike = addParam(`%${filters.author.trim()}%`);
    conditions.push(
      `(t.created_by ILIKE ${authorLike} OR EXISTS (` +
        `SELECT 1 FROM forum_posts p_auth ` +
        `WHERE p_auth.topic_id = t.id AND p_auth.deleted_at IS NULL AND p_auth.created_by ILIKE ${authorLike}` +
        `))`
    );
  }

  if (filters.dateFrom?.trim()) {
    conditions.push(`t.last_post_at >= ${addParam(`${filters.dateFrom.trim()}T00:00:00.000Z`)}::timestamptz`);
  }

  if (filters.dateTo?.trim()) {
    conditions.push(`t.created_at <= ${addParam(`${filters.dateTo.trim()}T23:59:59.999Z`)}::timestamptz`);
  }

  if (filters.bookmarkedOnly) {
    conditions.push(
      `EXISTS (SELECT 1 FROM forum_posts p_bm JOIN forum_post_bookmarks bm ON bm.post_id = p_bm.id ` +
        `WHERE p_bm.topic_id = t.id AND p_bm.deleted_at IS NULL AND bm.user_id = ${viewerIdParam})`
    );
  }

  if (hasQuery && queryParam) {
    conditions.push(
      `(t.search_vector @@ websearch_to_tsquery('simple', ${queryParam}) OR EXISTS (` +
        `SELECT 1 FROM forum_posts p_fts ` +
        `WHERE p_fts.topic_id = t.id AND p_fts.deleted_at IS NULL ` +
        `AND p_fts.search_vector @@ websearch_to_tsquery('simple', ${queryParam})` +
        `))`
    );
  }

  const rankExpr =
    hasQuery && queryParam
      ? `(ts_rank_cd(t.search_vector, websearch_to_tsquery('simple', ${queryParam})) * 2.0 + COALESCE(mp.post_rank, 0))`
      : "0";

  const orderClause =
    filters.sort === "relevance" && hasQuery
      ? `fts_score DESC, t.last_post_at DESC`
      : filters.sort === "active"
      ? `t.is_pinned DESC, t.post_count DESC, t.last_post_at DESC`
      : filters.sort === "popular"
      ? `t.is_pinned DESC, popularity_score DESC, t.last_post_at DESC`
      : `t.is_pinned DESC, t.last_post_at DESC`;

  const limitParam = addParam(Math.max(1, Math.min(100, options.limit ?? 50)));

  const postMatchLateral =
    hasQuery && queryParam
      ? `LEFT JOIN LATERAL (
          SELECT
            p.id AS matched_post_id,
            p.created_by AS matched_post_author,
            ts_headline('simple', p.content, websearch_to_tsquery('simple', ${queryParam}), 'MaxWords=28, MinWords=12') AS matched_post_excerpt,
            ts_rank_cd(p.search_vector, websearch_to_tsquery('simple', ${queryParam})) AS post_rank
          FROM forum_posts p
          WHERE p.topic_id = t.id
            AND p.deleted_at IS NULL
            AND p.search_vector @@ websearch_to_tsquery('simple', ${queryParam})
          ORDER BY post_rank DESC, p.created_at DESC
          LIMIT 1
        ) mp ON TRUE`
      : `LEFT JOIN LATERAL (SELECT NULL::integer AS matched_post_id, NULL::text AS matched_post_author, NULL::text AS matched_post_excerpt, 0::float8 AS post_rank) mp ON TRUE`;

  const sql = `
    SELECT
      t.id,
      t.category_id,
      t.title,
      t.description,
      t.created_by,
      t.created_by_id,
      t.visibility,
      t.is_pinned,
      t.is_locked,
      t.post_count,
      t.last_post_at,
      t.created_at,
      ${rankExpr} AS fts_score,
      (t.post_count * 1.5 + COALESCE(stats.reaction_count, 0) * 2.0 + COALESCE(stats.bookmark_count, 0) * 2.0) AS popularity_score,
      mp.matched_post_id,
      mp.matched_post_author,
      mp.matched_post_excerpt
    FROM forum_topics t
    LEFT JOIN LATERAL (
      SELECT
        COUNT(DISTINCT r.id)::float8 AS reaction_count,
        COUNT(DISTINCT b.id)::float8 AS bookmark_count
      FROM forum_posts p_stat
      LEFT JOIN forum_post_reactions r ON r.post_id = p_stat.id
      LEFT JOIN forum_post_bookmarks b ON b.post_id = p_stat.id
      WHERE p_stat.topic_id = t.id AND p_stat.deleted_at IS NULL
    ) stats ON TRUE
    ${postMatchLateral}
    WHERE ${conditions.join(" AND ")}
    ORDER BY ${orderClause}
    LIMIT ${limitParam};
  `.trim();

  return { text: sql, values };
}

export class PostgresForumSearchEngine implements ForumSearchEngine {
  readonly engineName = "postgres-fts" as const;

  constructor(private readonly executor: PostgresQueryExecutor) {}

  async search(
    filters: ForumSearchFilters,
    context: ForumSearchContext
  ): Promise<ForumSearchHit[]> {
    const viewerGroupIds = (context.userGroups ?? [])
      .filter(
        (g) =>
          context.user &&
          (g.memberUserIds.includes(context.user.id) ||
            g.memberNicknames.some(
              (n) => n.toLowerCase() === context.user!.nickname.toLowerCase()
            ))
      )
      .map((g) => g.id);

    const spec = buildPostgresForumSearchSql(filters, {
      viewerUserId: context.user?.id,
      viewerGroupIds,
    });
    const res = await this.executor<{
      id: number;
      category_id: number;
      title: string;
      description: string;
      created_by: string;
      created_by_id: string;
      visibility: "public" | "private";
      is_pinned: boolean;
      is_locked: boolean;
      post_count: number;
      last_post_at: string;
      created_at: string;
      fts_score: number;
      matched_post_id: number | null;
      matched_post_author: string | null;
      matched_post_excerpt: string | null;
    }>(spec.text, spec.values);

    return res.rows.map((row) => ({
      topic: {
        id: row.id,
        categoryId: row.category_id,
        title: row.title,
        description: row.description,
        createdBy: row.created_by,
        createdById: row.created_by_id,
        visibility: row.visibility,
        isPinned: row.is_pinned,
        isLocked: row.is_locked,
        postCount: row.post_count,
        lastPostAt: row.last_post_at,
        createdAt: row.created_at,
      },
      score: Number(row.fts_score ?? 0),
      matchedIn: row.matched_post_id ? ["post"] : ["title"],
      matchedPostId: row.matched_post_id ?? undefined,
      matchedPostAuthor: row.matched_post_author ?? undefined,
      matchedPostExcerpt: row.matched_post_excerpt ?? undefined,
    }));
  }
}

export const defaultForumSearchEngine: ForumSearchEngine =
  new LocalForumSearchEngine();
