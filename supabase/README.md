# Supabase & PostgreSQL SQL Migrations Guide

This directory contains the complete phased SQL migration scripts and sample seed data for Crossword Assistant.

> **Integration Audit & Continuation Handoff**: See [`INTEGRATION_STATUS.md`](./INTEGRATION_STATUS.md) for a table-by-table and feature-by-feature breakdown of what is already wired to Supabase vs. what still uses `localStorage`/mock stores.

## Migration Order

Apply the scripts sequentially in **Supabase SQL Editor** or via the **Supabase CLI** (`supabase db reset` / `supabase migration up`):

1. `migrations/0001_phase1_foundation_identity_dictionary.sql`
   - Extensions (`pg_trgm`, `unaccent`, `pgcrypto`) and immutable text normalization helper
   - `profiles` (synced 1:1 from `auth.users` via trigger), `languages`, `dictionary_settings`, `words`, `word_meanings`, `word_of_the_day`
   - Dictionary trigram/FTS indexes, language deletion guard trigger, and RLS policies
2. `migrations/0002_phase2_submissions_search_groups.sql`
   - `dictionary_submissions` with free-tier 5/month quota trigger and atomic approval trigger
   - `search_logs`, `search_history` (auto-trimmed to 30 recent items), `search_filter_preferences`, `user_search_metrics`
   - `user_groups`, `user_group_members`, profile soft-delete cascade trigger, and RLS policies
3. `migrations/0003_phase3_forum_moderation_gamification.sql`
   - `forum_categories`, `forum_topics`, `forum_topic_invitations`, `forum_topic_allowed_groups`, `forum_posts`
   - Weighted `tsvector` GIN full-text search indexes, 60-second author edit/delete window trigger, and atomic topic post-counter sync trigger
   - `forum_post_reactions`, `forum_post_bookmarks`, `forum_topic_favorites`, `forum_post_flags`, `forum_moderation_logs`
   - `forum_user_stats`, `forum_user_badges`, `forum_notifications` with gamification rollup triggers and private-topic RLS
4. `migrations/0004_phase4_storage_ops_rollups.sql`
   - `forum_attachments`, `subscription_events`, `forum_background_jobs`, `security_events`
   - `refresh_word_rolling_hits()` and `get_guest_demo_remaining(text)` functions
   - Guarded Supabase Storage bucket provisioning (`avatars` and `forum-attachments`) and `storage.objects` RLS policies
5. `migrations/0005_submissions_owner_delete_rls.sql`
   - Owner pending edit & delete RLS policies on `dictionary_submissions`
6. `migrations/0006_phase5_dictionary_pulse.sql`
   - `dictionary_pulse_totals` and `dictionary_pulse_daily` rollup tables, sync triggers, `get_dictionary_pulse()`, and `record_dictionary_search()` RPCs
7. `migrations/0007_fix_profiles_admin_rls.sql`
   - Recursion-safe `profiles` admin RLS and `admin_update_user_profile()` `SECURITY DEFINER` RPC
8. `migrations/0008_forum_categories_registry_language.sql`
   - Language-scoped `forum_categories.language_code` FK, `(language_code, slug)` unique constraint, and superadmin-only mutation RLS
9. `migrations/0009_languages_fuzzy_threshold.sql`
   - Adds `languages.fuzzy_threshold` (`1..100`, default `25`) for per-language fuzzy match threshold filtering
10. `seed.sql`
   - Populates initial users, languages, 26 base words (+ auto-applied approved submissions), groups, forum topics, posts, reactions, bookmarks, flags, and sequence resets.

## Post-Migration Verification Queries

Run these read-only checks after applying all migrations and `seed.sql`:

```sql
-- 1. Verify all 32 application tables exist in `public`
SELECT tablename
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Verify pg_trgm wildcard & fuzzy search on dictionary words
SELECT word, language_code, length, rolling_hits_30d
FROM public.words
WHERE deleted_at IS NULL
  AND status = 'approved'
  AND language_code = 'en'
  AND lower(word) ~* '^w.nd$'
ORDER BY rolling_hits_30d DESC;

-- 3. Verify Slovenian diacritic-insensitive FTS across forum topics & posts
SELECT id, title, post_count, last_post_at
FROM public.forum_topics
WHERE deleted_at IS NULL
  AND search_vector @@ websearch_to_tsquery('simple', public.immutable_unaccent('crossword'))
ORDER BY is_pinned DESC, last_post_at DESC;

-- 4. Verify gamification rollup & badges computed by seed triggers
SELECT p.nickname, s.topics_count, s.posts_count, s.reactions_received, s.points
FROM public.forum_user_stats s
JOIN public.profiles p ON p.id = s.user_id
ORDER BY s.points DESC;
```

## Portability Outside Supabase

All tables, generated columns, trigram/FTS indexes, and business-rule triggers use standard PostgreSQL 15+ syntax. Only two small boundaries depend on Supabase:
- `auth.users` sync trigger + `auth.uid()` checks inside the 5 `SECURITY DEFINER` helper functions (`current_user_is_active`, `is_dictionary_moderator`, `is_forum_moderator`, `is_superadmin`, `can_access_forum_topic`).
- The guarded `storage.buckets` / `storage.objects` block in Phase 4.

To move to Cloud SQL, RDS, or self-hosted PostgreSQL later, replace `auth.uid()` in those helper functions with your session/JWT claim setting (e.g. `current_setting('app.current_user_id', true)::uuid`) and point the attachment/avatar upload service to S3 or GCS.
