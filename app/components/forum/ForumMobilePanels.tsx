"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, Lock, MessageSquare, Star } from "lucide-react";
import { DeletedUserBadge } from "@/app/components/common/DeletedUserBadge";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  buildDeletedUserLookup,
  isAuthorDeleted,
} from "@/lib/dashboard/store";
import { useManagedUsersStore } from "@/lib/dashboard/useManagedUsersStore";
import {
  canUserAccessTopic,
  formatRelativeTimePair,
  getRecentForumPostsFromStore,
  getUserFavoriteTopicIds,
} from "@/lib/forum/store";
import { useForumStore, useLiveNowMs } from "@/lib/forum/useForumStore";

export function ForumMobilePanels() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const forumState = useForumStore();
  const managedUsers = useManagedUsersStore();
  const deletedLookup = useMemo(
    () => buildDeletedUserLookup(managedUsers),
    [managedUsers]
  );
  const nowMs = useLiveNowMs();

  const [openPanel, setOpenPanel] = useState<"recent" | "favorites" | null>(null);

  const recentPosts = getRecentForumPostsFromStore(
    forumState.topics,
    forumState.posts,
    5,
    nowMs,
    user
  );

  const favoriteIds = getUserFavoriteTopicIds(forumState, user?.id);
  const favoriteTopics = favoriteIds
    .map((id) =>
      forumState.topics.find(
        (topic) => topic.id === id && canUserAccessTopic(topic, user)
      )
    )
    .filter((topic): topic is NonNullable<typeof topic> => Boolean(topic));

  const togglePanel = (panel: "recent" | "favorites") => {
    setOpenPanel((prev) => (prev === panel ? null : panel));
  };

  return (
    <div className="xl:hidden mb-4 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => togglePanel("recent")}
          aria-expanded={openPanel === "recent"}
          aria-controls="mobile-recent-posts-panel"
          className={`inline-flex items-center gap-2 rounded-xl h-12 px-4 border text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
            openPanel === "recent"
              ? "border-primary bg-primary/15 text-amber-800 dark:text-primary"
              : "border-primary/25 bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark hover:border-primary"
          }`}
        >
          <MessageSquare className="size-3.5 text-primary" />
          <span>{t.forum.mobileRecentPostsToggle}</span>
          <span className="tabular-nums opacity-70">({recentPosts.length})</span>
          <ChevronDown
            className={`size-3.5 transition-transform duration-200 ${
              openPanel === "recent" ? "rotate-180" : ""
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => togglePanel("favorites")}
          aria-expanded={openPanel === "favorites"}
          aria-controls="mobile-favorites-panel"
          className={`lg:hidden inline-flex items-center gap-2 rounded-xl h-12 px-4 border text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
            openPanel === "favorites"
              ? "border-primary bg-primary/15 text-amber-800 dark:text-primary"
              : "border-primary/25 bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark hover:border-primary"
          }`}
        >
          <Star className="size-3.5 text-primary fill-current" />
          <span>{t.forum.mobileFavoritesToggle}</span>
          <span className="tabular-nums opacity-70">({favoriteTopics.length})</span>
          <ChevronDown
            className={`size-3.5 transition-transform duration-200 ${
              openPanel === "favorites" ? "rotate-180" : ""
            }`}
          />
        </button>
      </div>

      {openPanel === "recent" && (
        <div
          id="mobile-recent-posts-panel"
          className="rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-3.5 shadow-xs space-y-2.5"
        >
          {recentPosts.map((post) => (
            <Link
              key={post.id}
              href={`/forum/${post.topicId}`}
              className="block rounded-xl border border-primary/10 bg-bg-light/70 dark:bg-bg-dark/60 p-3 hover:border-primary/35 transition-colors"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-xs font-bold text-ink-light dark:text-ink-dark truncate">
                  {post.topicTitle}
                </span>
                <span className="text-[11px] text-ink-light/55 dark:text-ink-dark/55 shrink-0">
                  {locale === "sl" ? post.timeAgoSl : post.timeAgoEn}
                </span>
              </div>
              <p className="text-xs text-ink-light/75 dark:text-ink-dark/75 line-clamp-2">
                <strong className="inline-flex items-center gap-1 font-semibold text-ink-light dark:text-ink-dark">
                  <span>{post.authorName}</span>
                  {isAuthorDeleted(
                    deletedLookup,
                    post.authorId,
                    post.authorName
                  ) && (
                    <DeletedUserBadge
                      label={t.dashboard.users.deletedBadge}
                    />
                  )}
                  <span>:</span>
                </strong>{" "}
                {post.excerpt}
              </p>
            </Link>
          ))}
        </div>
      )}

      {openPanel === "favorites" && (
        <div
          id="mobile-favorites-panel"
          className="lg:hidden rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-3.5 shadow-xs space-y-2.5"
        >
          {!user ? (
            <div className="flex items-center justify-between gap-3 p-1">
              <p className="text-xs text-ink-light/70 dark:text-ink-dark/70">
                {t.forum.favoritesGuestHint}
              </p>
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-xl h-12 px-4 bg-primary text-primary-foreground text-xs font-bold whitespace-nowrap shrink-0"
              >
                {t.forum.goToLogin}
              </Link>
            </div>
          ) : favoriteTopics.length === 0 ? (
            <p className="text-xs text-ink-light/65 dark:text-ink-dark/65 p-1">
              {t.forum.favoritesEmpty}
            </p>
          ) : (
            favoriteTopics.map((topic) => {
              const rel = formatRelativeTimePair(topic.lastPostAt, nowMs);
              return (
                <Link
                  key={topic.id}
                  href={`/forum/${topic.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-primary/10 bg-bg-light/70 dark:bg-bg-dark/60 p-3 hover:border-primary/35 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ink-light dark:text-ink-dark truncate">
                      {topic.title}
                    </p>
                    <p className="text-[11px] text-ink-light/60 dark:text-ink-dark/60 tabular-nums mt-0.5">
                      {topic.postCount}{" "}
                      {topic.postCount === 1
                        ? t.forum.replySingular
                        : t.forum.replies}{" "}
                      · {locale === "sl" ? rel.sl : rel.en}
                    </p>
                  </div>
                  {topic.isLocked && (
                    <Lock className="size-3.5 shrink-0 text-ink-light/45 dark:text-ink-dark/45" />
                  )}
                </Link>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
