"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Crown,
  HeartHandshake,
  Lightbulb,
  Lock,
  Search,
  Sparkles,
  Trophy,
  X,
  XCircle,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { UpgradePlanModal } from "@/app/components/dashboard/UpgradePlanModal";
import { BadgePill } from "@/app/components/forum/BadgePill";
import { UserAvatar } from "@/app/components/common/UserAvatar";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  FREE_MONTHLY_SUBMISSION_LIMIT,
  buildUserAvatarLookup,
  countMonthlySubmissions,
  getUserSearchMetrics,
  loadSubmissions,
  resolveUserAvatar,
} from "@/lib/dashboard/store";
import { useManagedUsersStore } from "@/lib/dashboard/useManagedUsersStore";
import { FORUM_BADGE_DEFINITIONS } from "@/lib/forum/jobs";
import { getBadgesForUser, getLeaderboardStats } from "@/lib/forum/store";
import { useForumStore } from "@/lib/forum/useForumStore";
import type { DictionarySubmission, ForumBadgeId } from "@/lib/types/domain";

const BADGE_ICON_MAP: Record<
  ForumBadgeId,
  React.ComponentType<{ className?: string }>
> = {
  first_post: Sparkles,
  topic_starter: Award,
  helpful_contributor: HeartHandshake,
  insightful_voice: Lightbulb,
  community_pillar: Crown,
};

