-- PostgreSQL / Cloud SQL Forum Extension Schema Blueprint
-- Prepared for future database provisioning (no active DB connection required yet).
-- Includes: multi-type reactions, bookmarks, gamification (badges + stats),
-- dashboard notifications, Postgres FTS (GIN-indexed tsvector), moderation flags, and background jobs.

-- 1. Topics & Full-Text Search Vector
CREATE TABLE IF NOT EXISTS forum_topics (
  id SERIAL PRIMARY KEY,
  category_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_by_id TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  post_count INTEGER NOT NULL DEFAULT 0,
  last_post_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(description, '')), 'B')
  ) STORED
);

CREATE INDEX IF NOT EXISTS idx_forum_topics_fts ON forum_topics USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS idx_forum_topics_cat_last ON forum_topics (category_id, last_post_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_forum_topics_pinned_last ON forum_topics (is_pinned DESC, last_post_at DESC) WHERE deleted_at IS NULL;

-- 2. Topic Private Invitations
CREATE TABLE IF NOT EXISTS forum_topic_invitations (
  id SERIAL PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  user_nickname TEXT NOT NULL,
  group_id TEXT,
  invited_by_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  UNIQUE (topic_id, user_id)
);

-- 3. Posts & Full-Text Search Vector
CREATE TABLE IF NOT EXISTS forum_posts (
  id SERIAL PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL,
  created_by_id TEXT NOT NULL,
  content TEXT NOT NULL,
  reply_to_post_id INTEGER REFERENCES forum_posts(id) ON DELETE SET NULL,
  is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(content, ''))
  ) STORED
);

CREATE INDEX IF NOT EXISTS idx_forum_posts_fts ON forum_posts USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS idx_forum_posts_topic_created ON forum_posts (topic_id, created_at DESC) WHERE deleted_at IS NULL;

-- 4. Multi-type Post Reactions
CREATE TABLE IF NOT EXISTS forum_post_reactions (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('like', 'helpful', 'insightful', 'celebrate')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, user_id, reaction_type)
);

CREATE INDEX IF NOT EXISTS idx_forum_post_reactions_post_type ON forum_post_reactions (post_id, reaction_type);

-- 5. Post Bookmarks
CREATE TABLE IF NOT EXISTS forum_post_bookmarks (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_forum_post_bookmarks_user ON forum_post_bookmarks (user_id, created_at DESC);

-- 6. Gamification: Milestone Badges & Leaderboard Stats Foundation
CREATE TABLE IF NOT EXISTS forum_user_badges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_nickname TEXT NOT NULL,
  badge_id TEXT NOT NULL CHECK (
    badge_id IN ('first_post', 'topic_starter', 'helpful_contributor', 'insightful_voice', 'community_pillar')
  ),
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, badge_id)
);

CREATE TABLE IF NOT EXISTS forum_user_stats (
  user_id TEXT PRIMARY KEY,
  user_nickname TEXT NOT NULL,
  topics_count INTEGER NOT NULL DEFAULT 0,
  posts_count INTEGER NOT NULL DEFAULT 0,
  reactions_received INTEGER NOT NULL DEFAULT 0,
  helpful_received INTEGER NOT NULL DEFAULT 0,
  bookmarks_received INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forum_user_stats_points ON forum_user_stats (points DESC, helpful_received DESC);

-- 7. Dashboard Notifications
CREATE TABLE IF NOT EXISTS forum_notifications (
  id TEXT PRIMARY KEY,
  recipient_user_id TEXT NOT NULL,
  recipient_nickname TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('reply', 'mention', 'private_invite', 'badge_awarded')),
  actor_id TEXT,
  actor_name TEXT,
  topic_id INTEGER REFERENCES forum_topics(id) ON DELETE CASCADE,
  topic_title TEXT,
  post_id INTEGER REFERENCES forum_posts(id) ON DELETE CASCADE,
  badge_id TEXT,
  excerpt TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forum_notifications_recipient ON forum_notifications (recipient_user_id, is_read, created_at DESC);

-- 8. Moderation Queue (Post Flags) & Audit Logs
CREATE TABLE IF NOT EXISTS forum_post_flags (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
  topic_id INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  reported_by_id TEXT NOT NULL,
  reported_by_name TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'off_topic', 'inappropriate')),
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolved_by_id TEXT,
  resolved_by_name TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, reported_by_id)
);

CREATE TABLE IF NOT EXISTS forum_moderation_logs (
  id SERIAL PRIMARY KEY,
  action TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  topic_id INTEGER NOT NULL,
  topic_title TEXT NOT NULL,
  post_id INTEGER,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Async Background Jobs Queue
CREATE TABLE IF NOT EXISTS forum_background_jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'completed', 'failed')),
  payload_summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
