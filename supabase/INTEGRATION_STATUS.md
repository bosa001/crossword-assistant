# Supabase SQL Integration Status & Continuation Handoff

> **Purpose**: Code-verified audit of Supabase (PostgreSQL, Auth, Storage, RPCs, RLS) integration vs. remaining `localStorage` / in-memory mock implementations, written so **Antigravity** can continue implementation and integration cleanly without duplicating or breaking existing work.

---

## 1. Executive Summary

| Area | Count / Scope | Status Summary |
| --- | --- | --- |
| **SQL Migrations** | `0001`–`0009` + `seed.sql` | **32 `public` tables**, **2 Storage buckets**, **10+ RPC/helper functions**, RLS + triggers defined in SQL (`0009_languages_fuzzy_threshold.sql` newly added and must be applied to target DB). |
| **Fully Connected to Supabase** | **9 tables** | `languages`, `dictionary_settings`, `words`, `word_meanings`, `word_of_the_day`, `dictionary_submissions`, `dictionary_pulse_totals`, `dictionary_pulse_daily`, `forum_categories` |
| **Partially Connected / Hybrid** | **6 tables + 1 bucket** | `profiles` (auth & superadmin CRUD wired; self-service avatar/default-lang/plan-tier still `localStorage`), `search_logs` (logged for pulse; `matched_word_id` & user analytics unused), `forum_post_flags` & `forum_moderation_logs` (hybrid DB + runtime/local fallback), `forum_attachments` + `forum-attachments` bucket (upload/view wired; falls back to inline base64) |
| **SQL Exists, App Still Uses `localStorage` / Mock** | **17 tables + 1 bucket** | Core Forum (`forum_topics`, `forum_posts`, `forum_topic_invitations`, `forum_topic_allowed_groups`, `forum_post_reactions`, `forum_post_bookmarks`, `forum_topic_favorites`, `forum_user_stats`, `forum_user_badges`, `forum_notifications`), `user_groups`, `user_group_members`, `search_history`, `search_filter_preferences`, `user_search_metrics`, `subscription_events`, `security_events`, `forum_background_jobs`, `avatars` bucket |

### What Is Production-Ready Today
1. **Core Dictionary & Search**: Public dictionary search (`/api/dictionary/search`), Word of the Day (`/api/dictionary/wotd`), Dictionary Pulse (`/api/dictionary/pulse`, `/api/dictionary/pulse/search`), Manage Dictionary submissions & moderation (`/api/dictionary/submissions`, `/api/dictionary/submissions/bulk-delete`, `/api/dictionary/words`), CSV/JSON Export (`/api/dictionary/export`), and CSV Bulk Import (`/api/dictionary/import`).
2. **Superadmin Registries**:
   - **Languages & Thresholds** (`/api/languages`, `/api/admin/languages`, `/api/admin/languages/[id]`, `/api/admin/languages/[id]/dictionary`)
   - **Users & Role/Plan Governance** (`/api/admin/users`, `/api/admin/users/[id]`)
   - **Forum Categories** (`/api/forum/categories`, `/api/admin/forum-categories`, `/api/admin/forum-categories/[id]`)
3. **Core Email/Password Auth**: `login`, `signup`, `logout`, `session`, `change-password` + SSR cookie refresh in `lib/supabase/proxy.ts`.

---

## 2. Migration Scripts Inventory (`supabase/migrations/`)

