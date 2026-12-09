# 📘 Product Requirements Document (PRD)

## Forum Feature for Crossword Assistant App

---

## 1. Overview
The **Forum Feature** will enable users of the Crossword Assistant application to discuss crossword-related topics, share solving tips, and interact with the community. The forum will support both **public and private discussions**, a **favorites system**, **notifications**, and a **moderation framework**. It must integrate seamlessly into the app’s UI, work across devices, and be scalable for future enhancements.

This PRD consolidates the initial specification from `forum-feature-prompt.md` with our refined architecture, database schema, UI/UX flows, triggers, and roadmap. It is designed to be shared directly with developers for implementation.

---

## 2. Goals
- Provide a platform for users to **create, view, and engage in discussions**.
- Support both **public** and **private/restricted topics**.
- Create a foundation for **moderation, notifications, gamification, and search**.
- Ensure **security and privacy** by enforcing RLS at the DB level.
- Deliver a **mobile-friendly, accessible, and performant** experience.

---

## 3. Core Features

### Topics
- Users can create new topics with title, description, category, and privacy (`public`, `private`, `restricted`).
- Public topics: visible to all.
- Private topics: invitation-only.
- Restricted topics: all registered users can view, but posting is controlled.
- Topics support pinned, locked, and soft-deletion (`deleted_at`).

### Posts
- Flat structure with optional `reply_to_post_id` and `quoted_post_id`.
- Supports rich-text/Markdown, quoting UI, mentions.
- Soft deletion (`deleted_at`) for moderation.
- Edited posts marked with `is_edited`.

### Reactions & Bookmarks
- Users can react to posts with one or more reaction types.
- Users can bookmark posts for later reference.

### Favorites
- Users can favorite topics for quick access.

### Notifications 🔔
- Events that generate notifications:
  - Reply to post.
  - Quote post.
  - Mention (`@username`).
  - Invitation to private topic.
  - Badge awarded.
- Notifications stored in `forum_notifications`, markable as read.
- Future: batching, digests, push/email delivery.

### Moderation 🛡️
- Moderators and admins can lock/unlock topics, pin/unpin topics, soft delete posts/topics, revoke invitations.
- Actions logged in `forum_moderation_logs` for audit trail.
- Support for user flagging (future).

### User Gamification
- Badges (`forum_user_badges`) awarded for milestones (e.g., first post, helpful contributor).
- Future: leaderboards via `forum_user_stats`.

### Search
- Full-text search across topic titles and post content.
- Filters: category, author, date, popularity.
- Implement with Postgres FTS; scalable to external search engines.

### Integration with Crossword Assistant
- Add **Forum** button in navigation.
- Forum page with topic list + topic detail views.
- Latest public posts displayed in **search page sidebar**.
- User profile integration.

---

## 4. Database Schema (Phase 1)

### forum_topics
- **Columns**: id, title, description, category, privacy, created_by, created_at, updated_at, deleted_at, pinned, locked, post_count, last_post_at.
- **Indexes**: `(category, last_post_at DESC)`, `(privacy, last_post_at DESC)`, `(pinned DESC, last_post_at DESC)`.
- **Triggers**: increment `post_count`, update `last_post_at` on new post; cascade soft delete.

### forum_posts
- **Columns**: id, topic_id, created_by, content, reply_to_post_id, quoted_post_id, created_at, updated_at, deleted_at, is_edited.
- **Indexes**: `(topic_id, created_at)`, `(reply_to_post_id)`, `(quoted_post_id)`, `(deleted_at)`.
- **Triggers**: update topic metadata on insert/delete; set `is_edited` when updated.

### forum_topic_favorites
- **Columns**: id, topic_id, user_id, created_at.
- **Indexes**: unique `(topic_id, user_id)`, `(user_id, created_at)`.

### forum_post_reactions
- **Columns**: id, post_id, user_id, reaction_type, created_at.
- **Indexes**: unique `(post_id, user_id, reaction_type)`, `(post_id, reaction_type)`, `(user_id, created_at)`.
- **Triggers**: optional update of cached reaction counts.

### forum_post_bookmarks
- **Columns**: id, post_id, user_id, created_at.
- **Indexes**: unique `(post_id, user_id)`, `(user_id, created_at)`.

---

## 5. Security (RLS Policies)
- **forum_topics**: enforce privacy; update/delete by creator or moderator.
- **forum_posts**: same visibility; update/delete only by author or moderator.
- **forum_topic_favorites / forum_post_reactions / forum_post_bookmarks**: insert/delete only by owner; select open.
- **forum_notifications**: users can only access their own notifications.
- **forum_moderation_logs**: restricted to moderators/admins; immutable.

---

## 6. UI/UX Flows (Phase 1)

### Navigation
- Forum button in header → `/forum`.
- Left sidebar (homepage): Displays latest public posts. For registered users, this sidebar will also include private posts from topics they are members of.

### Forum Landing Page
- Left sidebar: categories filter, favorites list.
- Main content: topic list with sorting (newest, active, popular).
- New Topic button → creation modal.

