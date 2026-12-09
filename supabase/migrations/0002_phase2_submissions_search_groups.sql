-- =============================================================================
-- Migration 0002: Phase 2 — Dictionary Submissions, Search Analytics & Groups
-- Depends on: 0001_phase1_foundation_identity_dictionary.sql
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Dictionary Submissions & Moderation Workflow
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dictionary_submissions (
  id                BIGSERIAL PRIMARY KEY,
  type              TEXT NOT NULL,
  word              TEXT NOT NULL,
  language_code     TEXT NOT NULL REFERENCES public.languages(code) ON UPDATE CASCADE ON DELETE CASCADE,
  meaning           TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'pending',
  submitted_by_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  existing_word_id  BIGINT REFERENCES public.words(id) ON DELETE SET NULL,
  target_meaning_id BIGINT REFERENCES public.word_meanings(id) ON DELETE SET NULL,
  previous_word     TEXT,
  previous_meaning  TEXT,
  reviewed_by_id    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_submissions_type
    CHECK (type IN (
      'WORD', 'MEANING', 'EDIT_WORD', 'DELETE_WORD', 'EDIT_MEANING', 'DELETE_MEANING'
    )),
  CONSTRAINT chk_submissions_status
    CHECK (status IN ('pending', 'approved', 'declined')),
  CONSTRAINT chk_submissions_word_len
    CHECK (char_length(trim(word)) BETWEEN 1 AND 64),
  CONSTRAINT chk_submissions_meaning_len
    CHECK (char_length(meaning) <= 500)
);