| File | Scope | Notes for Antigravity |
| --- | --- | --- |
| `0001_phase1_foundation_identity_dictionary.sql` | Extensions (`pg_trgm`, `unaccent`, `pgcrypto`), `languages`, `profiles`, `dictionary_settings`, `words`, `word_meanings`, `word_of_the_day`, auth sync trigger, role helper functions, RLS | Applied foundation. |
| `0002_phase2_submissions_search_groups.sql` | `dictionary_submissions` (+ quota/apply triggers), `search_logs`, `search_history` (+ 30-item trim trigger), `search_filter_preferences`, `user_search_metrics` + `increment_user_search_metrics()`, `user_groups`, `user_group_members` | Submissions wired; search prefs/history/metrics & groups **not yet wired**. |
| `0003_phase3_forum_moderation_gamification.sql` | 13 forum tables (`forum_categories` through `forum_notifications`), weighted `tsvector` FTS, 60s edit/delete trigger, topic counter sync trigger, gamification rollup triggers | Only `forum_categories` (full) & `forum_post_flags`/`forum_moderation_logs` (partial) wired. |
| `0004_phase4_storage_ops_rollups.sql` | `forum_attachments`, `subscription_events`, `forum_background_jobs`, `security_events`, `refresh_word_rolling_hits()`, `get_guest_demo_remaining()`, `avatars` & `forum-attachments` buckets + storage RLS | Only `forum_attachments` / `forum-attachments` wired. |
| `0005_submissions_owner_delete_rls.sql` | Owner pending edit/delete RLS on `dictionary_submissions` | Applied for Manage Dictionary owner actions. |
| `0006_phase5_dictionary_pulse.sql` | `dictionary_pulse_totals`, `dictionary_pulse_daily`, sync triggers, `get_dictionary_pulse()`, `record_dictionary_search()` | Wired via `lib/supabase/pulse.ts`. |
| `0007_fix_profiles_admin_rls.sql` | Recursion-safe `profiles` RLS + `admin_update_user_profile()` `SECURITY DEFINER` RPC | Wired via `lib/supabase/users.ts`. |
| `0008_forum_categories_registry_language.sql` | Adds `forum_categories.language_code` FK + `(language_code, slug)` unique constraint + superadmin-only RLS | **Note**: header comment references `0005_languages_registry_superadmin.sql` (typo; `0005` is `0005_submissions_owner_delete_rls.sql`). |
| `0009_languages_fuzzy_threshold.sql` | Adds `languages.fuzzy_threshold` (`INTEGER NOT NULL DEFAULT 25`, `1..100`) | **Pending DB execution** if not yet run on target Supabase instance; code has graceful read fallback (`25`) and returns `schema_mismatch` on writes with custom threshold until applied. |
| `seed.sql` | Initial users, languages, words, groups, forum seed data | Matches Phases 1–4 schema. |

---

## 3. Database Table-by-Table Integration Matrix (32 Tables)

### A. Identity, Config & Dictionary (Phase 1 & 5)

