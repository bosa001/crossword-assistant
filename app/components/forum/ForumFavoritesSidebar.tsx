"use client";

import React from "react";
import Link from "next/link";
import { Lock, Megaphone, MessageSquare, Star } from "lucide-react";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  canUserAccessTopic,
  formatRelativeTimePair,
  getUserFavoriteTopicIds,
} from "@/lib/forum/store";
import { useForumStore, useLiveNowMs } from "@/lib/forum/useForumStore";

export function ForumFavoritesSidebar() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const forumState = useForumStore();
  const nowMs = useLiveNowMs();

  const favoriteIds = getUserFavoriteTopicIds(forumState, user?.id);
  const favoriteTopics = favoriteIds
    .map((id) =>
      forumState.topics.find(
        (topic) => topic.id === id && canUserAccessTopic(topic, user)
      )
    )
    .filter((topic): topic is NonNullable<typeof topic> => Boolean(topic));

  const showAds = user?.planTier !== "paid";

  return (
    <aside className="hidden lg:block w-72 shrink-0 p-5 self-start sticky top-[69px]">
      <div className="flex flex-col gap-4">
        {/* My Favorites Card */}
        <div className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 shadow-sm">
          <div className="flex items-center gap-2.5 mb-3.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 text-amber-700 dark:text-primary">
              <Star className="size-4 fill-current" />
            </span>
            <h2 className="text-sm font-bold tracking-tight text-ink-light dark:text-ink-dark">
              {t.forum.favoritesTitle}
            </h2>
          </div>

          {!user ? (
            <div className="rounded-xl border border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 p-3.5 text-center space-y-2.5">
              <p className="text-xs leading-relaxed text-ink-light/70 dark:text-ink-dark/70">
                {t.forum.favoritesGuestHint}
              </p>
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-lg h-8 px-3.5 bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-bold transition-colors"
              >
                {t.forum.goToLogin}
              </Link>
            </div>
          ) : favoriteTopics.length === 0 ? (
            <p className="rounded-xl border border-primary/10 bg-bg-light/70 dark:bg-bg-dark/60 p-3.5 text-xs leading-relaxed text-ink-light/65 dark:text-ink-dark/65">
              {t.forum.favoritesEmpty}
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {favoriteTopics.map((topic) => {
                const rel = formatRelativeTimePair(topic.lastPostAt, nowMs);
                return (
                  <Link
                    key={topic.id}
                    href={`/forum/${topic.id}`}
                    className="group rounded-xl border border-primary/10 bg-bg-light/75 dark:bg-bg-dark/60 p-3 transition-colors hover:border-primary/40 hover:bg-primary/10"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-bold text-ink-light dark:text-ink-dark group-hover:text-amber-700 dark:group-hover:text-primary line-clamp-2 leading-snug">
                        {topic.title}
                      </h3>
                      {topic.isLocked && (
                        <Lock
                          className="size-3.5 shrink-0 text-ink-light/45 dark:text-ink-dark/45 mt-0.5"
                          aria-label={t.forum.lockedLabel}
                        />
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-ink-light/60 dark:text-ink-dark/60">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <MessageSquare className="size-3" />
                        {topic.postCount}{" "}
                        {topic.postCount === 1
                          ? t.forum.replySingular
                          : t.forum.replies}
                      </span>
                      <span className="truncate">
                        {locale === "sl" ? rel.sl : rel.en}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* Ad Placeholder Card (hidden for paid tier) */}
        {showAds && (
          <div className="rounded-2xl border border-dashed border-primary/35 dark:border-primary/25 bg-surface-light/70 dark:bg-surface-dark/70 p-4 text-center">
            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-xl bg-primary/15 text-amber-700 dark:text-primary">
              <Megaphone className="size-5" />
            </div>
            <span className="inline-block rounded-md bg-primary/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-primary">
              {t.sidebar.adLabel}
            </span>
            <p className="mt-2 text-sm font-bold text-ink-light dark:text-ink-dark">
              {t.sidebar.adTitle}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-ink-light/65 dark:text-ink-dark/65">
              {t.sidebar.adDescription}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
