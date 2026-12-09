# AI Studio Change Log (Narrative)

This document keeps a chronological, human-readable narrative of all changes made to the `bosa001/crossword-assistant` codebase inside Google AI Studio Build, including environment adaptations and temporary development-only shortcuts that must be removed before final production release.

---

## 1. Initial GitHub Import & AI Studio Runtime Setup (2026-12-02)

When the repository `bosa001/crossword-assistant` (Next.js 16 + React 19 + Tailwind CSS v4 + Vitest) was pulled into the AI Studio workspace, a small set of environment and configuration adjustments were applied so the app builds and serves cleanly on port `3000`:

- **`package.json`**: Updated the `dev` script from `next dev` to `next dev -p 3000 -H 0.0.0.0` so the Next.js development server binds to the container's exposed port and host interface.
- **`next.config.ts`**: Added `output: "standalone"` to support standalone production builds in the container runtime, and configured `allowedDevOrigins` (`**.run.app`, `*.run.app`, `localhost`, `127.0.0.1`, and `APP_URL` hostname if present) so Next.js 16 does not block `/_next/static/chunks/*` and `/_next/hmr` requests with `403 Forbidden` when accessed through the Cloud Run preview proxy—while preserving `cacheComponents`, `partialPrefetching`, and Turbopack CSS loader settings.
- **`metadata.json`**: Populated the AI Studio project `name` (`Crossword-assistant`) and `description` to match `app/layout.tsx`.
- **Workspace cleanup**: Removed the initial starter Vite template files (`src/`, `index.html`, `vite.config.ts`, `bun.lock`) and installed dependencies via `npm`.

---

## 2. Temporary Development Email-Only Login (2026-12-02) **[TEMPORARY — REMOVE AT FINAL IMPLEMENTATION]**

To speed up iterative development and manual testing without requiring account setup or password verification, the Log In flow was temporarily simplified so any user can sign in using **only a properly formatted email address** (no password required).

### What Changed and Why

1. **Isolated Development Login Helper (`lib/auth/devLogin.ts` & `lib/auth/devLogin.test.ts`)**:
   - Introduced a dedicated module exporting `TEMP_DEV_PASSWORDLESS_LOGIN = true`, a strict email syntax validator (`isValidEmail`), and a deterministic mock profile builder (`buildDevUserFromEmail`).
   - `isValidEmail` trims whitespace and validates standard `local@domain.tld` formatting, rejecting blank strings, plain nicknames without `@`, and malformed addresses.
   - `buildDevUserFromEmail` creates a `UserProfile` using the email's local-part as the display `nickname`, preserves the trimmed `email`, and retains the dev convenience where any email local-part containing `admin` receives `admin` dictionary/forum roles and `isSuperadmin: true`.
   - Added Vitest unit tests covering the temporary flag, valid/invalid email cases, and standard vs. admin profile derivation.

2. **Auth Session Provider (`app/components/providers/AuthProvider.tsx`)**:
   - Added `loginWithEmail(email)` to `AuthContextValue`, delegating to `buildDevUserFromEmail` and persisting the mock session to `localStorage` (`ca-mock-auth`).
   - Preserved `loginWithIdentifier`, `loginWithGoogle`, `signupUser`, `logout`, and `updateMockRoles` so existing Sign Up and mock role flows remain intact.

3. **Log In Screen (`app/login/page.tsx`)**:
   - Replaced the `Nickname or Email` text input with an `Email Address` (`type="email"`, `inputMode="email"`, `autoComplete="email"`) input and `Mail` icon.
   - Enforced `isValidEmail(email)` on form submission, displaying the localized `t.auth.validation.invalidEmail` alert banner on invalid input.
   - Conditionally hid the password field and `Forgot Password?` link while `TEMP_DEV_PASSWORDLESS_LOGIN` is `true`, and added a quiet bilingual notice explaining that passwordless dev login is active. The original password input and validation branch remain guarded behind `!TEMP_DEV_PASSWORDLESS_LOGIN`.
   - Kept `Continue with Google`, `/signup`, and `/forgot-password` unchanged.

4. **Bilingual Copy (`lib/i18n/types.ts`, `lib/i18n/en.ts`, `lib/i18n/sl.ts`)**:
   - Updated `auth.orLoginWith` to `"OR LOG IN WITH EMAIL"` / `"ALI PRIJAVA Z E-POŠTO"`.
   - Added `auth.devPasswordlessNote` in both English and Slovenian to clearly communicate temporary passwordless login mode in the UI.