### Topic Detail Page
- Header: title, category, creator, pinned/locked indicators.
- Flat chronological post feed.
- Actions: reply, quote, react, bookmark.
- Composer: rich-text editor with mentions, reply/quote handling.
- Soft delete for posts (author only).
- Locked topics disable composer.

### Profile Integration
- Show topics created, posts made, favorites, bookmarks, badges.

### Mobile UX
- Swipe right: back to topic list.
- Swipe left: notifications panel.
- Floating + button for new topic/post.
- Collapsible sidebars.

### Accessibility
- Keyboard shortcuts: `n` (new topic), `r` (reply), `m` (notifications).
- ARIA labels + screen reader support.

---

## 7. Roadmap

### Phase 1 – Foundation (MVP)
- Tables: topics, posts, favorites, reactions, bookmarks.
- Flat post model with replies + quotes.
- Soft deletion (`deleted_at`).
- Basic RLS (topics, posts, favorites).
- UI: Forum landing page, topic detail page, post composer.
- Basic keyword search on topic titles for the Forum Landing Page.
- Sidebar integration with latest posts.

### Phase 2 – Core Community Features
- Private topics (`forum_topic_invitations`).
- Notifications + triggers.
- Moderation logs.
- User badges.

### Phase 3 – Enhancements
- Full-text search.
- Advanced reactions.
- Flagging posts + moderation queue.
- User stats for leaderboards.
- Email/push notifications.

### Phase 4 – Scaling & Optimization
- Rate limiting + spam prevention.
- Notification archival.
- Async background jobs.
- Expanded moderation tools.

---

## 8. Phase 1 Implementation Plan

### Database
- Create `forum_topics`, `forum_posts`, `forum_topic_favorites`, `forum_post_reactions`, `forum_post_bookmarks`.
- Add `deleted_at` to topics & posts.
- Add unique constraints, FKs, indexes.
- Implement RLS for core tables.

### Backend
- Validate topic creation (title, description, privacy).
- Validate post creation (sanitize Markdown, non-empty).
- Maintain `post_count` and `last_post_at` in `forum_topics`.
- Soft delete handling (`deleted_at`).
- Error logging.

### Frontend
- [x] Forum navigation entry.
- [x] Forum Landing Page with sorting, filters, favorites, latest posts.
- [x] Topic Detail Page with flat post feed, composer, actions.
- [x] Reply/quote handling (`reply_to_post_id`, `quoted_post_id`).
- [x] Favorites & bookmarks UI.
- [x] Soft delete for posts.
- [x] Locking disables composer.

### Integration
- [x] Show latest posts in search sidebar.
- [x] Link to user profiles.
- [x] Dark/light theme.
- [x] Responsive mobile layout.

### QA & Testing
- Test RLS policies for guest, user, moderator.
- Validate create/edit/delete for topics and posts.
- Test favorites, bookmarks, reactions.
- Validate `deleted_at` handling.
- Verify sidebar latest posts.

### TODO
1. Database (Schema + RLS)
[ ] Create tables:
  - forum_topics
  - forum_posts (with reply_to_post_id, quoted_post_id)
  - forum_topic_favorites
  - forum_post_reactions
  - forum_post_bookmarks
[ ] Add deleted_at (soft delete) to forum_topics & forum_posts.
[ ] Add uniqueness constraints for favorites, bookmarks, reactions.
[ ] Add foreign key constraints.
[ ] Add indexes for posts, topics, replies, quotes.
[ ] Implement RLS for topics, posts, favorites, reactions, bookmarks.

2. Backend (Supabase Functions / Logic)
[ ] Validate topic creation (title, description, privacy).
[ ] Validate post creation (sanitize Markdown, prevent empty posts).
[ ] Maintain denormalized fields: update post_count, last_post_at.
[ ] Implement soft delete handling (deleted_at).
- Add error handling + logging.
- Implement logic to prevent duplicate posts (e.g., based on content and time).
- Define and implement rate limits for post creation to prevent abuse.
- Define behavior for deleted quoted posts (e.g., display a "quoted post deleted" message or remove the quote).

3. Frontend (UI Components)
[X]Add “Forum” button in header nav → /forum.
[X]Forum Landing Page:
  - Topic list, sorting, filters, favorites, latest posts.
[x] Topic Detail Page:
  - Header, posts feed, actions (reply, quote, react, bookmark).
  - Composer with mentions.
[x] Reply flow → set reply_to_post_id.
[x] Quote flow → set quoted_post_id.
[x] Favorites & bookmarks toggles.
[ ] Soft delete for posts (author only).
[ ] Locked topics disable composer.

4. Integration
[x] Show latest public posts in search page sidebar.
[x] Link user profiles from posts.
[x] Support dark/light themes.
[x] Responsive design for mobile.

5. QA & Testing
[ ] Verify RLS policies with guest, user, moderator roles.
[ ] Test topic/post create/edit/delete.
[ ] Test favorites, bookmarks, reactions.
[ ] Verify deleted_at hides content.
[ ] Verify sidebar latest posts integration.

---


## 9. Notes
- Foundation built in Phase 1 ensures scalability.
- RLS + triggers enforce secure, automated flows.
- Iterative roadmap enables gradual but robust feature growth.