| Table | Migration | Status | Code Wiring (`app/` & `lib/`) | Gaps / Next Actions |
| --- | --- | --- | --- | --- |
| `public.profiles` | `0001`, `0007` | **Partial** | **Wired**: `app/api/auth/{login,signup,session,change-password}`, `app/api/admin/users/*`, `lib/supabase/{profile,users,dictionary,languages}.ts`. | Self-service profile edits in `app/dashboard/settings/page.tsx` (`avatar_url`, `default_language_code`) and `UpgradePlanModal.tsx` (`plan_tier`) still call `updateMockRoles()` (`localStorage`) instead of persisting to `profiles`. |
| `public.languages` | `0001`, `0009` | **Connected** | `app/api/languages/route.ts`, `app/api/admin/languages/route.ts`, `app/api/admin/languages/[id]/route.ts`, `lib/supabase/languages.ts`, `app/dashboard/languages/page.tsx`, `lib/config/useDictionaryConfig.ts`. | Ensure `0009_languages_fuzzy_threshold.sql` is applied in Supabase SQL Editor. |
| `public.dictionary_settings` | `0001` | **Connected** | `lib/supabase/languages.ts`, `app/api/languages/route.ts`, `app/api/admin/languages/route.ts` (`rolling_window_days`), `lib/supabase/pulse.ts`. | Complete. |
| `public.words` | `0001` | **Connected** | `lib/supabase/search.ts`, `lib/supabase/dictionary.ts`, `app/api/dictionary/{search,words,export,import,wotd}/route.ts`, `app/api/admin/languages/[id]/dictionary/route.ts`. | `rolling_hits_30d` is read by search/export, but periodic refresh (`refresh_word_rolling_hits()`) is not scheduled or triggered. |
| `public.word_meanings` | `0001` | **Connected** | `lib/supabase/search.ts`, `lib/supabase/dictionary.ts`, `app/api/dictionary/{export,import,words}/route.ts`. | Complete (mutations cascade via `dictionary_submissions` trigger + bulk import). |
| `public.word_of_the_day` | `0001` | **Connected** | `lib/supabase/search.ts` (`fetchWordOfTheDayFromDb`), `app/api/dictionary/wotd/route.ts`, `app/components/landing/LandingDemoCard.tsx`, `app/api/admin/languages/[id]/dictionary/route.ts`. | No admin UI/API yet to pin a custom WOTD row in `word_of_the_day` (falls back deterministically to approved `words` when empty). |
| `public.dictionary_submissions` | `0002`, `0005` | **Connected** | `lib/supabase/dictionary.ts`, `app/api/dictionary/submissions/route.ts`, `app/api/dictionary/submissions/bulk-delete/route.ts`, `app/api/dictionary/{export,import}/route.ts`, `app/dashboard/manage-dictionary/page.tsx`, `SearchWorkspace.tsx`. | **Gap in Stats page**: `app/dashboard/stats/page.tsx` still calls `loadSubmissions()` (`localStorage` `ca-submissions-v1`) instead of `/api/dictionary/submissions`. |
| `public.dictionary_pulse_totals` | `0006` | **Connected** | Maintained by SQL triggers; queried via `get_dictionary_pulse` / `record_dictionary_search` in `lib/supabase/pulse.ts`. | Ensure `0006` is applied on target DB (fallback queries raw tables). |
| `public.dictionary_pulse_daily` | `0006` | **Connected** | Maintained by SQL triggers; queried via `get_dictionary_pulse` / `record_dictionary_search` in `lib/supabase/pulse.ts`. | Ensure `0006` is applied on target DB. |

### B. Search Analytics, History, Preferences & User Groups (Phase 2)

| Table | Migration | Status | Code Wiring (`app/` & `lib/`) | Gaps / Next Actions |
| --- | --- | --- | --- | --- |
| `public.search_logs` | `0002`, `0006` | **Partial** | `recordDictionarySearchInDb()` (`lib/supabase/pulse.ts`) via `/api/dictionary/search` and `/api/dictionary/pulse/search` writes `language_code`, `query_text`, `result_count`, `guest_fingerprint`. | `matched_word_id` is always `NULL`; `get_guest_demo_remaining()` is not queried for guest/free daily quota enforcement. |
| `public.search_history` | `0002` | **Not Connected (`localStorage`)** | `lib/search/preferences.ts` & `lib/search/useSearchHistory.ts` store up to 30 entries in `ca-search-history-v1`. | Add `/api/search/history` (`GET`, `POST`, `DELETE`) for authenticated users; sync `SearchWorkspace.tsx` with `localStorage` fallback for guests. |
| `public.search_filter_preferences` | `0002` | **Not Connected (`localStorage`)** | `lib/search/preferences.ts` & `SearchWorkspace.tsx` use `ca-search-prefs-v1` and `ca-search-page-size`. | Add `/api/search/preferences` (`GET`, `PUT`) for logged-in users (`page_size`, `fuzzy_match_enabled`, `exclude_terms`, `exact_length`, `min_frequency`, `max_frequency`, `default_language_code`). |
| `public.user_search_metrics` | `0002` | **Not Connected (`localStorage`)** | `SearchWorkspace.tsx` calls `incrementUserSearchMetrics()` (`ca-user-search-totals-v1`); `app/dashboard/stats/page.tsx` calls `getUserSearchMetrics()`. SQL RPC `increment_user_search_metrics(p_user_id)` is unused. | Wire `/api/dictionary/search` (when `auth.uid()` is present & `logSearch` is true) to call `increment_user_search_metrics`, and read `user_search_metrics` + daily quota from DB for Stats & Search. |
| `public.user_groups` | `0002` | **Not Connected (`localStorage`)** | `lib/dashboard/groups.ts`, `lib/dashboard/useUserGroupsStore.ts`, `app/dashboard/groups/page.tsx` use `ca-user-groups-v1`. | Create `/api/dashboard/groups` (`GET`, `POST`, `PATCH`, `DELETE`) backed by `user_groups` + `user_group_members`. |
| `public.user_group_members` | `0002` | **Not Connected (`localStorage`)** | Same as `user_groups`. | Manage membership CRUD together with `/api/dashboard/groups`. |