### How to Remove After Final Implementation

When wiring real production authentication (e.g., Supabase Auth with Email/Password + Google OAuth):
1. Replace `AuthProvider` mock login methods with real authentication calls.
2. Delete `lib/auth/devLogin.ts` and `lib/auth/devLogin.test.ts` (or set `TEMP_DEV_PASSWORDLESS_LOGIN = false` first during transition).
3. Remove the temporary `TEMP_DEV_PASSWORDLESS_LOGIN` branch and `devPasswordlessNote` UI copy from `app/login/page.tsx` and `lib/i18n/*`, restoring full password verification and error handling.

---

## 3. Dashboard Implementation — Phase 3 Mock-First (2026-12-02)

Implemented the full protected Dashboard area (`/dashboard/*`) matching `docs/PRD.md` Section 5.4 and the visual layouts in `docs/images/`, backed by browser `localStorage` persistence and bilingual (`EN`/`SL`) Light/Dark UI support.

### What Changed and Why

1. **Dashboard Data Layer & Unit Tests (`lib/types/domain.ts`, `lib/mocks/data.ts`, `lib/dashboard/store.ts`, `lib/dashboard/store.test.ts`)**:
   - Added `DictionarySubmission`, `ManagedUserRecord`, and `UserSearchMetrics` domain models alongside initial mock seed datasets (`MOCK_SUBMISSIONS`, `MOCK_MANAGED_USERS`).
   - Built pure helpers for monthly Free-tier submission quota calculation (`5` per calendar month), case-insensitive per-language duplicate word detection (`findDuplicateWord`), role-based submission visibility (`getVisibleSubmissions`), and merging approved submissions into the `/search` dictionary (`buildMergedSearchWords`).
   - Added Vitest coverage (`lib/dashboard/store.test.ts`) verifying duplicate detection, monthly quota counts, role visibility, and search dictionary merging.

2. **Navigation & Session Wiring (`app/components/layout/Header.tsx`, `app/components/providers/AuthProvider.tsx`, `app/components/search/SearchWorkspace.tsx`)**:
   - Added the `Dashboard` link (`/dashboard/manage-dictionary`) to both the desktop navigation bar and mobile drawer for signed-in users, and linked the header username to `/dashboard/settings`.
   - Extended `AuthProvider.updateMockRoles` to persist `avatarUrl` updates in `localStorage`.
   - Updated `SearchWorkspace` to search across `MOCK_WORDS` merged with approved dictionary submissions and record per-user daily, monthly, and total search counters for `Dashboard → Stats`.

3. **Dashboard Shell & Views (`app/components/dashboard/DashboardShell.tsx`, `app/dashboard/*`)**:
   - **`DashboardShell`**: Provides an auth guard for unauthenticated visitors, left sidebar navigation (`Manage dictionary`, `Users` when `isSuperadmin`, `Stats`, `Settings`), user avatar/tier summary, and mobile tab navigation.
   - **`/dashboard/manage-dictionary`**: Submissions table with status/language filters, pagination, `+ Add Submission` and edit flows, live **Duplicate Entry Found** detection (displaying existing word frequency and meanings and converting duplicate additions into `MEANING` proposals), Free-tier 5/month quota enforcement, and `editor`/`admin` approve/decline/delete moderation.
   - **`/dashboard/stats`**: Personal metrics displaying submission status counts, daily/monthly/total search usage, remaining daily search quota, monthly submission quota progress, and recent user submissions.
   - **`/dashboard/settings`**: Locked `Nickname` and `Email Address` fields, client-side avatar upload/removal (image type check and 5 MB limit), `Default Dictionary Language` selector, password change form with complexity validation, plus a temporary development role/plan switcher for testing `free`/`paid`, `editor`, `admin`, and `isSuperadmin` states.
   - **`/dashboard/users`**: Superadmin-only user management table with search, pagination, role/plan editing modal, and self-deletion protection.

4. **Bilingual Translations (`lib/i18n/types.ts`, `lib/i18n/en.ts`, `lib/i18n/sl.ts`)**:
   - Added complete English and Slovenian copy for all Dashboard screens, validation messages, quotas, and moderation actions.

---

## 4. Community Forum Implementation — Phase 4 Mock-First (2026-12-02)

Implemented the Community Forum (`/forum` and `/forum/[id]`) matching `docs/forum-feature-prd.md` and the visual layouts in `docs/images/forum_page_1/screen.png` and `docs/images/forum_page_2/screen.png`, backed by browser `localStorage` persistence and synchronized with the global sidebar and navigation.