function StatsContent() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const forumState = useForumStore();
  const managedUsers = useManagedUsersStore();

  const [submissions] = useState<DictionarySubmission[]>(() =>
    loadSubmissions()
  );
  const [searchMetrics] = useState(() =>
    user ? getUserSearchMetrics(user.id) : { todayCount: 0, monthCount: 0, totalCount: 0 }
  );
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [upgradedNotice, setUpgradedNotice] = useState(false);

  const userSubmissions = useMemo(() => {
    if (!user) return [];
    const lowerNick = user.nickname.trim().toLowerCase();
    return submissions.filter(
      (s) =>
        s.submittedById === user.id ||
        s.submittedBy.trim().toLowerCase() === lowerNick
    );
  }, [submissions, user]);

  const approvedCount = userSubmissions.filter(
    (s) => s.status === "approved"
  ).length;
  const pendingCount = userSubmissions.filter(
    (s) => s.status === "pending"
  ).length;
  const declinedCount = userSubmissions.filter(
    (s) => s.status === "declined"
  ).length;

  const monthlyUsed = user
    ? countMonthlySubmissions(submissions, user.id, user.nickname)
    : 0;

  const avatarLookup = useMemo(
    () => buildUserAvatarLookup(managedUsers, user),
    [managedUsers, user]
  );

  const userBadges = useMemo(
    () => getBadgesForUser(forumState, user?.id),
    [forumState, user?.id]
  );

  const leaderboard = useMemo(
    () => getLeaderboardStats(forumState, 5),
    [forumState]
  );

  if (!user) return null;

  const myForumStats = forumState.userStats[user.id] ?? {
    userId: user.id,
    userNickname: user.nickname,
    topicsCount: 0,
    postsCount: 0,
    reactionsReceived: 0,
    helpfulReceived: 0,
    bookmarksReceived: 0,
    points: 0,
    updatedAt: "",
  };

  const badgeById = new Map(userBadges.map((b) => [b.badgeId, b]));

  const formatShortDate = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat(locale === "sl" ? "sl-SI" : "en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  };

  const isPaid = user.planTier === "paid";
  const dailyLimit = isPaid ? Infinity : 10;
  const dailyRemaining =
    dailyLimit === Infinity
      ? Infinity
      : Math.max(0, dailyLimit - searchMetrics.todayCount);
  const monthlyPct = isPaid
    ? 0
    : Math.min(100, Math.round((monthlyUsed / FREE_MONTHLY_SUBMISSION_LIMIT) * 100));

  const submissionCards = [
    {
      label: t.dashboard.stats.totalSubmissions,
      value: userSubmissions.length,
      icon: BookOpen,
      tone: "text-amber-700 dark:text-primary",
    },
    {
      label: t.dashboard.stats.approvedCount,
      value: approvedCount,
      icon: CheckCircle2,
      tone: "text-emerald-800 dark:text-emerald-300",
    },
    {
      label: t.dashboard.stats.pendingCount,
      value: pendingCount,
      icon: Clock,
      tone: "text-amber-700 dark:text-amber-300",
    },
    {
      label: t.dashboard.stats.declinedCount,
      value: declinedCount,
      icon: XCircle,
      tone: "text-red-700 dark:text-red-300",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {t.dashboard.stats.title}
          </h1>
          <p className="mt-1 text-sm text-ink-light/70 dark:text-ink-dark/70">
            {t.dashboard.stats.subtitle}
          </p>
        </div>
      </div>

      {upgradedNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-300"
        >
          <span>{t.dashboard.settings.upgradedSuccess}</span>
          <button
            type="button"
            onClick={() => setUpgradedNotice(false)}
            aria-label={t.dashboard.users.cancel}
            className="inline-flex size-10 sm:size-7 items-center justify-center rounded-lg opacity-70 hover:opacity-100 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Plan Tier Summary */}
      <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-amber-700 dark:text-primary">
            <Crown className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-light/65 dark:text-ink-dark/65">
              {t.dashboard.stats.currentPlan}
            </p>
            <p className="text-base font-bold text-amber-700 dark:text-primary">
              {isPaid
                ? t.dashboard.settings.proTierName
                : t.dashboard.settings.freeTierName}
            </p>
            <p className="text-xs text-ink-light/70 dark:text-ink-dark/70 mt-0.5">
              {isPaid
                ? t.dashboard.settings.proTierSummary
                : t.dashboard.settings.freeTierSummary}
            </p>
          </div>
        </div>

        {!isPaid && (
          <button
            type="button"
            onClick={() => setUpgradeModalOpen(true)}
            className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary-hover px-4 text-sm font-bold text-primary-foreground shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>{t.dashboard.upgradeAction}</span>
            <ArrowUpRight className="size-4" />
          </button>
        )}
      </section>

      {/* Contribution Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {submissionCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink-light/70 dark:text-ink-dark/70">
                  {card.label}
                </span>
                <Icon className={`size-4 ${card.tone}`} />
              </div>
              <p className={`mt-2 text-3xl font-bold tabular-nums ${card.tone}`}>
                {card.value}
              </p>
            </div>
          );
        })}
      </section>

      {/* Search Usage & Monthly Quota */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <Search className="size-4 text-primary" />
            <h2 className="text-sm font-bold text-ink-light dark:text-ink-dark">
              {t.dashboard.stats.searchesToday} &amp; {t.dashboard.stats.searchesTotal}
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-4 tabular-nums">
            <div className="py-2 border-b border-primary/15">
              <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.stats.searchesToday}
              </p>
              <p className="mt-1 text-2xl font-bold text-ink-light dark:text-ink-dark">
                {searchMetrics.todayCount}
              </p>
            </div>
            <div className="py-2 border-b border-primary/15">
              <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.stats.dailyRemaining}
              </p>
              <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-primary">
                {dailyRemaining === Infinity
                  ? t.searchPage.unlimited
                  : `${dailyRemaining} / ${dailyLimit}`}
              </p>
            </div>
            <div className="py-2">
              <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.stats.searchesMonth}
              </p>
              <p className="mt-1 text-2xl font-bold text-ink-light dark:text-ink-dark">
                {searchMetrics.monthCount}
              </p>
            </div>
            <div className="py-2">
              <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.stats.searchesTotal}
              </p>
              <p className="mt-1 text-2xl font-bold text-ink-light dark:text-ink-dark">
                {searchMetrics.totalCount}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-ink-light dark:text-ink-dark">
              {t.dashboard.stats.monthlySubmissionQuota}
            </h2>
            <p className="mt-3 text-3xl font-bold tabular-nums text-amber-700 dark:text-primary">
              {isPaid
                ? t.dashboard.manageDictionary.unlimited
                : `${monthlyUsed} / ${FREE_MONTHLY_SUBMISSION_LIMIT}`}
            </p>
            <p className="mt-1 text-xs text-ink-light/65 dark:text-ink-dark/65">
              {isPaid
                ? t.dashboard.proMember
                : `${monthlyUsed} / ${FREE_MONTHLY_SUBMISSION_LIMIT} ${t.dashboard.stats.usedThisMonth}`}
            </p>
          </div>

          {!isPaid && (
            <div className="mt-5">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-primary/15">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${monthlyPct}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Recent Submissions */}
      <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-bold text-ink-light dark:text-ink-dark">
            {t.dashboard.stats.recentActivityTitle}
          </h2>
          <Link
            href="/dashboard/manage-dictionary"
            className="text-xs font-bold text-amber-700 dark:text-primary hover:underline"
          >
            {t.dashboard.nav.manageDictionary}
          </Link>
        </div>

        {userSubmissions.length === 0 ? (
          <p className="text-sm text-ink-light/65 dark:text-ink-dark/65">
            {t.dashboard.stats.noActivity}
          </p>
        ) : (
          <div className="divide-y divide-primary/15">
            {userSubmissions.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-bold text-ink-light dark:text-ink-dark">
                    {item.word}{" "}
                    <span className="font-mono text-xs font-normal uppercase text-ink-light/60 dark:text-ink-dark/60">
                      ({item.languageCode})
                    </span>
                  </p>
                  <p className="text-xs text-ink-light/70 dark:text-ink-dark/70 line-clamp-1">
                    {item.meaning}
                  </p>
                </div>
                <span className="text-xs font-semibold capitalize text-ink-light/75 dark:text-ink-dark/75">
                  {item.status === "approved"
                    ? t.dashboard.manageDictionary.statusApproved
                    : item.status === "declined"
                    ? t.dashboard.manageDictionary.statusDeclined
                    : t.dashboard.manageDictionary.statusPending}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Forum Community Badges, Stats & Leaderboard */}
      <section
        id="badges"
        className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm space-y-6 scroll-mt-24"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-ink-light dark:text-ink-dark flex items-center gap-2">
              <Trophy className="size-4 text-primary" />
              <span>{t.dashboard.gamification.sectionTitle}</span>
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-ink-light/70 dark:text-ink-dark/70">
              {t.dashboard.gamification.sectionSubtitle}
            </p>
          </div>

          <div className="rounded-xl border border-primary/25 bg-primary/10 px-4 py-2 text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 dark:text-primary">
              {t.dashboard.gamification.pointsLabel}
            </p>
            <p className="text-2xl font-bold tabular-nums text-amber-800 dark:text-primary">
              {myForumStats.points}
            </p>
          </div>
        </div>

        {/* User Forum Activity Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums">
          <div className="rounded-xl border border-primary/15 bg-bg-light/60 dark:bg-bg-dark/50 p-3">
            <p className="text-[11px] text-ink-light/65 dark:text-ink-dark/65">
              {t.dashboard.gamification.forumPostsLabel}
            </p>
            <p className="mt-1 text-xl font-bold text-ink-light dark:text-ink-dark">
              {myForumStats.postsCount}
            </p>
          </div>
          <div className="rounded-xl border border-primary/15 bg-bg-light/60 dark:bg-bg-dark/50 p-3">
            <p className="text-[11px] text-ink-light/65 dark:text-ink-dark/65">
              {t.dashboard.gamification.forumTopicsLabel}
            </p>
            <p className="mt-1 text-xl font-bold text-ink-light dark:text-ink-dark">
              {myForumStats.topicsCount}
            </p>
          </div>
          <div className="rounded-xl border border-primary/15 bg-bg-light/60 dark:bg-bg-dark/50 p-3">
            <p className="text-[11px] text-ink-light/65 dark:text-ink-dark/65">
              {t.dashboard.gamification.reactionsReceivedLabel}
            </p>
            <p className="mt-1 text-xl font-bold text-ink-light dark:text-ink-dark">
              {myForumStats.reactionsReceived}
            </p>
          </div>
          <div className="rounded-xl border border-primary/15 bg-bg-light/60 dark:bg-bg-dark/50 p-3">
            <p className="text-[11px] text-ink-light/65 dark:text-ink-dark/65">
              {t.dashboard.gamification.helpfulReceivedLabel}
            </p>
            <p className="mt-1 text-xl font-bold text-amber-700 dark:text-primary">
              {myForumStats.helpfulReceived}
            </p>
          </div>
          <div className="rounded-xl border border-primary/15 bg-bg-light/60 dark:bg-bg-dark/50 p-3 col-span-2 sm:col-span-1">
            <p className="text-[11px] text-ink-light/65 dark:text-ink-dark/65">
              {t.dashboard.gamification.bookmarksReceivedLabel}
            </p>
            <p className="mt-1 text-xl font-bold text-ink-light dark:text-ink-dark">
              {myForumStats.bookmarksReceived}
            </p>
          </div>
        </div>

        {/* Milestone Badges Grid */}
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-ink-light dark:text-ink-dark">
            {t.dashboard.gamification.earnedBadgesTitle} ({userBadges.length}/
            {FORUM_BADGE_DEFINITIONS.length})
          </h3>

          {userBadges.length === 0 && (
            <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
              {t.dashboard.gamification.noBadgesYet}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {FORUM_BADGE_DEFINITIONS.map((def) => {
              const earned = badgeById.get(def.id);
              const meta = t.dashboard.gamification.badges[def.id];
              const Icon = BADGE_ICON_MAP[def.id];

              return (
                <div
                  key={def.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    earned
                      ? "border-primary/40 bg-primary/10"
                      : "border-primary/15 bg-bg-light/40 dark:bg-bg-dark/40 opacity-75"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${
                          earned
                            ? "bg-primary text-primary-foreground"
                            : "bg-ink-light/10 dark:bg-ink-dark/10 text-ink-light/55 dark:text-ink-dark/55"
                        }`}
                      >
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-ink-light dark:text-ink-dark">
                          {meta.name}
                        </p>
                        <p className="text-[11px] font-semibold text-ink-light/60 dark:text-ink-dark/60">
                          {earned
                            ? `${t.dashboard.gamification.unlockedLabel} · ${formatShortDate(
                                earned.awardedAt
                              )}`
                            : t.dashboard.gamification.lockedLabel}
                        </p>
                      </div>
                    </div>
                    {!earned && (
                      <Lock className="size-3.5 shrink-0 text-ink-light/40 dark:text-ink-dark/40" />
                    )}
                  </div>
                  <p className="mt-2.5 text-xs text-ink-light/75 dark:text-ink-dark/75">
                    {meta.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Community Contributors Leaderboard Preview */}
        {leaderboard.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-primary/15">
            <div>
              <h3 className="text-sm font-bold text-ink-light dark:text-ink-dark">
                {t.dashboard.gamification.leaderboardTitle}
              </h3>
              <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.gamification.leaderboardSubtitle}
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b border-primary/15 text-[11px] font-bold uppercase tracking-wider text-ink-light/55 dark:text-ink-dark/55">
                    <th className="py-2 pr-3">{t.dashboard.gamification.colRank}</th>
                    <th className="py-2 pr-3">{t.dashboard.gamification.colMember}</th>
                    <th className="py-2 px-3 text-right">{t.dashboard.gamification.colPoints}</th>
                    <th className="py-2 px-3 text-right">{t.dashboard.gamification.colHelpful}</th>
                    <th className="py-2 pl-3 text-right">{t.dashboard.gamification.colPosts}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-primary/10 tabular-nums">
                  {leaderboard.map((row, index) => {
                    const rowBadges = getBadgesForUser(forumState, row.userId);
                    const isSelf = row.userId === user.id;
                    return (
                      <tr
                        key={row.userId}
                        className={isSelf ? "bg-primary/8 font-semibold" : ""}
                      >
                        <td className="py-2.5 pr-3 font-bold text-amber-800 dark:text-primary">
                          #{index + 1}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <UserAvatar
                              nickname={row.userNickname}
                              avatarUrl={resolveUserAvatar(
                                avatarLookup,
                                row.userId,
                                row.userNickname
                              )}
                              size="xs"
                            />
                            <span className="font-semibold text-ink-light dark:text-ink-dark">
                              {row.userNickname}
                            </span>
                            {rowBadges.slice(0, 2).map((b) => (
                              <BadgePill
                                key={b.id}
                                badgeId={b.badgeId}
                                compact
                              />
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-amber-800 dark:text-primary">
                          {row.points}
                        </td>
                        <td className="py-2.5 px-3 text-right text-ink-light/75 dark:text-ink-dark/75">
                          {row.helpfulReceived}
                        </td>
                        <td className="py-2.5 pl-3 text-right text-ink-light/75 dark:text-ink-dark/75">
                          {row.postsCount}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <UpgradePlanModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        onUpgraded={() => setUpgradedNotice(true)}
      />
    </div>
  );
}

export default function StatsPage() {
  return (
    <DashboardShell>
      <StatsContent />
    </DashboardShell>
  );
}
