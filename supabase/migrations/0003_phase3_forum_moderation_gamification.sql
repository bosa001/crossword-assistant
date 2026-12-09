-- =============================================================================
-- Migration 0003: Phase 3 — Forum, FTS, Moderation, Notifications & Gamification
-- Depends on: 0001_phase1_foundation_identity_dictionary.sql
--             0002_phase2_submissions_search_groups.sql
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Forum Categories & Deletion Guard
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forum_categories (
  id             SERIAL PRIMARY KEY,
  slug           TEXT NOT NULL UNIQUE,
  name_en        TEXT NOT NULL,
  name_sl        TEXT NOT NULL,
  description_en TEXT NOT NULL DEFAULT '',
  description_sl TEXT NOT NULL DEFAULT '',
  sort_order     INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_forum_categories_slug
    CHECK (slug ~ '^[a-z0-9-]+$'),
  CONSTRAINT chk_forum_categories_names_nonempty
    CHECK (char_length(trim(name_en)) > 0 AND char_length(trim(name_sl)) > 0)
);

CREATE TRIGGER set_forum_categories_updated_at
  BEFORE UPDATE ON public.forum_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Forum Topics (Weighted tsvector FTS, NO is_solved column)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forum_topics (
  id            BIGSERIAL PRIMARY KEY,
  category_id   INTEGER NOT NULL REFERENCES public.forum_categories(id) ON DELETE RESTRICT,
  title         TEXT NOT NULL,
  description   TEXT NOT NULL,
  created_by    TEXT NOT NULL,
  created_by_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  visibility    TEXT NOT NULL DEFAULT 'public',
  is_pinned     BOOLEAN NOT NULL DEFAULT FALSE,
  is_locked     BOOLEAN NOT NULL DEFAULT FALSE,
  post_count    INTEGER NOT NULL DEFAULT 0,
  last_post_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', public.immutable_unaccent(coalesce(title, ''))), 'A') ||
    setweight(to_tsvector('simple', public.immutable_unaccent(coalesce(description, ''))), 'B')
  ) STORED,
  CONSTRAINT chk_forum_topics_visibility
    CHECK (visibility IN ('public', 'private')),
  CONSTRAINT chk_forum_topics_title_len
    CHECK (char_length(trim(title)) BETWEEN 3 AND 160),
  CONSTRAINT chk_forum_topics_post_count_nonneg
    CHECK (post_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_forum_topics_fts
  ON public.forum_topics USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_forum_topics_cat_feed
  ON public.forum_topics (category_id, is_pinned DESC, last_post_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_forum_topics_pinned_last
  ON public.forum_topics (is_pinned DESC, last_post_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_forum_topics_author
  ON public.forum_topics (created_by_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TRIGGER set_forum_topics_updated_at
  BEFORE UPDATE ON public.forum_topics
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

-- Guard category deletion: keep >= 1 category & block if active topics exist
CREATE OR REPLACE FUNCTION public.trg_guard_forum_category_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  remaining_categories INTEGER;
  active_topic_count   INTEGER;
BEGIN
  SELECT COUNT(*) INTO remaining_categories
  FROM public.forum_categories
  WHERE id <> OLD.id;

  IF remaining_categories = 0 THEN
    RAISE EXCEPTION 'Cannot delete the last forum category'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COUNT(*) INTO active_topic_count
  FROM public.forum_topics
  WHERE category_id = OLD.id AND deleted_at IS NULL;

  IF active_topic_count > 0 THEN
    RAISE EXCEPTION 'Cannot delete category while active forum topics reference it'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  RETURN OLD;
END;
$$;

CREATE TRIGGER guard_forum_category_delete
  BEFORE DELETE ON public.forum_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_forum_category_delete();

-- -----------------------------------------------------------------------------
-- 3. Private Topic Invitations & Allowed Groups
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forum_topic_invitations (
  id            BIGSERIAL PRIMARY KEY,
  topic_id      BIGINT NOT NULL REFERENCES public.forum_topics(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  group_id      UUID REFERENCES public.user_groups(id) ON DELETE SET NULL,
  invited_by_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at    TIMESTAMPTZ,
  UNIQUE (topic_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_forum_topic_invitations_user
  ON public.forum_topic_invitations (user_id, topic_id)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.forum_topic_allowed_groups (
  id       BIGSERIAL PRIMARY KEY,
  topic_id BIGINT NOT NULL REFERENCES public.forum_topics(id) ON DELETE CASCADE,
  group_id UUID NOT NULL REFERENCES public.user_groups(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (topic_id, group_id)
);

CREATE INDEX IF NOT EXISTS idx_forum_topic_allowed_groups_topic_id
  ON public.forum_topic_allowed_groups (topic_id);

CREATE INDEX IF NOT EXISTS idx_forum_topic_allowed_groups_group_id
  ON public.forum_topic_allowed_groups (group_id);

-- Topic visibility helper shared by RLS across topics, posts, reactions & bookmarks
CREATE OR REPLACE FUNCTION public.can_access_forum_topic(p_topic_id BIGINT)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.forum_topics t
    WHERE t.id = p_topic_id
      AND t.deleted_at IS NULL
      AND (
        t.visibility = 'public'
        OR t.created_by_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.forum_topic_invitations inv
          WHERE inv.topic_id = t.id
            AND inv.user_id = auth.uid()
            AND inv.revoked_at IS NULL
        )
        OR EXISTS (
          SELECT 1
          FROM public.forum_topic_allowed_groups tag
          JOIN public.user_group_members ugm ON ugm.group_id = tag.group_id
          WHERE tag.topic_id = t.id
            AND ugm.user_id = auth.uid()
        )
      )
  );
$$;

-- Extend soft-delete cascade to revoke private topic invites
CREATE OR REPLACE FUNCTION public.trg_cascade_profile_soft_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    DELETE FROM public.user_group_members WHERE user_id = NEW.id;
    UPDATE public.forum_topic_invitations
    SET revoked_at = NOW()
    WHERE user_id = NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Forum Posts (with 60-Second Edit/Delete Window & Counter Sync Triggers)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forum_posts (
  id               BIGSERIAL PRIMARY KEY,
  topic_id         BIGINT NOT NULL REFERENCES public.forum_topics(id) ON DELETE CASCADE,
  created_by       TEXT NOT NULL,
  created_by_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content          TEXT NOT NULL,
  reply_to_post_id BIGINT REFERENCES public.forum_posts(id) ON DELETE SET NULL,
  is_edited        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at       TIMESTAMPTZ,
  search_vector    TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('simple', public.immutable_unaccent(coalesce(content, '')))
  ) STORED,
  CONSTRAINT chk_forum_posts_content_nonempty
    CHECK (char_length(trim(content)) BETWEEN 1 AND 8000)
);

CREATE INDEX IF NOT EXISTS idx_forum_posts_fts
  ON public.forum_posts USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_forum_posts_thread
  ON public.forum_posts (topic_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_forum_posts_author
  ON public.forum_posts (created_by_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TRIGGER set_forum_posts_updated_at
  BEFORE UPDATE ON public.forum_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

-- Trigger: Enforce 60-second author edit/delete window for non-moderators
CREATE OR REPLACE FUNCTION public.trg_enforce_post_edit_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_is_mod BOOLEAN;
BEGIN
  v_uid := auth.uid();

  -- Allow internal service-role / administrative migrations / DB triggers
  IF v_uid IS NULL OR current_setting('role', true) = 'service_role' THEN
    IF TG_OP = 'UPDATE' AND NEW.content IS DISTINCT FROM OLD.content THEN
      NEW.is_edited := TRUE;
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_is_mod := public.is_forum_moderator();
  IF v_is_mod THEN
    IF TG_OP = 'UPDATE' AND NEW.content IS DISTINCT FROM OLD.content THEN
      NEW.is_edited := TRUE;
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF v_uid <> OLD.created_by_id THEN
    RAISE EXCEPTION 'Only the post author or a forum moderator can modify this post'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOW() - OLD.created_at > INTERVAL '60 seconds' THEN
    RAISE EXCEPTION 'Author edit/delete window (60 seconds) has expired'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.content IS DISTINCT FROM OLD.content THEN
    NEW.is_edited := TRUE;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER enforce_post_edit_window_update
  BEFORE UPDATE ON public.forum_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_enforce_post_edit_window();

CREATE TRIGGER enforce_post_edit_window_delete
  BEFORE DELETE ON public.forum_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_enforce_post_edit_window();

-- Trigger: Synchronize topic post_count and last_post_at on post mutations
CREATE OR REPLACE FUNCTION public.trg_sync_topic_post_counters()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_topic_id BIGINT;
BEGIN
  v_topic_id := COALESCE(NEW.topic_id, OLD.topic_id);

  UPDATE public.forum_topics t
  SET
    post_count = COALESCE((
      SELECT COUNT(*)
      FROM public.forum_posts p
      WHERE p.topic_id = t.id AND p.deleted_at IS NULL
    ), 0),
    last_post_at = COALESCE((
      SELECT MAX(p.created_at)
      FROM public.forum_posts p
      WHERE p.topic_id = t.id AND p.deleted_at IS NULL
    ), t.created_at)
  WHERE t.id = v_topic_id;

  RETURN NULL;
END;
$$;

CREATE TRIGGER sync_topic_post_counters_insert
  AFTER INSERT ON public.forum_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_topic_post_counters();

CREATE TRIGGER sync_topic_post_counters_soft_delete
  AFTER UPDATE OF deleted_at ON public.forum_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_topic_post_counters();

CREATE TRIGGER sync_topic_post_counters_delete
  AFTER DELETE ON public.forum_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_topic_post_counters();

-- -----------------------------------------------------------------------------
-- 5. Post Reactions, Post Bookmarks & Topic Favorites
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forum_post_reactions (
  id            BIGSERIAL PRIMARY KEY,
  post_id       BIGINT NOT NULL REFERENCES public.forum_posts(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction_type TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_forum_reaction_type
    CHECK (reaction_type IN ('like', 'helpful', 'insightful', 'celebrate')),
  UNIQUE (post_id, user_id, reaction_type)
);

CREATE INDEX IF NOT EXISTS idx_forum_post_reactions_post_type
  ON public.forum_post_reactions (post_id, reaction_type);

CREATE TABLE IF NOT EXISTS public.forum_post_bookmarks (
  id         BIGSERIAL PRIMARY KEY,
  post_id    BIGINT NOT NULL REFERENCES public.forum_posts(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_forum_post_bookmarks_user
  ON public.forum_post_bookmarks (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.forum_topic_favorites (
  id         BIGSERIAL PRIMARY KEY,
  topic_id   BIGINT NOT NULL REFERENCES public.forum_topics(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (topic_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_forum_topic_favorites_user
  ON public.forum_topic_favorites (user_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 6. Moderation Flags & Immutable Audit Logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forum_post_flags (
  id             BIGSERIAL PRIMARY KEY,
  post_id        BIGINT NOT NULL REFERENCES public.forum_posts(id) ON DELETE CASCADE,
  topic_id       BIGINT NOT NULL REFERENCES public.forum_topics(id) ON DELETE CASCADE,
  reported_by_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason         TEXT NOT NULL,
  details        TEXT,
  status         TEXT NOT NULL DEFAULT 'open',
  resolved_by_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_forum_flag_reason
    CHECK (reason IN ('spam', 'harassment', 'off_topic', 'inappropriate')),
  CONSTRAINT chk_forum_flag_status
    CHECK (status IN ('open', 'resolved', 'dismissed'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_forum_flags_open_unique
  ON public.forum_post_flags (post_id, reported_by_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_forum_flags_queue
  ON public.forum_post_flags (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.forum_moderation_logs (
  id                   BIGSERIAL PRIMARY KEY,
  action               TEXT NOT NULL,
  actor_id             UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  topic_id             BIGINT NOT NULL,
  topic_title_snapshot TEXT NOT NULL,
  post_id              BIGINT,
  details              TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_forum_moderation_action
    CHECK (action IN (
      'pin', 'unpin', 'lock', 'unlock', 'edit_topic', 'delete_topic',
      'edit_post', 'delete_post', 'visibility_change', 'flag_post',
      'resolve_flag', 'dismiss_flag', 'revoke_invite'
    ))
);

CREATE INDEX IF NOT EXISTS idx_forum_moderation_logs_recent
  ON public.forum_moderation_logs (created_at DESC);

-- -----------------------------------------------------------------------------
-- 7. Gamification (User Stats, Milestone Badges) & Notifications
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forum_user_stats (
  user_id            UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  topics_count       INTEGER NOT NULL DEFAULT 0,
  posts_count        INTEGER NOT NULL DEFAULT 0,
  reactions_received INTEGER NOT NULL DEFAULT 0,
  helpful_received   INTEGER NOT NULL DEFAULT 0,
  bookmarks_received INTEGER NOT NULL DEFAULT 0,
  points             INTEGER NOT NULL DEFAULT 0,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forum_stats_leaderboard
  ON public.forum_user_stats (points DESC, helpful_received DESC, posts_count DESC);

CREATE TABLE IF NOT EXISTS public.forum_user_badges (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  badge_id   TEXT NOT NULL,
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_forum_badge_id
    CHECK (badge_id IN (
      'first_post', 'topic_starter', 'helpful_contributor', 'insightful_voice', 'community_pillar'
    )),
  UNIQUE (user_id, badge_id)
);

CREATE INDEX IF NOT EXISTS idx_forum_user_badges_user
  ON public.forum_user_badges (user_id, awarded_at DESC);

CREATE TABLE IF NOT EXISTS public.forum_notifications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type              TEXT NOT NULL,
  actor_id          UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  topic_id          BIGINT REFERENCES public.forum_topics(id) ON DELETE CASCADE,
  post_id           BIGINT REFERENCES public.forum_posts(id) ON DELETE CASCADE,
  badge_id          TEXT,
  excerpt           TEXT,
  is_read           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_forum_notification_type
    CHECK (type IN ('reply', 'mention', 'private_invite', 'badge_awarded'))
);

CREATE INDEX IF NOT EXISTS idx_forum_notifications_unread
  ON public.forum_notifications (recipient_user_id, is_read, created_at DESC);

-- Recompute points + unlock milestone badges + send badge notifications
CREATE OR REPLACE FUNCTION public.recompute_forum_gamification_for_user(p_user_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_topics_count       INTEGER := 0;
  v_posts_count        INTEGER := 0;
  v_reactions_received INTEGER := 0;
  v_helpful_received   INTEGER := 0;
  v_insight_celebrate  INTEGER := 0;
  v_bookmarks_received INTEGER := 0;
  v_points             INTEGER := 0;
  v_badge              TEXT;
  v_inserted_badge     UUID;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  SELECT COUNT(*) INTO v_topics_count
  FROM public.forum_topics
  WHERE created_by_id = p_user_id AND deleted_at IS NULL;

  SELECT COUNT(*) INTO v_posts_count
  FROM public.forum_posts
  WHERE created_by_id = p_user_id AND deleted_at IS NULL;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE r.reaction_type = 'helpful'),
    COUNT(*) FILTER (WHERE r.reaction_type IN ('insightful', 'celebrate'))
  INTO v_reactions_received, v_helpful_received, v_insight_celebrate
  FROM public.forum_post_reactions r
  JOIN public.forum_posts p ON p.id = r.post_id
  WHERE p.created_by_id = p_user_id AND p.deleted_at IS NULL;

  SELECT COUNT(*) INTO v_bookmarks_received
  FROM public.forum_post_bookmarks b
  JOIN public.forum_posts p ON p.id = b.post_id
  WHERE p.created_by_id = p_user_id AND p.deleted_at IS NULL;

  v_points :=
    v_topics_count * 10 +
    v_posts_count * 5 +
    v_reactions_received * 4 +
    v_helpful_received * 6 +
    v_bookmarks_received * 5;

  INSERT INTO public.forum_user_stats (
    user_id, topics_count, posts_count, reactions_received,
    helpful_received, bookmarks_received, points, updated_at
  )
  VALUES (
    p_user_id, v_topics_count, v_posts_count, v_reactions_received,
    v_helpful_received, v_bookmarks_received, v_points, NOW()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    topics_count = EXCLUDED.topics_count,
    posts_count = EXCLUDED.posts_count,
    reactions_received = EXCLUDED.reactions_received,
    helpful_received = EXCLUDED.helpful_received,
    bookmarks_received = EXCLUDED.bookmarks_received,
    points = EXCLUDED.points,
    updated_at = NOW();

  FOREACH v_badge IN ARRAY ARRAY[
    'first_post', 'topic_starter', 'helpful_contributor', 'insightful_voice', 'community_pillar'
  ] LOOP
    IF (v_badge = 'first_post' AND v_posts_count >= 1)
       OR (v_badge = 'topic_starter' AND v_topics_count >= 1)
       OR (v_badge = 'helpful_contributor' AND v_helpful_received >= 2)
       OR (v_badge = 'insightful_voice' AND v_insight_celebrate >= 2)
       OR (v_badge = 'community_pillar' AND v_points >= 50) THEN
      INSERT INTO public.forum_user_badges (user_id, badge_id)
      VALUES (p_user_id, v_badge)
      ON CONFLICT (user_id, badge_id) DO NOTHING
      RETURNING id INTO v_inserted_badge;

      IF v_inserted_badge IS NOT NULL THEN
        INSERT INTO public.forum_notifications (recipient_user_id, type, badge_id)
        VALUES (p_user_id, 'badge_awarded', v_badge);
      END IF;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_gamification_from_topic_or_post()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.recompute_forum_gamification_for_user(
    COALESCE(NEW.created_by_id, OLD.created_by_id)
  );
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_gamification_from_post_engagement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_author_id UUID;
BEGIN
  SELECT created_by_id INTO v_author_id
  FROM public.forum_posts
  WHERE id = COALESCE(NEW.post_id, OLD.post_id);

  IF v_author_id IS NOT NULL THEN
    PERFORM public.recompute_forum_gamification_for_user(v_author_id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER gamification_on_topic_change
  AFTER INSERT OR UPDATE OF deleted_at OR DELETE ON public.forum_topics
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_gamification_from_topic_or_post();

CREATE TRIGGER gamification_on_post_change
  AFTER INSERT OR UPDATE OF deleted_at OR DELETE ON public.forum_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_gamification_from_topic_or_post();

CREATE TRIGGER gamification_on_reaction_change
  AFTER INSERT OR DELETE ON public.forum_post_reactions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_gamification_from_post_engagement();

CREATE TRIGGER gamification_on_bookmark_change
  AFTER INSERT OR DELETE ON public.forum_post_bookmarks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_gamification_from_post_engagement();

-- -----------------------------------------------------------------------------
-- 8. Phase 3 Row Level Security Policies
-- -----------------------------------------------------------------------------
ALTER TABLE public.forum_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_topic_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_topic_allowed_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_post_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_post_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_topic_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_post_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_moderation_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_user_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_user_badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_notifications ENABLE ROW LEVEL SECURITY;

-- Forum Categories
CREATE POLICY "forum_categories_select_all"
  ON public.forum_categories FOR SELECT
  USING (TRUE);

CREATE POLICY "forum_categories_mod_manage"
  ON public.forum_categories FOR ALL
  TO authenticated
  USING (public.is_forum_moderator())
  WITH CHECK (public.is_forum_moderator());

-- Forum Topics
CREATE POLICY "forum_topics_select_visible"
  ON public.forum_topics FOR SELECT
  USING (public.can_access_forum_topic(id));

CREATE POLICY "forum_topics_insert_active"
  ON public.forum_topics FOR INSERT
  TO authenticated
  WITH CHECK (created_by_id = auth.uid() AND public.current_user_is_active());

CREATE POLICY "forum_topics_update_owner_or_mod"
  ON public.forum_topics FOR UPDATE
  TO authenticated
  USING ((created_by_id = auth.uid() AND deleted_at IS NULL) OR public.is_forum_moderator())
  WITH CHECK (created_by_id = auth.uid() OR public.is_forum_moderator());

CREATE POLICY "forum_topics_delete_owner_or_mod"
  ON public.forum_topics FOR DELETE
  TO authenticated
  USING (created_by_id = auth.uid() OR public.is_forum_moderator());

-- Invitations & Allowed Groups
CREATE POLICY "forum_invites_select_involved"
  ON public.forum_topic_invitations FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR invited_by_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.forum_topics t
      WHERE t.id = topic_id AND (t.created_by_id = auth.uid() OR public.is_forum_moderator())
    )
  );

CREATE POLICY "forum_invites_manage_topic_owner_or_mod"
  ON public.forum_topic_invitations FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.forum_topics t
      WHERE t.id = topic_id AND (t.created_by_id = auth.uid() OR public.is_forum_moderator())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.forum_topics t
      WHERE t.id = topic_id AND (t.created_by_id = auth.uid() OR public.is_forum_moderator())
    )
  );

CREATE POLICY "forum_allowed_groups_select_visible"
  ON public.forum_topic_allowed_groups FOR SELECT
  TO authenticated
  USING (public.can_access_forum_topic(topic_id));

CREATE POLICY "forum_allowed_groups_manage_owner_or_mod"
  ON public.forum_topic_allowed_groups FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.forum_topics t
      WHERE t.id = topic_id AND (t.created_by_id = auth.uid() OR public.is_forum_moderator())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.forum_topics t
      WHERE t.id = topic_id AND (t.created_by_id = auth.uid() OR public.is_forum_moderator())
    )
  );

-- Forum Posts
CREATE POLICY "forum_posts_select_visible"
  ON public.forum_posts FOR SELECT
  USING (deleted_at IS NULL AND public.can_access_forum_topic(topic_id));

CREATE POLICY "forum_posts_insert_unlocked_accessible"
  ON public.forum_posts FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by_id = auth.uid()
    AND public.current_user_is_active()
    AND public.can_access_forum_topic(topic_id)
    AND EXISTS (
      SELECT 1 FROM public.forum_topics t
      WHERE t.id = topic_id AND t.deleted_at IS NULL AND t.is_locked = FALSE
    )
  );

CREATE POLICY "forum_posts_update_author_window_or_mod"
  ON public.forum_posts FOR UPDATE
  TO authenticated
  USING (
    deleted_at IS NULL
    AND (
      public.is_forum_moderator()
      OR (created_by_id = auth.uid() AND NOW() - created_at <= INTERVAL '60 seconds')
    )
  )
  WITH CHECK (
    public.is_forum_moderator() OR created_by_id = auth.uid()
  );

CREATE POLICY "forum_posts_delete_author_window_or_mod"
  ON public.forum_posts FOR DELETE
  TO authenticated
  USING (
    public.is_forum_moderator()
    OR (created_by_id = auth.uid() AND NOW() - created_at <= INTERVAL '60 seconds')
  );

-- Reactions, Bookmarks & Favorites
CREATE POLICY "forum_reactions_select_visible"
  ON public.forum_post_reactions FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.forum_posts p
      WHERE p.id = post_id AND p.deleted_at IS NULL AND public.can_access_forum_topic(p.topic_id)
    )
  );

CREATE POLICY "forum_reactions_manage_own"
  ON public.forum_post_reactions FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND public.current_user_is_active()
    AND EXISTS (
      SELECT 1 FROM public.forum_posts p
      WHERE p.id = post_id AND p.deleted_at IS NULL AND public.can_access_forum_topic(p.topic_id)
    )
  );

CREATE POLICY "forum_bookmarks_owner_all"
  ON public.forum_post_bookmarks FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.forum_posts p
      WHERE p.id = post_id AND p.deleted_at IS NULL AND public.can_access_forum_topic(p.topic_id)
    )
  );

CREATE POLICY "forum_favorites_owner_all"
  ON public.forum_topic_favorites FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND public.can_access_forum_topic(topic_id));

-- Flags & Moderation Logs
CREATE POLICY "forum_flags_insert_own"
  ON public.forum_post_flags FOR INSERT
  TO authenticated
  WITH CHECK (reported_by_id = auth.uid() AND public.current_user_is_active());

CREATE POLICY "forum_flags_select_reporter_or_mod"
  ON public.forum_post_flags FOR SELECT
  TO authenticated
  USING (reported_by_id = auth.uid() OR public.is_forum_moderator());

CREATE POLICY "forum_flags_mod_update"
  ON public.forum_post_flags FOR UPDATE
  TO authenticated
  USING (public.is_forum_moderator())
  WITH CHECK (public.is_forum_moderator());

CREATE POLICY "forum_moderation_logs_mod_select"
  ON public.forum_moderation_logs FOR SELECT
  TO authenticated
  USING (public.is_forum_moderator());

CREATE POLICY "forum_moderation_logs_mod_insert"
  ON public.forum_moderation_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_forum_moderator() OR actor_id = auth.uid());

-- Gamification & Notifications
CREATE POLICY "forum_user_stats_public_select"
  ON public.forum_user_stats FOR SELECT
  USING (TRUE);

CREATE POLICY "forum_user_badges_public_select"
  ON public.forum_user_badges FOR SELECT
  USING (TRUE);

CREATE POLICY "forum_notifications_recipient_select_update"
  ON public.forum_notifications FOR SELECT
  TO authenticated
  USING (recipient_user_id = auth.uid());

CREATE POLICY "forum_notifications_recipient_mark_read"
  ON public.forum_notifications FOR UPDATE
  TO authenticated
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

COMMIT;