### C. Forum, Moderation, Gamification & Notifications (Phase 3)

| Table | Migration | Status | Code Wiring (`app/` & `lib/`) | Gaps / Next Actions |
| --- | --- | --- | --- | --- |
| `public.forum_categories` | `0003`, `0008` | **Connected** | `lib/supabase/forumCategories.ts`, `app/api/forum/categories/route.ts`, `app/api/admin/forum-categories/*`, `app/dashboard/forum-categories/page.tsx`, `useForumCategoriesSync()` in `lib/forum/useForumStore.ts`. | Note: `app/forum/page.tsx` reads `forumState.categories` synced from `/api/forum/categories` into local store. |
| `public.forum_topics` | `0003` | **Not Connected (`localStorage`)** | `lib/forum/store.ts`, `lib/forum/useForumStore.ts`, `app/forum/page.tsx`, `app/forum/[id]/page.tsx` (`ca-forum-state-v1`). | Build server APIs (`/api/forum/topics`, `/api/forum/topics/[id]`) using Supabase FTS (`search_vector`), pin/lock/edit/delete, and visibility RLS. |
| `public.forum_topic_invitations` | `0003` | **Not Connected (`localStorage`)** | Managed in `lib/forum/store.ts`. | Wire private topic invite/revoke CRUD via `/api/forum/topics/[id]/invitations`. |
| `public.forum_topic_allowed_groups` | `0003` | **Not Connected (`localStorage`)** | Managed in `lib/forum/store.ts`. | Wire allowed group IDs on private topic creation/editing (depends on `user_groups` Supabase migration). |
| `public.forum_posts` | `0003` | **Not Connected (`localStorage`)** | Managed in `lib/forum/store.ts`, `app/forum/[id]/page.tsx`. | Create `/api/forum/posts` & `/api/forum/posts/[id]` (note 60s author edit/delete trigger already exists in SQL). |
| `public.forum_post_reactions` | `0003` | **Not Connected (`localStorage`)** | Managed in `lib/forum/store.ts`. | Wire reaction toggle endpoint (`/api/forum/posts/[id]/reactions`). |
| `public.forum_post_bookmarks` | `0003` | **Not Connected (`localStorage`)** | Managed in `lib/forum/store.ts`. | Wire bookmark toggle endpoint (`/api/forum/posts/[id]/bookmarks`). |
| `public.forum_topic_favorites` | `0003` | **Not Connected (`localStorage`)** | Managed in `lib/forum/store.ts`. | Wire topic favorite toggle endpoint (`/api/forum/topics/[id]/favorite`). |
| `public.forum_post_flags` | `0003` | **Partial (Hybrid)** | `app/api/forum/reports/route.ts` (`GET`, `POST`, `PATCH`), `lib/forum/serverReports.ts`, `app/dashboard/reports/page.tsx`, `app/forum/[id]/page.tsx`. | Inserts into `forum_post_flags` **only if** `forum_posts` already has the post ID; otherwise falls back to in-memory `serverReports.ts` + `localStorage`. Remove runtime fallback once `forum_posts` is live. |
| `public.forum_moderation_logs` | `0003` | **Partial** | `app/api/forum/reports/route.ts` inserts `resolve_flag` / `dismiss_flag` logs when DB flag exists. | Other moderation actions (`pin`, `unpin`, `lock`, `unlock`, `edit_topic`, `delete_topic`, `edit_post`, `delete_post`, `visibility_change`, `revoke_invite`) and the moderation log feed in `app/dashboard/reports/page.tsx` are still `localStorage`. |
| `public.forum_user_stats` | `0003` | **Not Connected (`localStorage`)** | `app/dashboard/stats/page.tsx` reads `forumState.userStats` (`localStorage`). SQL triggers already auto-recompute this table. | Add `/api/forum/gamification` (or load inside `/api/dashboard/stats`) reading `forum_user_stats` leaderboard & user counters. |
| `public.forum_user_badges` | `0003` | **Not Connected (`localStorage`)** | `app/dashboard/stats/page.tsx` & `app/forum/[id]/page.tsx` read `forumState.userBadges`. | Read from `forum_user_badges` (populated automatically by `recompute_forum_gamification_for_user` trigger). |
| `public.forum_notifications` | `0003` | **Not Connected (`localStorage`)** | `app/dashboard/notifications/page.tsx` & header badge read `forumState.notifications`. | Add `/api/forum/notifications` (`GET`, `PATCH` mark-read) + insert `reply` / `mention` / `private_invite` notifications when creating posts/invites. |

