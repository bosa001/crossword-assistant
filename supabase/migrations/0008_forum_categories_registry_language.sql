-- =============================================================================
-- Migration 0008: Forum Categories Registry (Superadmin-Only & Language-Scoped)
-- Depends on: 0003_phase3_forum_moderation_gamification.sql
--             0005_languages_registry_superadmin.sql
--             0007_fix_profiles_admin_rls.sql
-- =============================================================================

BEGIN;

-- 1. Add language_code column referencing public.languages(code)
ALTER TABLE public.forum_categories
  ADD COLUMN IF NOT EXISTS language_code TEXT NOT NULL DEFAULT 'en';

UPDATE public.forum_categories
SET language_code = 'en'
WHERE language_code IS NULL OR char_length(trim(language_code)) = 0;

DO $$
BEGIN
  ALTER TABLE public.forum_categories
    ADD CONSTRAINT fk_forum_categories_language_code
    FOREIGN KEY (language_code)
    REFERENCES public.languages(code)
    ON UPDATE CASCADE
    ON DELETE RESTRICT;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. Replace global slug uniqueness with per-language (language_code, slug) uniqueness
ALTER TABLE public.forum_categories
  DROP CONSTRAINT IF EXISTS forum_categories_slug_key;

DO $$
BEGIN
  ALTER TABLE public.forum_categories
    ADD CONSTRAINT uq_forum_categories_lang_slug
    UNIQUE (language_code, slug);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_forum_categories_lang_sort
  ON public.forum_categories (language_code, sort_order, id);

-- 3. Restrict forum_categories mutations exclusively to Superadmins (public SELECT remains)
GRANT SELECT ON public.forum_categories TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.forum_categories TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.forum_categories_id_seq TO authenticated;

DROP POLICY IF EXISTS "forum_categories_mod_manage" ON public.forum_categories;
DROP POLICY IF EXISTS "forum_categories_superadmin_manage" ON public.forum_categories;

CREATE POLICY "forum_categories_superadmin_manage"
  ON public.forum_categories FOR ALL
  TO authenticated
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

COMMIT;
