-- =============================================================================
-- Migration 0004: Phase 4 — Storage Buckets, Attachments, Rollups & Ops Tables
-- Depends on: 0001, 0002, 0003
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Forum Image Attachments (Linked to `forum-attachments` Bucket)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forum_attachments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id      BIGINT REFERENCES public.forum_posts(id) ON DELETE CASCADE,
  topic_id     BIGINT REFERENCES public.forum_topics(id) ON DELETE CASCADE,
  uploader_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  bucket_id    TEXT NOT NULL DEFAULT 'forum-attachments',
  storage_path TEXT NOT NULL UNIQUE,
  mime_type    TEXT NOT NULL,
  byte_size    INTEGER NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_forum_attachments_bucket
    CHECK (bucket_id = 'forum-attachments'),
  CONSTRAINT chk_forum_attachments_mime
    CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  CONSTRAINT chk_forum_attachments_size
    CHECK (byte_size > 0 AND byte_size <= 5242880)
);

CREATE INDEX IF NOT EXISTS idx_forum_attachments_post
  ON public.forum_attachments (post_id)
  WHERE post_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_forum_attachments_uploader
  ON public.forum_attachments (uploader_id, created_at DESC);

ALTER TABLE public.forum_attachments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "forum_attachments_select_visible"
  ON public.forum_attachments FOR SELECT
  TO authenticated
  USING (
    uploader_id = auth.uid()
    OR (topic_id IS NOT NULL AND public.can_access_forum_topic(topic_id))
    OR public.is_forum_moderator()
  );

CREATE POLICY "forum_attachments_insert_owner"
  ON public.forum_attachments FOR INSERT
  TO authenticated
  WITH CHECK (uploader_id = auth.uid() AND public.current_user_is_active());

CREATE POLICY "forum_attachments_delete_owner_or_mod"
  ON public.forum_attachments FOR DELETE
  TO authenticated
  USING (uploader_id = auth.uid() OR public.is_forum_moderator());

-- -----------------------------------------------------------------------------
-- 2. Subscription Audit Events (Server-Driven Pro Plan Upgrades)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_events (
  id         BIGSERIAL PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_tier  TEXT NOT NULL CHECK (plan_tier IN ('free', 'paid')),
  source     TEXT NOT NULL,
  external_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_events_user
  ON public.subscription_events (user_id, created_at DESC);

ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "subscription_events_select_own_or_superadmin"
  ON public.subscription_events FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_superadmin());

