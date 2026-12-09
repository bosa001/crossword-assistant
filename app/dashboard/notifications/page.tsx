"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  AtSign,
  Award,
  Bell,
  Check,
  CheckCheck,
  Info,
  MessageSquare,
  Shield,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  formatRelativeTimePair,
  getNotificationsForUser,
  markAllNotificationsReadInState,
  markNotificationReadInState,
  saveForumState,
} from "@/lib/forum/store";
import { useForumStore, useLiveNowMs } from "@/lib/forum/useForumStore";
import type { ForumNotification, ForumNotificationType } from "@/lib/types/domain";

function getNotificationIcon(type: ForumNotificationType) {
  if (type === "reply") return MessageSquare;
  if (type === "mention") return AtSign;
  if (type === "private_invite") return Shield;
  return Award;
}

function getNotificationTone(type: ForumNotificationType): string {
  if (type === "reply") {
    return "bg-primary/15 text-amber-800 dark:text-primary";
  }
  if (type === "mention") {
    return "bg-sky-500/15 text-sky-700 dark:text-sky-300";
  }
  if (type === "private_invite") {
    return "bg-amber-500/15 text-amber-800 dark:text-amber-300";
  }
  return "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300";
}

function NotificationsContent() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const forumState = useForumStore();
  const nowMs = useLiveNowMs();
  const [filterMode, setFilterMode] = useState<"all" | "unread">("all");

  const notifications = useMemo(
    () => getNotificationsForUser(forumState, user?.id, user?.nickname),
    [forumState, user?.id, user?.nickname]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const filtered = useMemo(
    () =>
      filterMode === "unread"
        ? notifications.filter((n) => !n.isRead)
        : notifications,
    [notifications, filterMode]
  );

  if (!user) return null;

  const handleMarkRead = (notificationId: string) => {
    saveForumState(
      markNotificationReadInState(
        forumState,
        user.id,
        notificationId,
        user.nickname
      )
    );
  };

  const handleMarkAllRead = () => {
    if (unreadCount === 0) return;
    saveForumState(
      markAllNotificationsReadInState(forumState, user.id, user.nickname)
    );
  };

  const formatTitle = (n: ForumNotification): string => {
    if (n.type === "reply") {
      return t.dashboard.notifications.descReply
        .replace("{actor}", n.actorName ?? "")
        .replace("{topic}", n.topicTitle ?? "");
    }
    if (n.type === "mention") {
      return t.dashboard.notifications.descMention
        .replace("{actor}", n.actorName ?? "")
        .replace("{topic}", n.topicTitle ?? "");
    }
    if (n.type === "private_invite") {
      return t.dashboard.notifications.descPrivateInvite
        .replace("{actor}", n.actorName ?? "")
        .replace("{topic}", n.topicTitle ?? "");
    }
    const badgeName = n.badgeId
      ? t.dashboard.gamification.badges[n.badgeId].name
      : "";
    return t.dashboard.notifications.descBadgeAwarded.replace(
      "{badge}",
      badgeName
    );
  };

  const getTypeLabel = (type: ForumNotificationType): string => {
    if (type === "reply") return t.dashboard.notifications.typeReply;
    if (type === "mention") return t.dashboard.notifications.typeMention;
    if (type === "private_invite") {
      return t.dashboard.notifications.typePrivateInvite;
    }
    return t.dashboard.notifications.typeBadgeAwarded;
  };

  const getDestinationHref = (n: ForumNotification): string | null => {
    if (n.type === "badge_awarded") return "/dashboard/stats#badges";
    if (!n.topicId) return null;
    return n.postId ? `/forum/${n.topicId}#post-${n.postId}` : `/forum/${n.topicId}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {t.dashboard.notifications.title}
          </h1>
          <p className="mt-1 text-sm text-ink-light/70 dark:text-ink-dark/70">
            {t.dashboard.notifications.subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={handleMarkAllRead}
          disabled={unreadCount === 0}
          className="inline-flex h-12 sm:h-10 items-center justify-center gap-2 rounded-xl border border-primary/25 bg-surface-light dark:bg-surface-dark px-4 text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
        >
          <CheckCheck className="size-4 text-amber-700 dark:text-primary" />
          <span>{t.dashboard.notifications.markAllRead}</span>
        </button>
      </div>

      {/* Dashboard-only notice */}
      <div className="flex items-start gap-3 rounded-2xl border border-primary/25 bg-primary/8 px-4 py-3 text-xs sm:text-sm text-ink-light/85 dark:text-ink-dark/85">
        <Info className="size-4 shrink-0 text-amber-700 dark:text-primary mt-0.5" />
        <p>{t.dashboard.notifications.dashboardOnlyNote}</p>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setFilterMode("all")}
          className={`inline-flex min-h-12 sm:min-h-9 items-center gap-2 rounded-xl px-4 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
            filterMode === "all"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "border border-primary/20 bg-surface-light dark:bg-surface-dark text-ink-light/80 dark:text-ink-dark/80 hover:border-primary"
          }`}
        >
          <span>{t.dashboard.notifications.filterAll}</span>
          <span className="tabular-nums opacity-85">({notifications.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode("unread")}
          className={`inline-flex min-h-12 sm:min-h-9 items-center gap-2 rounded-xl px-4 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
            filterMode === "unread"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "border border-primary/20 bg-surface-light dark:bg-surface-dark text-ink-light/80 dark:text-ink-dark/80 hover:border-primary"
          }`}
        >
          <span>{t.dashboard.notifications.filterUnread}</span>
          <span className="tabular-nums opacity-85">({unreadCount})</span>
        </button>
      </div>

      {/* Notification List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-10 text-center shadow-xs">
          <Bell className="mx-auto size-8 text-primary/65 mb-3" />
          <p className="text-sm font-medium text-ink-light/70 dark:text-ink-dark/70">
            {filterMode === "unread"
              ? t.dashboard.notifications.emptyUnread
              : t.dashboard.notifications.emptyAll}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((n) => {
            const Icon = getNotificationIcon(n.type);
            const rel = formatRelativeTimePair(n.createdAt, nowMs);
            const href = getDestinationHref(n);

            return (
              <div
                key={n.id}
                className={`rounded-2xl border p-4 sm:p-5 transition-colors shadow-xs ${
                  n.isRead
                    ? "border-primary/15 bg-surface-light/80 dark:bg-surface-dark/70"
                    : "border-primary/40 bg-surface-light dark:bg-surface-dark"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${getNotificationTone(
                        n.type
                      )}`}
                    >
                      <Icon className="size-4" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                        <span className="uppercase tracking-wider text-amber-800 dark:text-primary">
                          {getTypeLabel(n.type)}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                            n.isRead
                              ? "bg-ink-light/10 dark:bg-ink-dark/10 text-ink-light/60 dark:text-ink-dark/60"
                              : "bg-primary/20 text-amber-800 dark:text-primary"
                          }`}
                        >
                          {n.isRead
                            ? t.dashboard.notifications.readBadge
                            : t.dashboard.notifications.unreadBadge}
                        </span>
                        <span className="font-normal text-ink-light/55 dark:text-ink-dark/55">
                          · {locale === "sl" ? rel.sl : rel.en}
                        </span>
                      </div>

                      <p className="mt-1 text-sm font-bold text-ink-light dark:text-ink-dark">
                        {formatTitle(n)}
                      </p>

                      {n.excerpt && (
                        <p className="mt-1 text-xs text-ink-light/70 dark:text-ink-dark/70 line-clamp-2">
                          {n.excerpt}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 sm:pt-0.5">
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(n.id)}
                        className="inline-flex min-h-12 sm:min-h-8 items-center justify-center gap-1.5 rounded-xl border border-primary/25 px-3 text-xs font-semibold text-ink-light/80 dark:text-ink-dark/80 hover:border-primary hover:bg-primary/10 cursor-pointer whitespace-nowrap"
                      >
                        <Check className="size-3.5" />
                        <span>{t.dashboard.notifications.markRead}</span>
                      </button>
                    )}

                    {href && (
                      <Link
                        href={href}
                        onClick={() => {
                          if (!n.isRead) handleMarkRead(n.id);
                        }}
                        className="inline-flex min-h-12 sm:min-h-8 items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary-hover px-3.5 text-xs font-bold text-primary-foreground shadow-xs whitespace-nowrap"
                      >
                        <span>
                          {n.type === "badge_awarded"
                            ? t.dashboard.notifications.viewBadges
                            : t.dashboard.notifications.openTopic}
                        </span>
                        <ArrowRight className="size-3.5" />
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function NotificationsPage() {
  return (
    <DashboardShell>
      <NotificationsContent />
    </DashboardShell>
  );
}
