-- =============================================================================
-- Migration 0001: Phase 1 — Foundation, Extensions, Identity & Dictionary Core
-- Target: PostgreSQL 15+ (Supabase compatible, portable standard SQL/PLpgSQL)
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Extensions & Immutable Helpers
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Immutable wrapper required for generated tsvector columns & functional indexes
CREATE OR REPLACE FUNCTION public.immutable_unaccent(input_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
STRICT
AS $$
  SELECT public.unaccent('public.unaccent', input_text);
$$;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.trg_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Languages & Global Dictionary Settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.languages (
  id                  SERIAL PRIMARY KEY,
  code                TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL,
  native_name         TEXT NOT NULL,
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  freq_med_threshold  INTEGER NOT NULL DEFAULT 45,
  freq_high_threshold INTEGER NOT NULL DEFAULT 120,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at          TIMESTAMPTZ,
  CONSTRAINT chk_languages_code_format
    CHECK (code ~ '^[a-z0-9-]{2,8}$'),
  CONSTRAINT chk_languages_name_nonempty
    CHECK (char_length(trim(name)) > 0 AND char_length(trim(native_name)) > 0),
  CONSTRAINT chk_languages_thresholds
    CHECK (freq_med_threshold > 0 AND freq_high_threshold > freq_med_threshold)
);

CREATE TRIGGER set_languages_updated_at
  BEFORE UPDATE ON public.languages
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

-- Prevent deactivating or deleting the last active language
CREATE OR REPLACE FUNCTION public.trg_guard_last_active_language()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  remaining_active INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_active AND OLD.deleted_at IS NULL THEN
      SELECT COUNT(*) INTO remaining_active
      FROM public.languages
      WHERE id <> OLD.id AND is_active = TRUE AND deleted_at IS NULL;
      IF remaining_active = 0 THEN
        RAISE EXCEPTION 'Cannot delete the last active dictionary language'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF (NEW.is_active = FALSE OR NEW.deleted_at IS NOT NULL)
     AND OLD.is_active = TRUE
     AND OLD.deleted_at IS NULL THEN
    SELECT COUNT(*) INTO remaining_active
    FROM public.languages
    WHERE id <> OLD.id AND is_active = TRUE AND deleted_at IS NULL;
    IF remaining_active = 0 THEN
      RAISE EXCEPTION 'At least one active dictionary language is required'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_last_active_language_update
  BEFORE UPDATE ON public.languages
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_last_active_language();

CREATE TRIGGER guard_last_active_language_delete
  BEFORE DELETE ON public.languages
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_last_active_language();

-- -----------------------------------------------------------------------------
-- 3. User Profiles (1:1 with Supabase auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id                    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nickname              TEXT NOT NULL,
  email                 TEXT NOT NULL,
  avatar_path           TEXT,
  avatar_url            TEXT,
  default_language_code TEXT NOT NULL DEFAULT 'en',
  plan_tier             TEXT NOT NULL DEFAULT 'free',
  dictionary_role       TEXT NOT NULL DEFAULT 'user',
  forum_role            TEXT NOT NULL DEFAULT 'user',
  is_superadmin         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ,
  deleted_by_id         UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT chk_profiles_nickname_len
    CHECK (char_length(trim(nickname)) BETWEEN 2 AND 40),
  CONSTRAINT chk_profiles_plan_tier
    CHECK (plan_tier IN ('free', 'paid')),
  CONSTRAINT chk_profiles_dictionary_role
    CHECK (dictionary_role IN ('user', 'editor', 'admin')),
  CONSTRAINT chk_profiles_forum_role
    CHECK (forum_role IN ('user', 'editor', 'admin'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_nickname_unique
  ON public.profiles (lower(nickname));

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_unique
  ON public.profiles (lower(email));

CREATE INDEX IF NOT EXISTS idx_profiles_active_created
  ON public.profiles (created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

-- Automatically provision a profile when a user signs up via Supabase Auth
-- The very first user created in an empty profiles table automatically receives
-- editor roles (dictionary & forum) and superadmin status.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  raw_nick TEXT;
  clean_nick TEXT;
  candidate_nick TEXT;
  suffix INTEGER := 0;
  raw_avatar TEXT;
  is_first_user BOOLEAN := FALSE;
BEGIN
  -- Serialize first-user check so concurrent signups cannot both claim superadmin
  PERFORM pg_advisory_xact_lock(88421001);

  SELECT NOT EXISTS (SELECT 1 FROM public.profiles)
    INTO is_first_user;

  raw_nick := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'nickname'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Member'
  );
  clean_nick := left(regexp_replace(raw_nick, '[^[:alnum:]_.-]', '_', 'g'), 32);
  IF char_length(clean_nick) < 2 THEN
    clean_nick := 'Member';
  END IF;

  candidate_nick := clean_nick;
  WHILE EXISTS (
    SELECT 1 FROM public.profiles WHERE lower(nickname) = lower(candidate_nick)
  ) LOOP
    suffix := suffix + 1;
    candidate_nick := left(clean_nick, 26) || '_' || suffix::text;
  END LOOP;

  raw_avatar := NULLIF(trim(NEW.raw_user_meta_data ->> 'avatar_url'), '');
  IF raw_avatar IS NOT NULL AND raw_avatar !~* '^https?://' THEN
    raw_avatar := NULL;
  END IF;

  INSERT INTO public.profiles (
    id,
    nickname,
    email,
    avatar_url,
    default_language_code,
    dictionary_role,
    forum_role,
    is_superadmin
  )
  VALUES (
    NEW.id,
    candidate_nick,
    COALESCE(NEW.email, candidate_nick || '@users.local'),
    raw_avatar,
    COALESCE(
      NULLIF(lower(trim(NEW.raw_user_meta_data ->> 'default_language_code')), ''),
      'en'
    ),
    CASE WHEN is_first_user THEN 'editor' ELSE 'user' END,
    CASE WHEN is_first_user THEN 'editor' ELSE 'user' END,
    is_first_user
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- -----------------------------------------------------------------------------
-- 4. Singleton Dictionary Settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dictionary_settings (
  id                  SMALLINT PRIMARY KEY DEFAULT 1,
  rolling_window_days INTEGER NOT NULL DEFAULT 30,
  updated_by_id       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_dictionary_settings_singleton
    CHECK (id = 1),
  CONSTRAINT chk_dictionary_settings_window
    CHECK (rolling_window_days BETWEEN 1 AND 365)
);

CREATE TRIGGER set_dictionary_settings_updated_at
  BEFORE UPDATE ON public.dictionary_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. RLS Helper Functions (Isolated Supabase Auth boundary)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.deleted_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.is_dictionary_moderator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.deleted_at IS NULL
      AND (p.dictionary_role IN ('editor', 'admin') OR p.is_superadmin = TRUE)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_forum_moderator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.deleted_at IS NULL
      AND (p.forum_role IN ('editor', 'admin') OR p.is_superadmin = TRUE)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.deleted_at IS NULL
      AND p.is_superadmin = TRUE
  );
$$;

-- -----------------------------------------------------------------------------
-- 6. Dictionary Words, Meanings & Word of the Day
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.words (
  id               BIGSERIAL PRIMARY KEY,
  word             TEXT NOT NULL,
  length           INTEGER GENERATED ALWAYS AS (char_length(word)) STORED,
  language_code    TEXT NOT NULL REFERENCES public.languages(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  status           TEXT NOT NULL DEFAULT 'approved',
  rolling_hits_30d INTEGER NOT NULL DEFAULT 0,
  created_by_id    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at       TIMESTAMPTZ,
  CONSTRAINT chk_words_nonempty
    CHECK (char_length(trim(word)) BETWEEN 1 AND 64),
  CONSTRAINT chk_words_status
    CHECK (status IN ('pending', 'approved', 'declined')),
  CONSTRAINT chk_words_hits_nonneg
    CHECK (rolling_hits_30d >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_words_lang_word_unique
  ON public.words (language_code, lower(word))
  WHERE deleted_at IS NULL;

-- Trigram GIN index powering wildcard regex (`~*`) & fuzzy similarity (`<->`)
CREATE INDEX IF NOT EXISTS idx_words_word_trgm
  ON public.words
  USING GIN (lower(public.immutable_unaccent(word)) gin_trgm_ops)
  WHERE deleted_at IS NULL AND status = 'approved';

-- Composite B-tree index for length, frequency tier filtering, and sorting
CREATE INDEX IF NOT EXISTS idx_words_filter_sort
  ON public.words (language_code, length, rolling_hits_30d DESC, word ASC)
  WHERE deleted_at IS NULL AND status = 'approved';

CREATE TRIGGER set_words_updated_at
  BEFORE UPDATE ON public.words
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

CREATE TABLE IF NOT EXISTS public.word_meanings (
  id            BIGSERIAL PRIMARY KEY,
  word_id       BIGINT NOT NULL REFERENCES public.words(id) ON DELETE CASCADE,
  meaning       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'approved',
  created_by_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ,
  CONSTRAINT chk_word_meanings_nonempty
    CHECK (char_length(trim(meaning)) BETWEEN 1 AND 500),
  CONSTRAINT chk_word_meanings_status
    CHECK (status IN ('pending', 'approved', 'declined'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_word_meanings_unique_per_word
  ON public.word_meanings (word_id, lower(trim(meaning)))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_word_meanings_word_id
  ON public.word_meanings (word_id)
  WHERE deleted_at IS NULL AND status = 'approved';

-- Full-text + trigram indexes for clue/meaning keyword search & exclude terms
CREATE INDEX IF NOT EXISTS idx_word_meanings_fts
  ON public.word_meanings
  USING GIN (to_tsvector('simple', public.immutable_unaccent(meaning)))
  WHERE deleted_at IS NULL AND status = 'approved';

CREATE INDEX IF NOT EXISTS idx_word_meanings_trgm
  ON public.word_meanings
  USING GIN (lower(public.immutable_unaccent(meaning)) gin_trgm_ops)
  WHERE deleted_at IS NULL AND status = 'approved';

CREATE TRIGGER set_word_meanings_updated_at
  BEFORE UPDATE ON public.word_meanings
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_updated_at();

CREATE TABLE IF NOT EXISTS public.word_of_the_day (
  id            SERIAL PRIMARY KEY,
  active_date   DATE NOT NULL,
  language_code TEXT NOT NULL REFERENCES public.languages(code) ON UPDATE CASCADE ON DELETE CASCADE,
  word_id       BIGINT REFERENCES public.words(id) ON DELETE SET NULL,
  word          TEXT NOT NULL,
  meaning_en    TEXT NOT NULL,
  meaning_sl    TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (active_date, language_code)
);

CREATE INDEX IF NOT EXISTS idx_word_of_the_day_latest
  ON public.word_of_the_day (active_date DESC, language_code);

-- -----------------------------------------------------------------------------
-- 7. Phase 1 Row Level Security Policies
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.languages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dictionary_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.words ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.word_meanings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.word_of_the_day ENABLE ROW LEVEL SECURITY;

-- Profiles: public can view active member display info; owner edits safe fields; superadmin manages all
CREATE POLICY "profiles_select_active_or_superadmin"
  ON public.profiles FOR SELECT
  USING (deleted_at IS NULL OR public.is_superadmin() OR id = auth.uid());

CREATE OR REPLACE FUNCTION public.current_user_roles_unchanged(
  p_plan_tier       TEXT,
  p_dictionary_role TEXT,
  p_forum_role      TEXT,
  p_is_superadmin   BOOLEAN
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.deleted_at IS NULL
      AND p.plan_tier = p_plan_tier
      AND p.dictionary_role = p_dictionary_role
      AND p.forum_role = p_forum_role
      AND p.is_superadmin = p_is_superadmin
  );
$$;

CREATE POLICY "profiles_update_self_safe"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() AND deleted_at IS NULL)
  WITH CHECK (
    id = auth.uid()
    AND deleted_at IS NULL
    AND public.current_user_roles_unchanged(
      plan_tier,
      dictionary_role,
      forum_role,
      is_superadmin
    )
  );

CREATE POLICY "profiles_admin_all"
  ON public.profiles FOR ALL
  TO authenticated
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

-- Languages: everyone reads active languages; dictionary admins/superadmins manage
CREATE POLICY "languages_select_active_or_mod"
  ON public.languages FOR SELECT
  USING ((is_active = TRUE AND deleted_at IS NULL) OR public.is_dictionary_moderator());

CREATE POLICY "languages_mod_manage"
  ON public.languages FOR ALL
  TO authenticated
  USING (public.is_dictionary_moderator())
  WITH CHECK (public.is_dictionary_moderator());

-- Dictionary Settings: public read; dictionary moderators/admins update
CREATE POLICY "dictionary_settings_select_all"
  ON public.dictionary_settings FOR SELECT
  USING (TRUE);

CREATE POLICY "dictionary_settings_mod_update"
  ON public.dictionary_settings FOR ALL
  TO authenticated
  USING (public.is_dictionary_moderator())
  WITH CHECK (public.is_dictionary_moderator());

-- Words & Meanings: everyone reads approved active entries; dictionary moderators manage all
CREATE POLICY "words_select_approved_or_mod"
  ON public.words FOR SELECT
  USING ((deleted_at IS NULL AND status = 'approved') OR public.is_dictionary_moderator());

CREATE POLICY "words_mod_manage"
  ON public.words FOR ALL
  TO authenticated
  USING (public.is_dictionary_moderator())
  WITH CHECK (public.is_dictionary_moderator());

CREATE POLICY "word_meanings_select_approved_or_mod"
  ON public.word_meanings FOR SELECT
  USING ((deleted_at IS NULL AND status = 'approved') OR public.is_dictionary_moderator());

CREATE POLICY "word_meanings_mod_manage"
  ON public.word_meanings FOR ALL
  TO authenticated
  USING (public.is_dictionary_moderator())
  WITH CHECK (public.is_dictionary_moderator());

-- Word of the Day: public read; dictionary moderators manage
CREATE POLICY "wotd_select_all"
  ON public.word_of_the_day FOR SELECT
  USING (TRUE);

CREATE POLICY "wotd_mod_manage"
  ON public.word_of_the_day FOR ALL
  TO authenticated
  USING (public.is_dictionary_moderator())
  WITH CHECK (public.is_dictionary_moderator());

COMMIT;
