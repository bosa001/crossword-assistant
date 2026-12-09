"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import { DeletedUserBadge } from "@/app/components/common/DeletedUserBadge";
import { UserAvatar } from "@/app/components/common/UserAvatar";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  buildDeletedUserLookup,
  buildUserAvatarLookup,
  isAuthorDeleted,
  resolveUserAvatar,
} from "@/lib/dashboard/store";
import { useManagedUsersStore } from "@/lib/dashboard/useManagedUsersStore";
import { getRecentForumPostsFromStore } from "@/lib/forum/store";
import { useForumStore, useLiveNowMs } from "@/lib/forum/useForumStore";

export function RecentForumSidebar() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const forumState = useForumStore();
  const managedUsers = useManagedUsersStore();
  const deletedLookup = useMemo(
    () => buildDeletedUserLookup(managedUsers),
    [managedUsers]
  );
  const avatarLookup = useMemo(
    () => buildUserAvatarLookup(managedUsers, user),
    [managedUsers, user]
  );
  const nowMs = useLiveNowMs();
  const recentPosts = getRecentForumPostsFromStore(
    forumState.topics,
    forumState.posts,
    5,
    nowMs,
    user
  );

  return (
    <aside
      id="recent-forum"
      className="hidden xl:block w-72 shrink-0 p-5 self-start sticky top-[69px]"
    >
      <div className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 shadow-sm">
        <div className="flex items-center gap-2.5 mb-4 min-w-0">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-amber-700 dark:text-primary">
            <MessageSquare className="size-4" />
          </span>
          <h2 className="text-sm font-bold tracking-tight text-ink-light dark:text-ink-dark truncate">
            {t.sidebar.recentForumPosts}
          </h2>
        </div>

        <div className="flex flex-col gap-3">
          {recentPosts.map((post) => (
            <Link
              key={post.id}
              href={`/forum/${post.topicId}`}
              className="group block rounded-xl border border-primary/10 bg-bg-light/70 dark:bg-bg-dark/60 p-3 transition-colors hover:border-primary/35 hover:bg-primary/10 dark:hover:bg-primary/10"
            >
              <h3 className="text-xs font-bold text-ink-light dark:text-ink-dark group-hover:text-amber-700 dark:group-hover:text-primary mb-2 line-clamp-1">
                {post.topicTitle}
              </h3>
              <div className="flex items-start gap-2.5">
                <UserAvatar
                  nickname={post.authorName}
                  avatarUrl={resolveUserAvatar(
                    avatarLookup,
                    post.authorId,
                    post.authorName
                  )}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-ink-light dark:text-ink-dark flex flex-wrap items-center gap-1">
                    <span className="truncate">{post.authorName}</span>
                    {isAuthorDeleted(
                      deletedLookup,
                      post.authorId,
                      post.authorName
                    ) && (
                      <DeletedUserBadge
                        label={t.dashboard.users.deletedBadge}
                      />
                    )}
                    <span className="font-normal opacity-55">
                      · {locale === "sl" ? post.timeAgoSl : post.timeAgoEn}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-light/75 dark:text-ink-dark/75 line-clamp-2">
                    {post.excerpt}
                  </p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </aside>
  );
}