CREATE INDEX IF NOT EXISTS idx_submissions_mod_queue
  ON public.dictionary_submissions (status, language_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_submissions_user_history
  ON public.dictionary_submissions (submitted_by_id, created_at DESC);

-- Partial index specifically supporting the 5/month free-tier quota check
CREATE INDEX IF NOT EXISTS idx_submissions_monthly_quota
  ON public.dictionary_submissions (submitted_by_id, created_at DESC)
  WHERE type IN ('WORD', 'MEANING');

-- Trigger 1: Enforce monthly free-tier quota (5 non-editorial submissions / month)
CREATE OR REPLACE FUNCTION public.trg_check_free_submission_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  user_plan TEXT;
  user_deleted TIMESTAMPTZ;
  month_start TIMESTAMPTZ;
  monthly_count INTEGER;
BEGIN
  -- Editorial changes (EDIT_*, DELETE_*) do not consume the contributor quota
  IF NEW.type NOT IN ('WORD', 'MEANING') THEN
    RETURN NEW;
  END IF;

  SELECT plan_tier, deleted_at
  INTO user_plan, user_deleted
  FROM public.profiles
  WHERE id = NEW.submitted_by_id
  FOR SHARE;

  IF NOT FOUND OR user_deleted IS NOT NULL THEN
    RAISE EXCEPTION 'Active user profile required to submit dictionary entries'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF user_plan = 'paid' THEN
    RETURN NEW;
  END IF;

  month_start := date_trunc('month', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';

  SELECT COUNT(*) INTO monthly_count
  FROM public.dictionary_submissions
  WHERE submitted_by_id = NEW.submitted_by_id
    AND type IN ('WORD', 'MEANING')
    AND created_at >= month_start;

  IF monthly_count >= 5 THEN
    RAISE EXCEPTION 'Free tier monthly dictionary submission limit (5) reached'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER check_free_submission_quota_before_insert
  BEFORE INSERT ON public.dictionary_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_check_free_submission_quota();

-- Trigger 2: Apply approved dictionary submissions atomically into words & word_meanings
CREATE OR REPLACE FUNCTION public.trg_apply_approved_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_word    TEXT;
  v_clean_meaning TEXT;
  v_word_id       BIGINT;
  v_collision_id  BIGINT;
  v_remaining     INTEGER;
BEGIN
  -- Only apply when transitioning into 'approved'
  IF NEW.status <> 'approved' OR (TG_OP = 'UPDATE' AND OLD.status = 'approved') THEN
    RETURN NEW;
  END IF;

  v_clean_word := trim(NEW.word);
  v_clean_meaning := trim(NEW.meaning);

  IF NEW.type IN ('WORD', 'MEANING') THEN
    -- Locate active word by existing_word_id or case-insensitive word + language
    IF NEW.existing_word_id IS NOT NULL THEN
      SELECT id INTO v_word_id
      FROM public.words
      WHERE id = NEW.existing_word_id AND deleted_at IS NULL;
    END IF;

    IF v_word_id IS NULL THEN
      SELECT id INTO v_word_id
      FROM public.words
      WHERE language_code = NEW.language_code
        AND lower(word) = lower(v_clean_word)
        AND deleted_at IS NULL
      LIMIT 1;
    END IF;

    IF v_word_id IS NULL THEN
      INSERT INTO public.words (word, language_code, status, rolling_hits_30d, created_by_id)
      VALUES (v_clean_word, NEW.language_code, 'approved', 0, NEW.submitted_by_id)
      RETURNING id INTO v_word_id;
    END IF;

    IF char_length(v_clean_meaning) > 0 THEN
      INSERT INTO public.word_meanings (word_id, meaning, status, created_by_id)
      VALUES (v_word_id, v_clean_meaning, 'approved', NEW.submitted_by_id)
      ON CONFLICT DO NOTHING;
    END IF;

    RETURN NEW;
  END IF;

  -- Locate target word for editorial operations
  IF NEW.existing_word_id IS NOT NULL THEN
    SELECT id INTO v_word_id
    FROM public.words
    WHERE id = NEW.existing_word_id AND deleted_at IS NULL;
  END IF;

  IF v_word_id IS NULL THEN
    SELECT id INTO v_word_id
    FROM public.words
    WHERE language_code = NEW.language_code
      AND lower(word) = lower(COALESCE(NULLIF(trim(NEW.previous_word), ''), v_clean_word))
      AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  IF v_word_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.type = 'DELETE_WORD' THEN
    UPDATE public.words SET deleted_at = NOW() WHERE id = v_word_id;
    UPDATE public.word_meanings SET deleted_at = NOW() WHERE word_id = v_word_id AND deleted_at IS NULL;

  ELSIF NEW.type = 'EDIT_WORD' AND char_length(v_clean_word) > 0 THEN
    -- Check if renaming collides with an existing word in the same language
    SELECT id INTO v_collision_id
    FROM public.words
    WHERE id <> v_word_id
      AND language_code = NEW.language_code
      AND lower(word) = lower(v_clean_word)
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_collision_id IS NOT NULL THEN
      -- Merge non-duplicate meanings into the collision word and soft-delete old row
      INSERT INTO public.word_meanings (word_id, meaning, status, created_by_id)
      SELECT v_collision_id, m.meaning, 'approved', m.created_by_id
      FROM public.word_meanings m
      WHERE m.word_id = v_word_id AND m.deleted_at IS NULL
      ON CONFLICT DO NOTHING;

      UPDATE public.words SET deleted_at = NOW() WHERE id = v_word_id;
      UPDATE public.word_meanings SET deleted_at = NOW() WHERE word_id = v_word_id AND deleted_at IS NULL;
    ELSE
      UPDATE public.words SET word = v_clean_word WHERE id = v_word_id;
    END IF;

  ELSIF NEW.type = 'EDIT_MEANING' AND char_length(v_clean_meaning) > 0 THEN
    IF NEW.target_meaning_id IS NOT NULL THEN
      UPDATE public.word_meanings
      SET meaning = v_clean_meaning
      WHERE id = NEW.target_meaning_id AND word_id = v_word_id AND deleted_at IS NULL;
    ELSIF NEW.previous_meaning IS NOT NULL THEN
      UPDATE public.word_meanings
      SET meaning = v_clean_meaning
      WHERE word_id = v_word_id
        AND lower(trim(meaning)) = lower(trim(NEW.previous_meaning))
        AND deleted_at IS NULL;
    END IF;

  ELSIF NEW.type = 'DELETE_MEANING' THEN
    IF NEW.target_meaning_id IS NOT NULL THEN
      UPDATE public.word_meanings
      SET deleted_at = NOW()
      WHERE id = NEW.target_meaning_id AND word_id = v_word_id AND deleted_at IS NULL;
    ELSE
      UPDATE public.word_meanings
      SET deleted_at = NOW()
      WHERE word_id = v_word_id
        AND lower(trim(meaning)) = lower(COALESCE(NULLIF(trim(NEW.previous_meaning), ''), v_clean_meaning))
        AND deleted_at IS NULL;
    END IF;

    -- Soft-delete parent word if zero active meanings remain
    SELECT COUNT(*) INTO v_remaining
    FROM public.word_meanings
    WHERE word_id = v_word_id AND deleted_at IS NULL AND status = 'approved';

    IF v_remaining = 0 THEN
      UPDATE public.words SET deleted_at = NOW() WHERE id = v_word_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_approved_submission_after_insert
  AFTER INSERT ON public.dictionary_submissions
  FOR EACH ROW
  WHEN (NEW.status = 'approved')
  EXECUTE FUNCTION public.trg_apply_approved_submission();

CREATE TRIGGER apply_approved_submission_after_update
  AFTER UPDATE OF status ON public.dictionary_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_apply_approved_submission();

-- -----------------------------------------------------------------------------
-- 2. Search Logs, Saved Filter Preferences, Search History & Usage Metrics
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.search_logs (
  id                BIGSERIAL PRIMARY KEY,
  user_id           UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  guest_fingerprint TEXT,
  language_code     TEXT NOT NULL REFERENCES public.languages(code) ON UPDATE CASCADE ON DELETE CASCADE,
  query_text        TEXT NOT NULL,
  matched_word_id   BIGINT REFERENCES public.words(id) ON DELETE SET NULL,
  result_count      INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_search_logs_query_len
    CHECK (char_length(query_text) BETWEEN 1 AND 120),
  CONSTRAINT chk_search_logs_result_nonneg
    CHECK (result_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_search_logs_word_window
  ON public.search_logs (matched_word_id, created_at DESC)
  WHERE matched_word_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_search_logs_guest_daily
  ON public.search_logs (guest_fingerprint, created_at DESC)
  WHERE guest_fingerprint IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_search_logs_created_at
  ON public.search_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS public.search_history (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  signature      TEXT NOT NULL,
  query          TEXT NOT NULL,
  language_code  TEXT NOT NULL,
  exact_length   INTEGER,
  min_freq       INTEGER,
  max_freq       INTEGER,
  exclude_terms  TEXT[] NOT NULL DEFAULT '{}',
  include_fuzzy  BOOLEAN NOT NULL DEFAULT TRUE,
  result_count   INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, signature)
);

CREATE INDEX IF NOT EXISTS idx_search_history_user_recent
  ON public.search_history (user_id, created_at DESC);

-- Cap search_history to 30 most recent distinct signatures per user
CREATE OR REPLACE FUNCTION public.trg_trim_search_history()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  DELETE FROM public.search_history
  WHERE user_id = NEW.user_id
    AND id NOT IN (
      SELECT id
      FROM public.search_history
      WHERE user_id = NEW.user_id
      ORDER BY created_at DESC
      LIMIT 30
    );
  RETURN NEW;
END;
$$;

CREATE TRIGGER trim_search_history_after_insert
  AFTER INSERT ON public.search_history
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_trim_search_history();

CREATE TABLE IF NOT EXISTS public.search_filter_preferences (
  user_id       UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  exact_length  TEXT NOT NULL DEFAULT '',
  min_freq      TEXT NOT NULL DEFAULT '',
  max_freq      TEXT NOT NULL DEFAULT '',
  exclude_input TEXT NOT NULL DEFAULT '',
  include_fuzzy BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_search_filter_preferences_updated_at
  BEFORE UPDATE ON public.search_filter_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

CREATE TABLE IF NOT EXISTS public.user_search_metrics (
  user_id     UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  day_key     DATE NOT NULL DEFAULT CURRENT_DATE,
  today_count INTEGER NOT NULL DEFAULT 0,
  month_key   TEXT NOT NULL DEFAULT to_char(CURRENT_DATE, 'YYYY-MM'),
  month_count INTEGER NOT NULL DEFAULT 0,
  total_count INTEGER NOT NULL DEFAULT 0,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_user_search_metrics_nonneg
    CHECK (today_count >= 0 AND month_count >= 0 AND total_count >= 0)
);

-- Atomic counter increment rolling over day/month keys safely
CREATE OR REPLACE FUNCTION public.increment_user_search_metrics(p_user_id UUID)
RETURNS public.user_search_metrics
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'UTC')::date;
  v_month TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM');
  v_row   public.user_search_metrics;
BEGIN
  INSERT INTO public.user_search_metrics (
    user_id, day_key, today_count, month_key, month_count, total_count
  )
  VALUES (p_user_id, v_today, 1, v_month, 1, 1)
  ON CONFLICT (user_id) DO UPDATE SET
    today_count = CASE
      WHEN public.user_search_metrics.day_key = v_today
        THEN public.user_search_metrics.today_count + 1
      ELSE 1
    END,
    day_key = v_today,
    month_count = CASE
      WHEN public.user_search_metrics.month_key = v_month
        THEN public.user_search_metrics.month_count + 1
      ELSE 1
    END,
    month_key = v_month,
    total_count = public.user_search_metrics.total_count + 1,
    updated_at = NOW()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Reusable User Groups & Membership
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_groups (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_user_groups_name_nonempty
    CHECK (char_length(trim(name)) BETWEEN 1 AND 80)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_groups_owner_name_unique
  ON public.user_groups (owner_id, lower(name));

CREATE INDEX IF NOT EXISTS idx_user_groups_owner_created
  ON public.user_groups (owner_id, created_at DESC);

CREATE TRIGGER set_user_groups_updated_at
  BEFORE UPDATE ON public.user_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

CREATE TABLE IF NOT EXISTS public.user_group_members (
  id       BIGSERIAL PRIMARY KEY,
  group_id UUID NOT NULL REFERENCES public.user_groups(id) ON DELETE CASCADE,
  user_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_group_members_group_id
  ON public.user_group_members (group_id);

CREATE INDEX IF NOT EXISTS idx_user_group_members_user_id
  ON public.user_group_members (user_id);

-- Remove soft-deleted accounts from user groups cleanly
CREATE OR REPLACE FUNCTION public.trg_cascade_profile_soft_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    DELETE FROM public.user_group_members WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cascade_profile_soft_delete ON public.profiles;
CREATE TRIGGER cascade_profile_soft_delete
  AFTER UPDATE OF deleted_at ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_cascade_profile_soft_delete();

-- -----------------------------------------------------------------------------
-- 4. Phase 2 Row Level Security Policies
-- -----------------------------------------------------------------------------
ALTER TABLE public.dictionary_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_filter_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_search_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_group_members ENABLE ROW LEVEL SECURITY;

-- Dictionary Submissions
CREATE POLICY "submissions_select_own_or_mod"
  ON public.dictionary_submissions FOR SELECT
  TO authenticated
  USING (submitted_by_id = auth.uid() OR public.is_dictionary_moderator());

CREATE POLICY "submissions_insert_active_user"
  ON public.dictionary_submissions FOR INSERT
  TO authenticated
  WITH CHECK (
    submitted_by_id = auth.uid()
    AND public.current_user_is_active()
    AND status = 'pending'
    AND (
      type IN ('WORD', 'MEANING')
      OR public.is_dictionary_moderator()
    )
  );

CREATE POLICY "submissions_mod_update"
  ON public.dictionary_submissions FOR UPDATE
  TO authenticated
  USING (public.is_dictionary_moderator())
  WITH CHECK (public.is_dictionary_moderator());

-- Search Logs (written via server API / RPC; mods read aggregates)
CREATE POLICY "search_logs_select_own_or_mod"
  ON public.search_logs FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_dictionary_moderator());

-- Search History & Preferences & Metrics: strictly user-owned
CREATE POLICY "search_history_owner_all"
  ON public.search_history FOR ALL
  TO authenticated
  USING (user_id = auth.uid() AND public.current_user_is_active())
  WITH CHECK (user_id = auth.uid() AND public.current_user_is_active());

CREATE POLICY "search_prefs_owner_all"
  ON public.search_filter_preferences FOR ALL
  TO authenticated
  USING (user_id = auth.uid() AND public.current_user_is_active())
  WITH CHECK (user_id = auth.uid() AND public.current_user_is_active());

CREATE POLICY "search_metrics_owner_select"
  ON public.user_search_metrics FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_superadmin());

-- User Groups & Members
CREATE POLICY "user_groups_select_owner_or_member"
  ON public.user_groups FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_group_members m
      WHERE m.group_id = user_groups.id AND m.user_id = auth.uid()
    )
  );

CREATE POLICY "user_groups_owner_mutate"
  ON public.user_groups FOR ALL
  TO authenticated
  USING (owner_id = auth.uid() AND public.current_user_is_active())
  WITH CHECK (owner_id = auth.uid() AND public.current_user_is_active());

CREATE POLICY "user_group_members_select_owner_or_self"
  ON public.user_group_members FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_groups g
      WHERE g.id = group_id AND g.owner_id = auth.uid()
    )
  );

CREATE POLICY "user_group_members_owner_mutate"
  ON public.user_group_members FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_groups g
      WHERE g.id = group_id AND g.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_groups g
      WHERE g.id = group_id AND g.owner_id = auth.uid()
    )
  );

COMMIT;