### What Changed and Why

1. **Forum Domain Data, Sanitization & Sync Store (`lib/types/domain.ts`, `lib/mocks/data.ts`, `lib/forum/format.ts`, `lib/forum/store.ts`, `lib/forum/useForumStore.ts`, `lib/forum/store.test.ts`)**:
   - Added `ForumTopicSort`, `ForumPostSort`, `ForumCategory`, `ForumTopic`, and `ForumPost` models along with bilingual forum categories (`MOCK_FORUM_CATEGORIES`), seeded discussions (`MOCK_FORUM_TOPICS` including pinned and locked examples), seeded comments (`MOCK_FORUM_POSTS`), and default user favorites (`MOCK_FORUM_DEFAULT_FAVORITES`).
   - Created `tokenizeSafeComment` and `isSafeHttpUrl` in `lib/forum/format.ts` to parse inline bold (`**`), italic (`*`), code (`` ` ``), links (`[label](url)`), and images (`![alt](url)`) using safe React rendering and strict `http://`/`https://` protocol filtering instead of raw HTML injection.
   - Built `lib/forum/store.ts` with pure filtering/sorting helpers (`filterAndSortTopics` keeping pinned topics first, `sortTopicPosts`), live `RecentForumPost` derivation (`getRecentForumPostsFromStore`), per-user favorites and post like toggles, `isForumModerator` (`editor` or `admin`), and `localStorage` persistence (`ca-mock-forum-v1`) paired with an SSR-safe `useForumStore` hook (`useSyncExternalStore`) so components stay synchronized across pages.
   - Added 6 Vitest unit tests in `lib/forum/store.test.ts` verifying filtering, pinned-first sorting, comment sorting, favorites/likes, safe URL tokenization, and live recent post derivation.

2. **Forum Components & Navigation Integration (`app/components/forum/SafeFormattedText.tsx`, `app/components/forum/ForumFavoritesSidebar.tsx`, `app/components/layout/RecentForumSidebar.tsx`, `app/components/layout/Header.tsx`, `app/components/auth/AuthShell.tsx`)**:
   - Built `SafeFormattedText` to render parsed comment tokens safely as React elements without `dangerouslySetInnerHTML`.
   - Built `ForumFavoritesSidebar` showing the signed-in user's starred topics (`My Favorites`) and the Free-tier `Ad Placeholder` card (hidden on the `paid` tier).
   - Connected `RecentForumSidebar` to `useForumStore` so sidebar items update live as new replies are added, link directly to `/forum/[topicId]`, and expose an `Open Forum` link to `/forum`.
   - Updated all `Forum` links in `Header.tsx` (desktop and mobile) and the `Need Help?` link in `AuthShell.tsx` from `/#recent-forum` to `/forum`.

3. **Forum Listing & Topic Detail Pages (`app/forum/page.tsx`, `app/forum/[id]/page.tsx`)**:
   - **`/forum`**: Three-column layout with category filter, keyword search across titles/descriptions/posts, sorting (`Newest post`, `Most active`, `Most popular`), pagination (`6` topics per page), favorite star toggles, pinned/locked status indicators, guest sign-in prompt, and a `+ New Topic` modal that creates a topic and redirects to `/forum/[id]`.
   - **`/forum/[id]`**: Thread detail page with `Back to Forum` link, favorite star toggle, moderator toolbar (`Pin`/`Unpin`, `Lock`/`Unlock`, `Delete Topic` for `forumRole` `editor`/`admin`), comment composer with formatting toolbar (`Bold`, `Italic`, inline `Link`/`Image` URL builder), locked-thread banner, comments feed with sorting (`Newest`, `Oldest`, `Most liked`), like toggles, threaded `Reply` context (`replyToPostId`), author/moderator `Edit` and `Delete`, and pagination (`5` comments per page).

4. **Bilingual Translations (`lib/i18n/types.ts`, `lib/i18n/en.ts`, `lib/i18n/sl.ts`)**:
   - Added full English and Slovenian translations for all forum filters, sorting options, topic/comment forms, moderation controls, and empty/guest states.

5. **Deterministic UTC Date Formatting Fix (`app/forum/page.tsx`, `app/forum/[id]/page.tsx`)**:
   - Pinned `Intl.DateTimeFormat` calls to `timeZone: "UTC"` so SSR output and browser hydration match identically across all client timezones without React hydration mismatch errors.

---

## 5. Search UX, Filter Chips & History Enhancements (2026-12-02)

Implemented **Suggestion #1 (Search UX & History)** from `docs/improvement.md` as a pure client-side/`localStorage` upgrade with zero backend or database dependencies, preserving the bilingual (`EN`/`SL`) Light/Dark design system.

### What Changed and Why

1. **Domain Models & Auto-Length Inference (`lib/types/domain.ts`, `lib/search/engine.ts`, `lib/search/engine.test.ts`)**:
   - Added `SearchFilterPreferences` and `SearchHistoryItem` domain interfaces.
   - Added `inferPatternLength(query)` in `lib/search/engine.ts` to compute exact word length automatically for single-word patterns containing `?` without `*` (for example, `w?rd` resolves to length `4`) while returning `null` for multi-word queries or open-ended `*` wildcards.
   - Added unit coverage in `lib/search/engine.test.ts`.

2. **Search Preferences & History Store (`lib/search/preferences.ts`, `lib/search/useSearchHistory.ts`, `lib/search/preferences.test.ts`)**:
   - Built `localStorage`-backed persistence helpers (`ca-search-prefs-v1` and `ca-search-history-v1`) with `buildSearchSignature` deduplication, `upsertSearchHistoryItem` (capping unsaved recent entries at `30` while keeping unlimited saved entries and preserving saved state on re-run), `toggleSavedSearchInList`, `removeSearchHistoryItemFromList`, and `clearUnsavedSearchHistory`.
   - Created an SSR-safe `useSearchHistory` hook using `useSyncExternalStore` subscribed to custom `SEARCH_HISTORY_UPDATED_EVENT` and native `storage` events.
   - Added Vitest coverage in `lib/search/preferences.test.ts`.

3. **Workspace Filter Chips, History Drawer & Loading Skeletons (`app/components/search/SearchWorkspace.tsx`)**:
   - Connected pattern input to `inferPatternLength` so `Word Length` auto-fills and clears when auto-managed without ever overwriting manual user overrides.
   - Made the **Advanced Filters** panel collapsed by default behind a clickable header row (`Advanced Filters`, active filter count, chevron toggle, and separate `Reset Filters` button) while keeping active filter chips visible even when collapsed.
   - Persisted filter preferences (`language`, `wordLength`, `minFreq`, `maxFreq`, `excludeLetters`, `allowFuzzyFallback`) asynchronously in `localStorage` and hydrated quota/preferences without synchronous `setState` inside `useEffect`.
   - Added interactive, removable **Active Filters** buttons (`Length`, `Freq ≥`, `Freq ≤`, `Exclude`, `Exact/Pattern only`, plus `Clear all`) that immediately re-filter displayed results without charging extra daily quota.
   - Added a `Save search` / `Saved` bookmark toggle, a brief `150ms` loading skeleton state in the results table on search execution, and a tabbed `Recent Searches` / `Saved Searches` panel supporting one-click re-run, star/unstar, individual item removal, and `Clear recent`.

4. **Bilingual Translations (`lib/i18n/types.ts`, `lib/i18n/en.ts`, `lib/i18n/sl.ts`)**:
   - Added 19 English and Slovenian translation keys under `searchPage` for auto-length hints, active filter chips, history tabs, bookmark actions, and empty states.

---

## 6. Forum Enhancements — Mentions, Privacy, Moderation Log & Shortcuts (2026-12-02)

Implemented the Phase 2 Community Forum UX & moderation enhancements from `docs/forum-feature-prd.md` using client-side state/`localStorage`, keeping full bilingual (`EN`/`SL`) and Light/Dark support.

### What Changed and Why

1. **Private Topic Visibility & Member Selection (`lib/types/domain.ts`, `lib/mocks/data.ts`, `lib/forum/store.ts`, `app/forum/page.tsx`, `app/forum/[id]/page.tsx`)**:
   - Extended `ForumTopic` with `visibility` (`"public"` | `"private"`), `allowedUserIds`, and `allowedNicknames`, and seeded a private thread (`Editorial Wordpack Planning`) as an invite-only example.
   - Added `canUserAccessTopic` and `getSelectableForumMembers` in `lib/forum/store.ts` to filter topic listings, `RecentForumSidebar`, and `ForumFavoritesSidebar` by user access permissions, and guard `/forum/[id]` against unauthorized access.
   - Added a **Public / Private** visibility selector to the **New Topic** modal on `/forum`; choosing **Private** opens a searchable nickname checklist where creators choose which members can view and participate.

2. **`@username` Mention Autocomplete & Highlighting (`lib/forum/mentions.ts`, `lib/forum/format.ts`, `app/components/forum/MentionTextarea.tsx`, `app/components/forum/SafeFormattedText.tsx`)**:
   - Built `findActiveMention`, `filterMentionCandidates`, and `applyMentionCompletion` to detect `@query` tokens before the cursor without matching email addresses.
   - Created `MentionTextarea` with keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Tab`/`Escape`) and click selection in the `/forum/[id]` comment composer.
   - Updated `tokenizeSafeComment` and `SafeFormattedText` to highlight `@username` mentions cleanly in posted comments.

3. **Moderation Log View (`lib/forum/store.ts`, `app/forum/page.tsx`, `app/forum/[id]/page.tsx`)**:
   - Added `ForumModerationLogEntry`, `MOCK_FORUM_MODERATION_LOGS`, and `appendModerationLog` to record pin/unpin, lock/unlock, topic deletion, and moderator post edit/deletion actions.
   - Added a moderator-only **Moderation Log** view toggle on `/forum` with action category filters (`All actions`, `Pin & Lock`, `Edits & Deletions`) and clickable topic links.

4. **Keyboard Shortcuts & Mobile UX (`app/components/forum/ForumMobilePanels.tsx`, `app/forum/page.tsx`, `app/forum/[id]/page.tsx`)**:
   - Added global keyboard shortcuts (ignoring inputs/textareas/modifiers): `/` focuses forum search, `n` opens the New Topic modal on `/forum`, and `r` focuses the reply composer on `/forum/[id]`.
   - Built `ForumMobilePanels` to expose collapsible **Recent Posts** and **My Favorites** drawers on mobile/tablet viewports (`< 1280px` / `< 1024px`), plus mobile-only floating `+` New Topic (`/forum`) and Reply (`/forum/[id]`) action buttons.

5. **Unit Tests & Bilingual Copy (`lib/forum/store.test.ts`, `lib/i18n/*`)**:
   - Added English and Slovenian copy for all new forum features and expanded `lib/forum/store.test.ts` to cover private access control, mention parsing/completion, sidebar visibility filtering, and moderation log appending.

---

## 7. Bilingual Privacy Policy & Terms Pages (2026-12-02)

Implemented the bilingual (`EN` / `SL`) `/privacy` and `/terms` routes specified in `docs/PRD.md` Section 5.1 and wired all existing placeholder legal links across the application.

### What Changed and Why

1. **Bilingual Legal Content (`lib/i18n/types.ts`, `lib/i18n/en.ts`, `lib/i18n/sl.ts`)**:
   - Added a `legal` translation schema containing shared navigation labels, last-updated metadata, contact callout copy, and five structured sections each for **Privacy Policy** (`privacy`) and **Terms of Service** (`terms`).
   - Tailored both English and Slovenian legal documents specifically to Crossword-assistant's features, including pattern/meaning search, Free/Pro daily and monthly quotas, browser `localStorage` preferences, private forum topic visibility, and forum moderation logging.

2. **Editorial Legal Document Layout & Routes (`app/components/legal/LegalDocumentView.tsx`, `app/privacy/page.tsx`, `app/terms/page.tsx`)**:
   - Created `LegalDocumentView` wrapped in `<Header />` and `<Footer />` so users can toggle `EN`/`SL` language and `Light`/`Dark` themes directly while reading.
   - Structured the page with a `Back to Home` breadcrumb, segmented `/privacy` and `/terms` switcher, sticky desktop `On this page` anchor rail (`lg:grid-cols-[220px_1fr]`) plus compact mobile TOC, comfortable `max-w-[70ch]` reading column with hairline dividers, and a contact card pointing to `contact@crossword-assistant.app`.
   - Added `/privacy` and `/terms` Next.js App Router pages with route-specific SEO `<title>` and `<meta>` descriptions.

3. **Navigation Link Integration (`app/components/layout/Footer.tsx`, `app/signup/page.tsx`)**:
   - Updated the Footer `Privacy` and `Terms` links from `#privacy` / `#terms` to `/privacy` / `/terms`.
   - Updated the Sign Up consent agreement links from `/#terms` and `/#privacy` to `/terms` and `/privacy`.

---

## 8. Admin Management UIs — Languages, Frequency & Forum Categories (2026-12-02)

Implemented the role-gated Admin Management UIs (`PRD.md` §3, §4.1, §6.2, and §9.1) using `localStorage` persistence and `useSyncExternalStore` synchronization so changes apply immediately across `/search`, `/forum`, and the Dashboard.

### What Changed and Why

1. **Dynamic Dictionary Configuration Store & Rolling Window Engine (`lib/types/domain.ts`, `lib/config/dictionaryConfig.ts`, `lib/config/useDictionaryConfig.ts`, `lib/search/engine.ts`)**:
   - Added `DictionarySystemConfig` (`languages`, `rollingWindowDays`) backed by `localStorage` (`ca-dictionary-config-v1`) and custom change events so updates propagate live without reloads.
   - Built validated pure helpers (`upsertLanguageInConfig`, `toggleLanguageActiveInConfig`, `updateRollingWindowInConfig`, `getActiveLanguages`) enforcing unique language codes, `0 <= freqMedThreshold < freqHighThreshold`, rolling window clamping (`1–365` days), and keeping at least one active language.
   - Updated `searchMockWords` and added `scaleRollingHitsForWindow` so `rollingWindowDays` scales word search hits and re-evaluates `High` / `Med` / `Low` tiers against each language's configured thresholds.

2. **Search & App-Wide Dynamic Wiring (`app/components/search/SearchWorkspace.tsx`, `app/components/landing/LandingDemoCard.tsx`, `app/components/layout/StatsAndAdSidebar.tsx`, `app/dashboard/manage-dictionary/page.tsx`, `app/dashboard/settings/page.tsx`)**:
   - Connected `/search`, the landing demo card, Dictionary Pulse sidebar stats, Manage Dictionary, and Settings to `useDictionaryConfig()` so newly added/toggled languages, frequency thresholds, and rolling window days take effect immediately.
   - Updated `/search` Advanced Filters and result frequency cells to display the active rolling window day count alongside `High` / `Med` / `Low` tier labels.

3. **Languages & Frequency Admin UI (`app/dashboard/languages/page.tsx`, `app/components/dashboard/DashboardShell.tsx`)**:
   - Added the `Languages & Frequency` Dashboard tab visible to accounts with `dictionaryRole === "admin"`, complete with an access guard, rolling window configuration form, active/inactive toggle per language, add/edit modal for language metadata and `Med`/`High` thresholds, and reset-to-defaults action.

4. **Forum Category Manager Admin UI (`lib/forum/store.ts`, `app/dashboard/forum-categories/page.tsx`, `app/forum/page.tsx`, `app/forum/[id]/page.tsx`)**:
   - Stored `categories` inside `ForumStoreState` with `upsertForumCategoryInState` and `deleteForumCategoryInState` (preserving referential integrity when categories still have active topics) and wired `/forum` and `/forum/[id]` to read live categories from `useForumStore()`.
   - Added the `Forum Categories` Dashboard tab visible to accounts with `forumRole === "admin"`, providing side-by-side EN/SL category creation, editing, translation, slug management, and safe deletion.

5. **Bilingual Copy & Unit Tests (`lib/i18n/*`, `lib/config/dictionaryConfig.test.ts`, `lib/forum/store.test.ts`)**:
   - Added full English and Slovenian translations for both admin screens and dynamic rolling window labels, plus Vitest tests covering language/threshold validation, rolling-window search integration, and forum category CRUD guards.

---

## 9. Language Deletion with Two-Step Confirmation (2026-12-03)

Added permanent language deletion to `/dashboard/languages` (`dictionaryRole === "admin"`) with cascading removal of all dictionary words and submissions in that language, guarded by a strict two-step confirmation flow.

### What Changed and Why

1. **Deletion Store Logic & Cascading Word Cleanup (`lib/types/domain.ts`, `lib/config/dictionaryConfig.ts`, `lib/dashboard/store.ts`)**:
   - Added `deletedLanguageCodes` tracking to `DictionarySystemConfig` and implemented `deleteLanguageInConfig` with `last_language` and `last_active` protections so the system always retains at least one active dictionary language.
   - Added `filterWordsByDictionaryConfig` and `purgeSubmissionsForLanguage`, wiring them into `/search` (`SearchWorkspace.tsx`), the landing demo (`LandingDemoCard.tsx`), and duplicate checks (`app/dashboard/manage-dictionary/page.tsx`) so deleted languages and all words belonging to them are excluded immediately.

2. **Two-Step Confirmation Modal (`app/dashboard/languages/page.tsx`, `lib/i18n/*`)**:
   - Added a Delete (`Trash2`) action button to each language row (disabled with an explanatory tooltip if it is the last language or sole active language).
   - **Step 1**: Displays a warning stating that deleting the language will also permanently delete all dictionary words and submissions in that language (showing affected counts), with **No** / **Yes** buttons.
   - **Step 2**: After choosing **Yes** on Step 1, displays a final irreversible deletion warning where the confirmation answer defaults to **No** and the user must explicitly select **Yes** before the final delete button becomes enabled and executes deletion.

3. **Unit Tests (`lib/config/dictionaryConfig.test.ts`)**:
   - Added Vitest tests covering `deleteLanguageInConfig`, `last_active` and `last_language` guards, word exclusion via `filterWordsByDictionaryConfig`, empty search verification via `searchMockWords`, and `purgeSubmissionsForLanguage`.

---

## 10. Forum Topic Metadata Editing, Pin Controls, Cascade Deletion & Draft Reset (2026-12-03)

Added full topic metadata editing, discoverable pin/unpin controls, cascading topic + posts deletion, and automatic clearing of unsaved comment drafts when leaving a topic post page.

### What Changed and Why

1. **Forum Store Helpers & Role Checks (`lib/forum/store.ts`, `lib/types/domain.ts`)**:
   - Extended `isForumModerator` to include `isSuperadmin` and added `isTopicCreator` / `canUserManageTopic` so both topic creators and forum moderators/admins can manage topic metadata and deletion.
   - Added pure state helpers `updateTopicMetadataInState` (updating title, category, description, public/private visibility, allowed participants, `isPinned`, and moderator-only `isLocked`), `toggleTopicPinInState` (open to all signed-in users so anyone can pin/unpin topics to the top of the list), `toggleTopicLockInState`, and `deleteTopicWithPostsInState` (soft-deleting the topic and all posts belonging to it, removing it from user favorites, and recording audit log entries including `edit_topic`).

2. **Topic Metadata & Deletion Modals (`app/components/forum/ForumTopicDialogs.tsx`, `app/forum/page.tsx`, `app/forum/[id]/page.tsx`)**:
   - Built reusable `EditTopicModal` and `DeleteTopicConfirmModal` components with bilingual (`EN` / `SL`) copy (`lib/i18n/*`).
   - Made **Pin/Unpin** visible to all users directly on `/forum` topic cards (tightened action icon spacing alongside Favorite, Edit, Delete, and Replies), inside `EditTopicModal`, and next to the Favorite button in `/forum/[id]`'s topic header (guests are prompted to sign in).
   - Placed **Edit Topic** and **Delete Topic** exclusively on the `/forum` topic list cards (keeping `/forum/[id]` focused on Pin, Favorite, Lock/Unlock for moderators, and discussion), with `DeleteTopicConfirmModal` explicitly warning that deleting a topic removes the topic and all comments inside it.

3. **Unsaved Draft Cleanup Across Navigation (`app/forum/[id]/page.tsx`, `app/forum/page.tsx`, `app/components/forum/MentionTextarea.tsx`)**:
   - Because `next.config.ts` enables `cacheComponents: true` (which hides visited routes via React `<Activity>` instead of unmounting them), added `useLayoutEffect` cleanup hooks on `/forum/[id]` (keyed by `topicId`) and `/forum` plus `autoComplete="off"` on `MentionTextarea` so partially written unsaved comments and modal drafts are cleared immediately whenever the user leaves the post page or switches topics.

4. **Unit Tests (`lib/forum/store.test.ts`)**:
   - Added Vitest coverage for `updateTopicMetadataInState`, `toggleTopicPinInState` (including all-user pin permissions and guest denial), `deleteTopicWithPostsInState`, authorization guards, and moderation log recording.

---

## 11. Mention-Style Private Topic Member Selector (2026-12-03)

Redesigned the New Topic and Edit Topic modals so private participant selection behaves like `@username` mentions in forum comments without rendering a permanent user list below the field.

### What Changed and Why

1. **Mention-Style Member Picker (`app/components/forum/PrivateMembersPicker.tsx`)**:
   - Replaced the always-visible scrollable user directory in both the New Topic modal (`app/forum/page.tsx`) and `EditTopicModal` (`app/components/forum/ForumTopicDialogs.tsx`) with a compact `@` mention-style input and removable `@nickname` chips.
   - Typing `@` or any part of a nickname opens a floating autocomplete listbox (with initials badges, keyboard navigation via `ArrowUp`/`ArrowDown`/`Enter`/`Tab`/`Escape`, and prefix-first ranking via `filterMentionCandidates`) that closes automatically when cleared or dismissed.
2. **Private Topic Member Validation & Modal Layout (`app/forum/page.tsx`, `app/components/forum/ForumTopicDialogs.tsx`, `lib/i18n/*`)**:
   - Compacted Title and Category into a responsive row and enforced selecting at least one participant when creating or saving a private topic (`validationPrivateMembersRequired` in EN/SL).

---

## 12. Reusable User Groups in Dashboard, Private Topic Picker & Planned DB Tables (2026-12-03)

Added reusable user groups so users can define member circles once in the Dashboard and invite entire groups alongside individual users when creating or editing private forum topics, plus documented the corresponding PostgreSQL schema tables.

### What Changed and Why

1. **Dashboard User Groups Manager (`/dashboard/groups`, `app/components/dashboard/DashboardShell.tsx`, `lib/dashboard/groups.ts`, `lib/dashboard/useUserGroupsStore.ts`)**:
   - Added a `User Groups` navigation tab in the Dashboard accessible to all signed-in users.
   - Built CRUD management (`create`, `edit`, `delete` with in-app confirmation modal) backed by `localStorage` (`ca-mock-user-groups-v1`) and reactive `useSyncExternalStore` syncing, reusing `PrivateMembersPicker` for mention-style member addition.
2. **Group + Individual Selection in Private Forum Topics (`app/components/forum/PrivateMembersPicker.tsx`, `app/forum/page.tsx`, `app/components/forum/ForumTopicDialogs.tsx`, `app/forum/[id]/page.tsx`)**:
   - Extended `PrivateMembersPicker` so users can add saved groups either via `@` / name autocomplete in the mention popover or via a compact `+ Add group...` selector alongside individual `@username` invitations.
   - Updated `resolvePrivateTopicParticipants`, `canUserAccessTopic`, and `updateTopicMetadataInState` to expand group members without duplicates and honor live `allowedGroupIds` membership.
3. **Database Schema Tables (`docs/crossword_assistant_db_schema.md`, `docs/PRD.md`)**:
   - Documented `user_groups`, `user_group_members`, and `forum_topic_allowed_groups` PostgreSQL tables, unique indexes, and Supabase RLS rules for future database integration.
4. **Unit Tests (`lib/dashboard/groups.test.ts`)**:
   - Added Vitest tests covering group CRUD validation, duplicate-name/empty-member guards, participant resolution across groups and individuals, and group-based private topic access checks.

---

## 13. Explicit Save-Button-Only Persistence Audit (2026-12-03)

Audited all saveable screens and modals across the application so edits remain in local draft state and only persist when the user explicitly presses Save (with Cancel discarding staged changes).

### What Changed and Why

1. **Dashboard Settings (`app/dashboard/settings/page.tsx`)**:
   - Buffered avatar uploads/removals and all Development Role & Plan Switcher controls (`planTier`, `dictionaryRole`, `forumRole`, `isSuperadmin`) alongside `defaultLanguageCode` and password changes inside draft state instead of saving immediately on input/file change.
   - Persists all staged settings together only when **Save Changes** is pressed, reverts all staged edits on **Cancel**, and displays a bilingual unsaved-changes banner whenever local edits differ from saved profile state.
2. **Languages & Frequency Admin (`app/dashboard/languages/page.tsx`, `lib/config/dictionaryConfig.ts`, `lib/config/dictionaryConfig.test.ts`)**:
   - Converted table Active/Inactive language toggles, the rolling window input, and Reset Defaults into staged draft state paired with unified **Cancel** and **Save Changes** controls (`applyLanguagePageDraftsInConfig`), preventing automatic `localStorage` persistence until **Save Changes** is pressed.
   - Kept Add/Edit Language (`Save Language`) and two-step Delete Language modals saving only on explicit modal confirmation.
   - Added unit coverage in `lib/config/dictionaryConfig.test.ts` and bilingual EN/SL copy in `lib/i18n/*`.
3. **Full App Screen Audit**:
   - Verified that Manage Dictionary (`/dashboard/manage-dictionary`), Forum Categories (`/dashboard/forum-categories`), User Groups (`/dashboard/groups`), Users (`/dashboard/users`), Forum Topic Create/Edit (`/forum`), and Comment Create/Edit (`/forum/[id]`) already require explicit Save/Submit button clicks before persisting.

---

## 14. Simplified Search History to Recent Searches Only (2026-12-03)

Removed Saved Searches from `/search` (`SearchWorkspace.tsx`), `lib/search/preferences.ts`, `lib/types/domain.ts`, `lib/search/preferences.test.ts`, and `lib/i18n/*`, keeping only Recent Searches with one-click re-run, individual item removal, and Clear recent.