-- -----------------------------------------------------------------------------
-- 3. Operational Tables: Background Jobs & Security Monitoring Events
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.forum_background_jobs (
  id              TEXT PRIMARY KEY,
  type            TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'queued',
  payload_summary TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at    TIMESTAMPTZ,
  CONSTRAINT chk_forum_bg_job_type
    CHECK (type IN ('recompute_gamification', 'sync_search_index', 'dispatch_notifications')),
  CONSTRAINT chk_forum_bg_job_status
    CHECK (status IN ('queued', 'completed', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_forum_background_jobs_status
  ON public.forum_background_jobs (status, created_at DESC);

ALTER TABLE public.forum_background_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "forum_background_jobs_superadmin_select"
  ON public.forum_background_jobs FOR SELECT
  TO authenticated
  USING (public.is_superadmin());

CREATE TABLE IF NOT EXISTS public.security_events (
  id          BIGSERIAL PRIMARY KEY,
  type        TEXT NOT NULL,
  severity    TEXT NOT NULL DEFAULT 'medium',
  source      TEXT NOT NULL,
  detail      TEXT NOT NULL,
  path        TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_security_event_type
    CHECK (type IN (
      'injection_blocked', 'invalid_input', 'unsafe_url', 'unsafe_redirect',
      'invalid_upload', 'storage_tamper', 'csp_violation', 'rate_limit', 'runtime_error'
    )),
  CONSTRAINT chk_security_event_severity
    CHECK (severity IN ('low', 'medium', 'high'))
);

CREATE INDEX IF NOT EXISTS idx_security_events_recent
  ON public.security_events (received_at DESC, severity);

ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "security_events_superadmin_select"
  ON public.security_events FOR SELECT
  TO authenticated
  USING (public.is_superadmin());

-- -----------------------------------------------------------------------------
-- 4. Rolling Frequency Aggregation & Guest Demo Quota Functions
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_word_rolling_hits()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days        INTEGER := 30;
  v_cutoff      TIMESTAMPTZ;
  v_updated_cnt INTEGER := 0;
BEGIN
  SELECT rolling_window_days INTO v_days
  FROM public.dictionary_settings
  WHERE id = 1;

  v_days := COALESCE(v_days, 30);
  v_cutoff := NOW() - make_interval(days => v_days);

  WITH agg AS (
    SELECT matched_word_id AS word_id, COUNT(*)::integer AS hits
    FROM public.search_logs
    WHERE matched_word_id IS NOT NULL
      AND created_at >= v_cutoff
    GROUP BY matched_word_id
  )
  UPDATE public.words w
  SET rolling_hits_30d = COALESCE(a.hits, 0)
  FROM agg a
  WHERE w.id = a.word_id
    AND w.deleted_at IS NULL;

  GET DIAGNOSTICS v_updated_cnt = ROW_COUNT;
  RETURN v_updated_cnt;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_guest_demo_remaining(p_fingerprint TEXT)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT GREATEST(
    0,
    2 - COALESCE((
      SELECT COUNT(*)::integer
      FROM public.search_logs
      WHERE guest_fingerprint = p_fingerprint
        AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
    ), 0)
  );
$$;

-- -----------------------------------------------------------------------------
-- 5. Supabase Storage Buckets (`avatars` & `forum-attachments`) & RLS Policies
--    Guarded cleanly so plain PostgreSQL instances ignore Supabase Storage DDL.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      (
        'avatars',
        'avatars',
        TRUE,
        2097152,
        ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']
      ),
      (
        'forum-attachments',
        'forum-attachments',
        FALSE,
        5242880,
        ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']
      )
    ON CONFLICT (id) DO UPDATE SET
      public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

    -- Avatars bucket policies (objects stored under `<auth.uid()>/<filename>`)
    EXECUTE 'DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects';
    EXECUTE 'CREATE POLICY "avatars_public_read" ON storage.objects FOR SELECT USING (bucket_id = ''avatars'')';

    EXECUTE 'DROP POLICY IF EXISTS "avatars_owner_insert" ON storage.objects';
    EXECUTE 'CREATE POLICY "avatars_owner_insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = ''avatars'' AND (storage.foldername(name))[1] = auth.uid()::text)';

    EXECUTE 'DROP POLICY IF EXISTS "avatars_owner_update" ON storage.objects';
    EXECUTE 'CREATE POLICY "avatars_owner_update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = ''avatars'' AND (storage.foldername(name))[1] = auth.uid()::text)';

    EXECUTE 'DROP POLICY IF EXISTS "avatars_owner_delete" ON storage.objects';
    EXECUTE 'CREATE POLICY "avatars_owner_delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = ''avatars'' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_superadmin()))';

    -- Forum attachments bucket policies (objects stored under `<auth.uid()>/<filename>`)
    EXECUTE 'DROP POLICY IF EXISTS "forum_attachments_storage_read" ON storage.objects';
    EXECUTE 'CREATE POLICY "forum_attachments_storage_read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = ''forum-attachments'' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_forum_moderator() OR EXISTS (SELECT 1 FROM public.forum_attachments fa WHERE fa.storage_path = name AND (fa.topic_id IS NULL OR public.can_access_forum_topic(fa.topic_id)))))';

    EXECUTE 'DROP POLICY IF EXISTS "forum_attachments_storage_insert" ON storage.objects';
    EXECUTE 'CREATE POLICY "forum_attachments_storage_insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = ''forum-attachments'' AND (storage.foldername(name))[1] = auth.uid()::text AND public.current_user_is_active())';

    EXECUTE 'DROP POLICY IF EXISTS "forum_attachments_storage_delete" ON storage.objects';
    EXECUTE 'CREATE POLICY "forum_attachments_storage_delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = ''forum-attachments'' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_forum_moderator()))';
  END IF;
END
$$;

COMMIT;