### D. Storage, Operations, Billing & Security (Phase 4)

| Table / Bucket | Migration | Status | Code Wiring (`app/` & `lib/`) | Gaps / Next Actions |
| --- | --- | --- | --- | --- |
| `public.forum_attachments` + bucket `forum-attachments` | `0004` | **Partial (Connected w/ Local Fallback)** | `app/api/forum/attachments/upload/route.ts`, `app/api/forum/attachments/view/route.ts`, `lib/forum/imageAttachments.ts`. | Works with Supabase Storage right now; passes `topic_id: null` when topic is local-only and falls back to compressed inline `data:` URLs on error/offline. |
| Bucket `avatars` | `0004` | **Not Connected (`localStorage`)** | No code references `storage.from("avatars")`. `app/dashboard/settings/page.tsx` stores base64 `data:` URLs in `localStorage`. | Add `/api/profile/avatar` (or upload via Supabase Storage `avatars/{userId}/...`) and save public URL into `profiles.avatar_url`. |
| `public.subscription_events` | `0004` | **Not Connected (`localStorage`)** | `app/components/dashboard/UpgradePlanModal.tsx` mutates `planTier` only in `localStorage` via `updateMockRoles({ planTier: "paid" })`. | Note `0001` RLS prevents self-updating `plan_tier` on `profiles` directly (`current_user_roles_unchanged`). Add server-side `/api/billing/upgrade` using service role / RPC + logging into `subscription_events`. |
| `public.forum_background_jobs` | `0004` | **Not Connected (In-Memory)** | `lib/forum/jobs.ts` runs synchronous local/in-memory job tracking. | Persist job lifecycle (`mention_notifications`, `gamification_rollup`, `badge_award`) if async workers/Edge Functions are introduced. |
| `public.security_events` | `0004` | **Not Connected (Console Log Only)** | `app/api/security/events/route.ts` validates & `console.warn`s events; does not write to DB. | Insert normalized events into `public.security_events` (using service role or `SECURITY DEFINER` RPC, since RLS has no public insert policy). |

---

## 4. Database Functions / RPCs Status

