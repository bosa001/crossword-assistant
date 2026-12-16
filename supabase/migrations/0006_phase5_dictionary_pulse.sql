-- =============================================================================
-- Migration 0006: Phase 5 — Dictionary Pulse Per-Language Rollups & RPCs
-- Depends on: 0001, 0002, 0004
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Summary Tables Separated by Language
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dictionary_pulse_totals (
  language_code        TEXT PRIMARY KEY
                       REFERENCES public.languages(code)
                       ON UPDATE CASCADE
                       ON DELETE CASCADE,
  approved_words_count INTEGER NOT NULL DEFAULT 0,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_pulse_totals_nonneg
    CHECK (approved_words_count >= 0)
);

CREATE TABLE IF NOT EXISTS public.dictionary_pulse_daily (
  stat_date         DATE NOT NULL,
  language_code     TEXT NOT NULL
                    REFERENCES public.languages(code)
                    ON UPDATE CASCADE
                    ON DELETE CASCADE,
  words_added_count INTEGER NOT NULL DEFAULT 0,
  searches_count    INTEGER NOT NULL DEFAULT 0,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (stat_date, language_code),
  CONSTRAINT chk_pulse_daily_nonneg
    CHECK (words_added_count >= 0 AND searches_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_dictionary_pulse_daily_lang_date
  ON public.dictionary_pulse_daily (language_code, stat_date DESC);

-- -----------------------------------------------------------------------------
-- 2. Atomic Adjustment Helpers (Cascade-Safe on Decrements)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_dictionary_pulse_total(
  p_language_code TEXT,
  p_delta         INTEGER
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_language_code IS NULL OR p_delta = 0 THEN
    RETURN;
  END IF;

  IF p_delta > 0 THEN
    INSERT INTO public.dictionary_pulse_totals (
      language_code,
      approved_words_count,
      updated_at
    )
    VALUES (p_language_code, p_delta, NOW())
    ON CONFLICT (language_code) DO UPDATE SET
      approved_words_count = public.dictionary_pulse_totals.approved_words_count + EXCLUDED.approved_words_count,
      updated_at = NOW();
  ELSE
    UPDATE public.dictionary_pulse_totals
    SET
      approved_words_count = GREATEST(0, approved_words_count + p_delta),
      updated_at = NOW()
    WHERE language_code = p_language_code;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_dictionary_pulse_daily(
  p_stat_date      DATE,
  p_language_code  TEXT,
  p_words_delta    INTEGER,
  p_searches_delta INTEGER
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_stat_date IS NULL OR p_language_code IS NULL THEN
    RETURN;
  END IF;

  IF p_words_delta = 0 AND p_searches_delta = 0 THEN
    RETURN;
  END IF;

  IF p_words_delta > 0 OR p_searches_delta > 0 THEN
    INSERT INTO public.dictionary_pulse_daily (
      stat_date,
      language_code,
      words_added_count,
      searches_count,
      updated_at
    )
    VALUES (
      p_stat_date,
      p_language_code,
      GREATEST(0, p_words_delta),
      GREATEST(0, p_searches_delta),
      NOW()
    )
    ON CONFLICT (stat_date, language_code) DO UPDATE SET
      words_added_count = GREATEST(0, public.dictionary_pulse_daily.words_added_count + p_words_delta),
      searches_count    = GREATEST(0, public.dictionary_pulse_daily.searches_count + p_searches_delta),
      updated_at        = NOW();
  ELSE
    UPDATE public.dictionary_pulse_daily
    SET
      words_added_count = GREATEST(0, words_added_count + p_words_delta),
      searches_count    = GREATEST(0, searches_count + p_searches_delta),
      updated_at        = NOW()
    WHERE stat_date = p_stat_date
      AND language_code = p_language_code;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Automatic Triggers on Words, Community Word Submissions & Search Logs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_sync_pulse_from_words()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_active BOOLEAN := FALSE;
  v_new_active BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_new_active := (NEW.status = 'approved' AND NEW.deleted_at IS NULL);
    IF v_new_active THEN
      PERFORM public.adjust_dictionary_pulse_total(NEW.language_code, 1);
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    v_old_active := (OLD.status = 'approved' AND OLD.deleted_at IS NULL);
    IF v_old_active THEN
      PERFORM public.adjust_dictionary_pulse_total(OLD.language_code, -1);
    END IF;
    RETURN OLD;
  ELSE
    v_old_active := (OLD.status = 'approved' AND OLD.deleted_at IS NULL);
    v_new_active := (NEW.status = 'approved' AND NEW.deleted_at IS NULL);

    IF v_old_active AND NOT v_new_active THEN
      PERFORM public.adjust_dictionary_pulse_total(OLD.language_code, -1);
    ELSIF NOT v_old_active AND v_new_active THEN
      PERFORM public.adjust_dictionary_pulse_total(NEW.language_code, 1);
    ELSIF v_old_active AND v_new_active AND OLD.language_code <> NEW.language_code THEN
      PERFORM public.adjust_dictionary_pulse_total(OLD.language_code, -1);
      PERFORM public.adjust_dictionary_pulse_total(NEW.language_code, 1);
    END IF;
    RETURN NEW;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS sync_pulse_from_words ON public.words;
CREATE TRIGGER sync_pulse_from_words
  AFTER INSERT OR UPDATE OF status, deleted_at, language_code OR DELETE
  ON public.words
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_pulse_from_words();

CREATE OR REPLACE FUNCTION public.trg_sync_pulse_from_submissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_counted BOOLEAN := FALSE;
  v_new_counted BOOLEAN := FALSE;
  v_old_date    DATE;
  v_new_date    DATE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_new_counted := (NEW.type = 'WORD' AND NEW.status = 'approved');
    IF v_new_counted THEN
      v_new_date := (COALESCE(NEW.reviewed_at, NEW.created_at, NOW()) AT TIME ZONE 'UTC')::date;
      PERFORM public.adjust_dictionary_pulse_daily(v_new_date, NEW.language_code, 1, 0);
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    v_old_counted := (OLD.type = 'WORD' AND OLD.status = 'approved');
    IF v_old_counted THEN
      v_old_date := (COALESCE(OLD.reviewed_at, OLD.created_at, NOW()) AT TIME ZONE 'UTC')::date;
      PERFORM public.adjust_dictionary_pulse_daily(v_old_date, OLD.language_code, -1, 0);
    END IF;
    RETURN OLD;
  ELSE
    v_old_counted := (OLD.type = 'WORD' AND OLD.status = 'approved');
    v_new_counted := (NEW.type = 'WORD' AND NEW.status = 'approved');
    v_old_date := (COALESCE(OLD.reviewed_at, OLD.created_at, NOW()) AT TIME ZONE 'UTC')::date;
    v_new_date := (COALESCE(NEW.reviewed_at, NEW.created_at, NOW()) AT TIME ZONE 'UTC')::date;

    IF v_old_counted AND (
      NOT v_new_counted
      OR OLD.language_code <> NEW.language_code
      OR v_old_date <> v_new_date
    ) THEN
      PERFORM public.adjust_dictionary_pulse_daily(v_old_date, OLD.language_code, -1, 0);
    END IF;

    IF v_new_counted AND (
      NOT v_old_counted
      OR OLD.language_code <> NEW.language_code
      OR v_old_date <> v_new_date
    ) THEN
      PERFORM public.adjust_dictionary_pulse_daily(v_new_date, NEW.language_code, 1, 0);
    END IF;

    RETURN NEW;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS sync_pulse_from_submissions ON public.dictionary_submissions;
CREATE TRIGGER sync_pulse_from_submissions
  AFTER INSERT OR UPDATE OF type, status, language_code, reviewed_at OR DELETE
  ON public.dictionary_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_pulse_from_submissions();

CREATE OR REPLACE FUNCTION public.trg_sync_pulse_from_search_logs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_date DATE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_date := (COALESCE(NEW.created_at, NOW()) AT TIME ZONE 'UTC')::date;
    PERFORM public.adjust_dictionary_pulse_daily(v_date, NEW.language_code, 0, 1);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    v_date := (COALESCE(OLD.created_at, NOW()) AT TIME ZONE 'UTC')::date;
    PERFORM public.adjust_dictionary_pulse_daily(v_date, OLD.language_code, 0, -1);
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS sync_pulse_from_search_logs ON public.search_logs;
CREATE TRIGGER sync_pulse_from_search_logs
  AFTER INSERT OR DELETE
  ON public.search_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_pulse_from_search_logs();

-- -----------------------------------------------------------------------------
-- 4. Backfill Existing Counts Idempotently
-- -----------------------------------------------------------------------------
INSERT INTO public.dictionary_pulse_totals (language_code, approved_words_count, updated_at)
SELECT
  l.code,
  COALESCE(w.cnt, 0)::integer,
  NOW()
FROM public.languages l
LEFT JOIN (
  SELECT language_code, COUNT(*)::integer AS cnt
  FROM public.words
  WHERE status = 'approved' AND deleted_at IS NULL
  GROUP BY language_code
) w ON w.language_code = l.code
ON CONFLICT (language_code) DO UPDATE SET
  approved_words_count = EXCLUDED.approved_words_count,
  updated_at = NOW();

INSERT INTO public.dictionary_pulse_daily (
  stat_date,
  language_code,
  words_added_count,
  searches_count,
  updated_at
)
SELECT
  COALESCE(sub.stat_date, sl.stat_date) AS stat_date,
  COALESCE(sub.language_code, sl.language_code) AS language_code,
  COALESCE(sub.cnt, 0)::integer AS words_added_count,
  COALESCE(sl.cnt, 0)::integer AS searches_count,
  NOW()
FROM (
  SELECT
    (COALESCE(reviewed_at, created_at) AT TIME ZONE 'UTC')::date AS stat_date,
    language_code,
    COUNT(*)::integer AS cnt
  FROM public.dictionary_submissions
  WHERE type = 'WORD' AND status = 'approved'
  GROUP BY 1, 2
) sub
FULL OUTER JOIN (
  SELECT
    (created_at AT TIME ZONE 'UTC')::date AS stat_date,
    language_code,
    COUNT(*)::integer AS cnt
  FROM public.search_logs
  GROUP BY 1, 2
) sl
  ON sl.stat_date = sub.stat_date
 AND sl.language_code = sub.language_code
ON CONFLICT (stat_date, language_code) DO UPDATE SET
  words_added_count = EXCLUDED.words_added_count,
  searches_count    = EXCLUDED.searches_count,
  updated_at        = NOW();

-- -----------------------------------------------------------------------------
-- 5. Row Level Security (Public Read of Aggregate Counts Only; No Direct Writes)
-- -----------------------------------------------------------------------------
ALTER TABLE public.dictionary_pulse_totals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dictionary_pulse_daily ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pulse_totals_select_all" ON public.dictionary_pulse_totals;
CREATE POLICY "pulse_totals_select_all"
  ON public.dictionary_pulse_totals FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "pulse_daily_select_all" ON public.dictionary_pulse_daily;
CREATE POLICY "pulse_daily_select_all"
  ON public.dictionary_pulse_daily FOR SELECT
  USING (TRUE);

-- -----------------------------------------------------------------------------
-- 6. Public Read & Authenticated/Guest Search Recording RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_dictionary_pulse(
  p_language_code TEXT DEFAULT 'all',
  p_window_days   INTEGER DEFAULT NULL
)
RETURNS TABLE (
  language_code       TEXT,
  total_words         BIGINT,
  words_added_nd      BIGINT,
  searches_nd         BIGINT,
  rolling_window_days INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days       INTEGER;
  v_clean_lang TEXT;
  v_start_date DATE;
BEGIN
  IF p_window_days IS NOT NULL THEN
    v_days := LEAST(365, GREATEST(1, p_window_days));
  ELSE
    SELECT s.rolling_window_days INTO v_days
    FROM public.dictionary_settings s
    WHERE s.id = 1;
    v_days := LEAST(365, GREATEST(1, COALESCE(v_days, 30)));
  END IF;

  v_clean_lang := COALESCE(NULLIF(lower(trim(p_language_code)), ''), 'all');
  v_start_date := ((NOW() AT TIME ZONE 'UTC')::date - (v_days - 1));

  IF v_clean_lang = 'all' THEN
    RETURN QUERY
    SELECT
      'all'::text AS language_code,
      COALESCE((
        SELECT SUM(t.approved_words_count)::bigint
        FROM public.dictionary_pulse_totals t
        JOIN public.languages l ON l.code = t.language_code
        WHERE l.is_active = TRUE AND l.deleted_at IS NULL
      ), 0::bigint) AS total_words,
      COALESCE((
        SELECT SUM(d.words_added_count)::bigint
        FROM public.dictionary_pulse_daily d
        JOIN public.languages l ON l.code = d.language_code
        WHERE l.is_active = TRUE
          AND l.deleted_at IS NULL
          AND d.stat_date >= v_start_date
      ), 0::bigint) AS words_added_nd,
      COALESCE((
        SELECT SUM(d.searches_count)::bigint
        FROM public.dictionary_pulse_daily d
        JOIN public.languages l ON l.code = d.language_code
        WHERE l.is_active = TRUE
          AND l.deleted_at IS NULL
          AND d.stat_date >= v_start_date
      ), 0::bigint) AS searches_nd,
      v_days AS rolling_window_days;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    v_clean_lang AS language_code,
    COALESCE((
      SELECT SUM(t.approved_words_count)::bigint
      FROM public.dictionary_pulse_totals t
      JOIN public.languages l ON l.code = t.language_code
      WHERE l.code = v_clean_lang
        AND l.deleted_at IS NULL
    ), 0::bigint) AS total_words,
    COALESCE((
      SELECT SUM(d.words_added_count)::bigint
      FROM public.dictionary_pulse_daily d
      JOIN public.languages l ON l.code = d.language_code
      WHERE l.code = v_clean_lang
        AND l.deleted_at IS NULL
        AND d.stat_date >= v_start_date
    ), 0::bigint) AS words_added_nd,
    COALESCE((
      SELECT SUM(d.searches_count)::bigint
      FROM public.dictionary_pulse_daily d
      JOIN public.languages l ON l.code = d.language_code
      WHERE l.code = v_clean_lang
        AND l.deleted_at IS NULL
        AND d.stat_date >= v_start_date
    ), 0::bigint) AS searches_nd,
    v_days AS rolling_window_days;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_dictionary_search(
  p_language_code       TEXT,
  p_query_text          TEXT,
  p_guest_fingerprint   TEXT DEFAULT NULL,
  p_result_count        INTEGER DEFAULT 0,
  p_pulse_language_code TEXT DEFAULT NULL
)
RETURNS TABLE (
  language_code       TEXT,
  total_words         BIGINT,
  words_added_nd      BIGINT,
  searches_nd         BIGINT,
  rolling_window_days INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lang         TEXT;
  v_query        TEXT;
  v_uid          UUID;
  v_fingerprint  TEXT;
  v_result_count INTEGER;
  v_pulse_lang   TEXT;
BEGIN
  v_lang := lower(trim(COALESCE(p_language_code, '')));
  IF v_lang = '' OR NOT EXISTS (
    SELECT 1
    FROM public.languages l
    WHERE l.code = v_lang
      AND l.is_active = TRUE
      AND l.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Invalid or inactive dictionary language'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  v_query := left(trim(COALESCE(p_query_text, '')), 120);
  IF char_length(v_query) < 1 THEN
    RAISE EXCEPTION 'Search query text is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_uid := auth.uid();
  IF v_uid IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = v_uid AND p.deleted_at IS NULL
  ) THEN
    v_uid := NULL;
  END IF;

  IF v_uid IS NULL THEN
    v_fingerprint := NULLIF(left(trim(COALESCE(p_guest_fingerprint, '')), 128), '');
  ELSE
    v_fingerprint := NULL;
  END IF;

  v_result_count := GREATEST(0, COALESCE(p_result_count, 0));

  INSERT INTO public.search_logs (
    user_id,
    guest_fingerprint,
    language_code,
    query_text,
    matched_word_id,
    result_count
  )
  VALUES (
    v_uid,
    v_fingerprint,
    v_lang,
    v_query,
    NULL,
    v_result_count
  );

  v_pulse_lang := COALESCE(NULLIF(lower(trim(p_pulse_language_code)), ''), v_lang);
  RETURN QUERY SELECT * FROM public.get_dictionary_pulse(v_pulse_lang, NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_dictionary_pulse_total(TEXT, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.adjust_dictionary_pulse_daily(DATE, TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_dictionary_pulse(TEXT, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_dictionary_search(TEXT, TEXT, TEXT, INTEGER, TEXT) TO anon, authenticated;

COMMIT;
