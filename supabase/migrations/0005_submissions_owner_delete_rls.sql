-- =============================================================================
-- Migration 0005: Dictionary Submissions Owner Pending Edit & Delete RLS
-- Depends on: 0002_phase2_submissions_search_groups.sql
-- =============================================================================

BEGIN;

-- Allow active owners to edit their own pending WORD/MEANING submissions
DROP POLICY IF EXISTS "submissions_owner_update_pending" ON public.dictionary_submissions;
CREATE POLICY "submissions_owner_update_pending"
  ON public.dictionary_submissions FOR UPDATE
  TO authenticated
  USING (
    submitted_by_id = auth.uid()
    AND public.current_user_is_active()
    AND status = 'pending'
    AND type IN ('WORD', 'MEANING')
  )
  WITH CHECK (
    submitted_by_id = auth.uid()
    AND public.current_user_is_active()
    AND status = 'pending'
    AND type IN ('WORD', 'MEANING')
  );

-- Allow dictionary moderators to delete submissions, or owners to delete their own pending submissions
DROP POLICY IF EXISTS "submissions_owner_or_mod_delete" ON public.dictionary_submissions;
CREATE POLICY "submissions_owner_or_mod_delete"
  ON public.dictionary_submissions FOR DELETE
  TO authenticated
  USING (
    public.is_dictionary_moderator()
    OR (
      submitted_by_id = auth.uid()
      AND public.current_user_is_active()
      AND status = 'pending'
    )
  );

COMMIT;