| Function (`public.*`) | Migration | Wired in App? | Details |
| --- | --- | --- | --- |
| `get_dictionary_pulse(text)` | `0006` | **Yes** | Called in `lib/supabase/pulse.ts` (`fetchDictionaryPulseFromDb`). |
| `record_dictionary_search(...)` | `0006` | **Yes** | Called in `lib/supabase/pulse.ts` (`recordDictionarySearchInDb`). |
| `admin_update_user_profile(...)` | `0007` | **Yes** | Called as RLS fallback in `lib/supabase/users.ts`. |
| `handle_new_auth_user()` | `0001` | **Yes (Trigger)** | Syncs `auth.users` → `public.profiles` on signup. |
| `trg_guard_last_active_language()` | `0001` | **Yes (Trigger)** | Enforced during `/api/admin/languages/*` mutations. |
| `trg_check_free_submission_quota()` & `trg_apply_approved_submission()` | `0002` | **Yes (Triggers)** | Enforced & applied on `/api/dictionary/submissions` writes. |
| `trg_sync_pulse_from_*` | `0006` | **Yes (Triggers)** | Keep `dictionary_pulse_totals` & `dictionary_pulse_daily` in sync. |
| `increment_user_search_metrics(uuid)` | `0002` | **No** | Not called anywhere in TypeScript yet. |
| `refresh_word_rolling_hits()` | `0004` | **No** | Not called or scheduled yet; `search_logs.matched_word_id` is also not populated. |
| `get_guest_demo_remaining(text)` | `0004` | **No** | Not called yet (`LandingDemoCard.tsx` still tracks `MAX_DEMO_SEARCHES` in `localStorage`). |
| `recompute_forum_gamification_for_user(uuid)` & forum triggers | `0003` | **Dormant** | Active in SQL, waiting on `forum_topics` / `forum_posts` / reactions / bookmarks integration. |

---

## 5. Auth Routes Audit (Supabase vs. Legacy Mock)

| Route / File | Backend | Status / Action Needed |
| --- | --- | --- |
| `/api/auth/login`, `/api/auth/signup`, `/api/auth/logout`, `/api/auth/session`, `/api/auth/change-password` | **Supabase Auth + `profiles`** | Live and working. |
| `lib/supabase/proxy.ts` | **Supabase SSR Cookie Refresh** | Live. |
| `/api/auth/google-mock` | **Mock (`lib/auth/serverAuth.ts`)** | `loginWithGoogle()` in `AuthProvider.tsx` still hits `/api/auth/google-mock`. Replace with real `supabase.auth.signInWithOAuth({ provider: "google", ... })` when OAuth is enabled. |
| `/api/auth/claim-password` | **Mock (`lib/auth/serverAuth.ts`)** | Legacy in-memory seed account password-claim route (`app/login/page.tsx`). Migrate or remove once all accounts live in Supabase Auth. |
| `/api/auth/forgot-password` | **Stub No-Op** | Validates email and returns `{ ok: true }` without calling `supabase.auth.resetPasswordForEmail()`. Wire to Supabase Auth recovery flow + reset callback page. |
| `app/components/providers/AuthProvider.tsx` | **Hybrid** | Rehydrates from `/api/auth/session`, but still caches `ca-users-v1` (`USERS_KEY`) in `localStorage` and exposes `updateMockRoles` used by Settings & Upgrade modal. |

---

## 6. Frontend Pages Still Relying on `localStorage` Mock Stores

| Page / Component | Current `localStorage` / Mock Store | Target Supabase Tables |
| --- | --- | --- |
| `app/dashboard/settings/page.tsx` | `updateMockRoles` + `saveManagedUsers` (`ca-users-v1`) for avatar & default language | `profiles`, `avatars` storage bucket |
| `app/components/dashboard/UpgradePlanModal.tsx` | `updateMockRoles({ planTier: "paid" })` | `profiles`, `subscription_events` |
| `app/dashboard/stats/page.tsx` | `loadSubmissions()` (`ca-submissions-v1`), `getUserSearchMetrics()` (`ca-user-search-totals-v1`), `useForumStore()` | `dictionary_submissions`, `user_search_metrics`, `forum_user_stats`, `forum_user_badges` |
| `app/dashboard/groups/page.tsx` | `useUserGroupsStore()` (`ca-user-groups-v1`), `useManagedUsersStore()`, `useForumStore()` | `user_groups`, `user_group_members`, `profiles` |
| `app/forum/page.tsx` & `app/forum/[id]/page.tsx` | `useForumStore()` (`ca-forum-state-v1`), `useUserGroupsStore()`, `useManagedUsersStore()` (plus hybrid `/api/forum/categories`, `/api/forum/reports`, `/api/forum/attachments/*`) | `forum_topics`, `forum_posts`, `forum_topic_invitations`, `forum_topic_allowed_groups`, `forum_post_reactions`, `forum_post_bookmarks`, `forum_topic_favorites`, `forum_post_flags`, `forum_moderation_logs` |
| `app/dashboard/notifications/page.tsx` | `useForumStore()` (`ca-forum-state-v1`) | `forum_notifications` |
| `app/dashboard/reports/page.tsx` | Hybrid: `/api/forum/reports` + `useForumStore()` | `forum_post_flags`, `forum_moderation_logs`, `forum_posts`, `forum_topics` |
| `app/components/search/SearchWorkspace.tsx` | Search results/pulse ARE Supabase; history (`ca-search-history-v1`), prefs (`ca-search-prefs-v1`), daily quota (`ca-daily-searches-*`), user metrics (`ca-user-search-totals-v1`) are `localStorage` | `search_history`, `search_filter_preferences`, `user_search_metrics`, `search_logs` |
| `app/components/landing/LandingDemoCard.tsx` | WOTD & Search ARE Supabase; 2/day guest quota (`ca-demo-searches`) is `localStorage` | `get_guest_demo_remaining()` / `search_logs` |

