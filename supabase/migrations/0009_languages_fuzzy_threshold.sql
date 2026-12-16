-- =============================================================================
-- Migration 0009: Per-Language Fuzzy Match Percentage Threshold
-- Depends on: 0001_phase1_foundation_identity_dictionary.sql
-- =============================================================================

BEGIN;

ALTER TABLE public.languages
  ADD COLUMN IF NOT EXISTS fuzzy_threshold INTEGER NOT NULL DEFAULT 25;

DO $$
BEGIN
  ALTER TABLE public.languages
    ADD CONSTRAINT chk_languages_fuzzy_threshold
    CHECK (fuzzy_threshold >= 1 AND fuzzy_threshold <= 100);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

COMMIT;