*(Note: Pure UI preferences such as `ca-theme`, `ca-locale`, `ca-cookie-consent-v1`, `ca-pwa-install-dismissed`, and pagination `pageSize` keys are intentionally browser-local.)*

---

## 7. Prioritized Continuation Plan for Antigravity

1. **Apply Pending SQL Migration(s)**:
   - Run `supabase/migrations/0009_languages_fuzzy_threshold.sql` (and verify `0005`–`0008` are all applied) on the target Supabase database.
2. **Profile Settings, Avatar Upload & Stats Dashboard (Quick Wins)**:
   - Add `PATCH /api/profile` (or `PUT /api/profile`) to persist `default_language_code` and `avatar_url` (uploading raster images to the `avatars` bucket instead of storing base64 in `localStorage`).
   - Add `POST /api/billing/upgrade` (service-role / RPC) to update `profiles.plan_tier` and insert into `subscription_events`.
   - Switch `app/dashboard/stats/page.tsx` from `loadSubmissions()` + `getUserSearchMetrics()` to real `/api/dictionary/submissions` and `user_search_metrics` data.
3. **Search History, Preferences, Quota & Metrics**:
   - Call `increment_user_search_metrics(auth.uid())` inside `/api/dictionary/search` (or `record_dictionary_search`) and optionally enforce `get_guest_demo_remaining()` server-side for guests.
   - Add `/api/search/history` and `/api/search/preferences` backed by `search_history` and `search_filter_preferences` (keeping `localStorage` as guest-only fallback).
   - Optionally record `matched_word_id` in `search_logs` and schedule `refresh_word_rolling_hits()`.
4. **User Groups (`user_groups` & `user_group_members`)**:
   - Create `/api/dashboard/groups` and wire `app/dashboard/groups/page.tsx` + `lib/dashboard/useUserGroupsStore.ts` to Supabase (needed before private-topic group access in Forum).
5. **Core Forum, Notifications & Gamification (`0003` Tables)**:
   - Create API routes for topics, posts, reactions, bookmarks, favorites, invitations, allowed groups, moderation logs, and notifications (`/api/forum/topics/*`, `/api/forum/posts/*`, `/api/forum/notifications`).
   - Migrate `app/forum/page.tsx`, `app/forum/[id]/page.tsx`, `app/dashboard/reports/page.tsx`, `app/dashboard/notifications/page.tsx`, and `app/dashboard/stats/page.tsx` (badges + leaderboard) away from `ca-forum-state-v1` (`lib/forum/store.ts`) to Supabase APIs.
6. **Auth Polish & Security Ops**:
   - Wire `/api/auth/forgot-password` to `supabase.auth.resetPasswordForEmail()` (+ `/reset-password` route), replace `/api/auth/google-mock` with real Supabase Google OAuth when configured, and retire `/api/auth/claim-password` + `ca-users-v1` cache.
   - Persist `/api/security/events` payloads into `public.security_events`.
