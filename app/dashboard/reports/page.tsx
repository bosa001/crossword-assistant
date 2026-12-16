"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ExternalLink,
  Flag,
  MessageSquare,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { DeletedUserBadge } from "@/app/components/common/DeletedUserBadge";
import {
  PaginationFooter,
  useStoredPageSize,
} from "@/app/components/common/PaginationFooter";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { SafeFormattedText } from "@/app/components/forum/SafeFormattedText";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  buildDeletedUserLookup,
  formatSubmissionDateTooltip,
  isAuthorDeleted,
} from "@/lib/dashboard/store";
import { useManagedUsersStore } from "@/lib/dashboard/useManagedUsersStore";
import {
  formatRelativeTimePair,
  isForumModerator,
  resolvePostFlagInState,
  saveForumState,
} from "@/lib/forum/store";
import {
  refreshForumReportsFromServer,
  syncReportDecisionToServer,
  useForumStore,
  useLiveNowMs,
} from "@/lib/forum/useForumStore";
import { detectInjectionAttempt } from "@/lib/security/validation";
import type {
  ForumPost,
  ForumPostFlag,
  ForumPostFlagReason,
  ForumPostFlagStatus,
  ForumTopic,
} from "@/lib/types/domain";

type ReportStatusFilter = "all" | ForumPostFlagStatus;
type ReportReasonFilter = "all" | ForumPostFlagReason;

const REPORTS_PAGE_SIZE_STORAGE_KEY = "ca-reports-page-size-v1";
const REPORTS_PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const;

function ForumReportsContent() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const forumState = useForumStore();
  const managedUsers = useManagedUsersStore();
  const nowMs = useLiveNowMs();

  const [statusFilter, setStatusFilter] = useState<ReportStatusFilter>("open");
  const [reasonFilter, setReasonFilter] = useState<ReportReasonFilter>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useStoredPageSize(
    REPORTS_PAGE_SIZE_STORAGE_KEY,
    REPORTS_PAGE_SIZE_OPTIONS,
    10
  );

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reviewingFlag, setReviewingFlag] = useState<ForumPostFlag | null>(null);
  const [decisionNote, setDecisionNote] = useState<string>("");
  const [modalError, setModalError] = useState<string | null>(null);

  const canModerate = isForumModerator(user);

  useEffect(() => {
    if (!canModerate) return;
    void refreshForumReportsFromServer();
  }, [canModerate]);

  const deletedUsersLookup = useMemo(
    () => buildDeletedUserLookup(managedUsers),
    [managedUsers]
  );

  const postsById = useMemo(() => {
    const map = new Map<number, ForumPost>();
    for (const p of forumState.posts) {
      map.set(p.id, p);
    }
    return map;
  }, [forumState.posts]);

  const topicsById = useMemo(() => {
    const map = new Map<number, ForumTopic>();
    for (const topic of forumState.topics) {
      map.set(topic.id, topic);
    }
    return map;
  }, [forumState.topics]);

  const counts = useMemo(() => {
    let open = 0;
    let resolved = 0;
    let dismissed = 0;
    for (const f of forumState.postFlags) {
      if (f.status === "open") open += 1;
      else if (f.status === "resolved") resolved += 1;
      else dismissed += 1;
    }
    return {
      open,
      resolved,
      dismissed,
      all: forumState.postFlags.length,
    };
  }, [forumState.postFlags]);

  const sortedAndFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = forumState.postFlags.filter((flag) => {
      if (statusFilter !== "all" && flag.status !== statusFilter) return false;
      if (reasonFilter !== "all" && flag.reason !== reasonFilter) return false;
      if (!q) return true;

      const livePost = postsById.get(flag.postId);
      const haystack = [
        flag.topicTitle,
        flag.postAuthorName,
        flag.reportedByName,
        flag.postExcerpt,
        livePost?.content ?? "",
        flag.details ?? "",
        flag.resolutionNote ?? "",
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });

    const statusOrder: Record<ForumPostFlagStatus, number> = {
      open: 0,
      resolved: 1,
      dismissed: 2,
    };

    return [...list].sort((a, b) => {
      const statusDiff = statusOrder[a.status] - statusOrder[b.status];
      if (statusDiff !== 0) return statusDiff;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [
    forumState.postFlags,
    statusFilter,
    reasonFilter,
    searchQuery,
    postsById,
  ]);

  const totalResults = sortedAndFiltered.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedFlags = sortedAndFiltered.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );
  const fromIdx = totalResults === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const toIdx = Math.min(safePage * pageSize, totalResults);

  if (!user) return null;

  if (!canModerate) {
    return (
      <div className="rounded-2xl border border-primary/25 bg-surface-light dark:bg-surface-dark p-8 text-center shadow-xs max-w-xl mx-auto mt-6">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
          <ShieldAlert className="size-6" />
        </div>
        <h1 className="text-xl font-bold text-ink-light dark:text-ink-dark">
          {t.dashboard.reports.accessDeniedTitle}
        </h1>
        <p className="mt-2 text-sm text-ink-light/70 dark:text-ink-dark/70">
          {t.dashboard.reports.accessDeniedDesc}
        </p>
        <Link
          href="/dashboard/manage-dictionary"
          className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm transition-colors"
        >
          {t.dashboard.reports.backToDashboard}
        </Link>
      </div>
    );
  }

  const handleApplyDecision = (
    flag: ForumPostFlag,
    decision: ForumPostFlagStatus,
    deletePost: boolean,
    noteText = ""
  ) => {
    setError(null);
    setModalError(null);

    if (detectInjectionAttempt(noteText)) {
      if (reviewingFlag) {
        setModalError(t.dashboard.reports.errUnsafeInput);
      } else {
        setError(t.dashboard.reports.errUnsafeInput);
      }
      return;
    }

    if (noteText.trim().length > 300) {
      if (reviewingFlag) {
        setModalError(t.dashboard.reports.errTooLong);
      } else {
        setError(t.dashboard.reports.errTooLong);
      }
      return;
    }

    const res = resolvePostFlagInState(forumState, {
      flagId: flag.id,
      moderator: user,
      decision,
      deletePost,
      resolutionNote: noteText,
    });

    if (res.error) {
      setError(t.dashboard.reports.accessDeniedDesc);
      return;
    }

    saveForumState(res.state);
    void syncReportDecisionToServer({
      flagId: flag.id,
      postId: flag.postId,
      reportedById: flag.reportedById,
      decision,
      deletePost,
      resolutionNote: noteText.trim() || undefined,
    });

    setReviewingFlag(null);
    setDecisionNote("");
    setModalError(null);

    if (decision === "open") {
      setNotice(t.dashboard.reports.noticeReopened);
    } else if (decision === "dismissed") {
      setNotice(t.dashboard.reports.noticeDismissed);
    } else if (deletePost) {
      setNotice(t.dashboard.reports.noticeResolvedDeleted);
    } else {
      setNotice(t.dashboard.reports.noticeResolvedKept);
    }
  };

  const openReviewModal = (flag: ForumPostFlag) => {
    setReviewingFlag(flag);
    setDecisionNote(flag.resolutionNote ?? "");
    setModalError(null);
  };

  const hasActiveFilter =
    statusFilter !== "open" ||
    reasonFilter !== "all" ||
    searchQuery.trim().length > 0;

  const resetFilters = () => {
    setStatusFilter("open");
    setReasonFilter("all");
    setSearchQuery("");
    setPage(1);
  };

  const reviewingLivePost = reviewingFlag
    ? postsById.get(reviewingFlag.postId)
    : undefined;
  const reviewingTopic = reviewingFlag
    ? topicsById.get(reviewingFlag.topicId)
    : undefined;
  const reviewingPostAlreadyRemoved = Boolean(
    reviewingLivePost?.deletedAt ||
      reviewingTopic?.deletedAt ||
      reviewingFlag?.postDeletedByReport
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {t.dashboard.reports.title}
          </h1>
          <p className="mt-1 text-sm text-ink-light/70 dark:text-ink-dark/70">
            {t.dashboard.reports.subtitle}
          </p>
        </div>

        <Link
          href="/forum"
          className="inline-flex h-11 sm:h-10 items-center justify-center gap-2 rounded-xl border border-primary/25 bg-surface-light dark:bg-surface-dark px-4 text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary transition-colors whitespace-nowrap"
        >
          <MessageSquare className="size-4 text-amber-700 dark:text-primary" />
          <span>{t.dashboard.reports.openInForum}</span>
        </Link>
      </div>

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {(
          [
            {
              key: "open",
              label: t.dashboard.reports.summaryOpen,
              value: counts.open,
              accent:
                "text-red-700 dark:text-red-400 border-red-500/25 bg-red-500/6",
            },
            {
              key: "resolved",
              label: t.dashboard.reports.summaryResolved,
              value: counts.resolved,
              accent:
                "text-emerald-700 dark:text-emerald-400 border-emerald-500/25 bg-emerald-500/6",
            },
            {
              key: "dismissed",
              label: t.dashboard.reports.summaryDismissed,
              value: counts.dismissed,
              accent:
                "text-ink-light/80 dark:text-ink-dark/80 border-primary/20 bg-surface-light dark:bg-surface-dark",
            },
            {
              key: "all",
              label: t.dashboard.reports.summaryTotal,
              value: counts.all,
              accent:
                "text-amber-800 dark:text-primary border-primary/25 bg-primary/8",
            },
          ] as const
        ).map((card) => {
          const isSelected = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setStatusFilter(card.key);
                setPage(1);
              }}
              className={`rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                card.accent
              } ${
                isSelected
                  ? "ring-2 ring-primary/60 shadow-xs"
                  : "hover:border-primary/50"
              }`}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider opacity-75">
                {card.label}
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {card.value}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter & Search Toolbar */}
      <div className="rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-4 space-y-3 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Status Tabs */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark p-1">
            {(
              [
                { key: "open", label: t.dashboard.reports.filterOpen, count: counts.open },
                { key: "resolved", label: t.dashboard.reports.filterResolved, count: counts.resolved },
                { key: "dismissed", label: t.dashboard.reports.filterDismissed, count: counts.dismissed },
                { key: "all", label: t.dashboard.reports.filterAll, count: counts.all },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.key);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg min-h-11 sm:min-h-0 px-3 py-2 sm:py-1.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    active
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-ink-light/70 dark:text-ink-dark/70 hover:text-ink-light dark:hover:text-ink-dark"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="opacity-75">({tab.count})</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 lg:max-w-xl">
            <select
              value={reasonFilter}
              aria-label={t.dashboard.reports.reasonFilterLabel}
              onChange={(e) => {
                setReasonFilter(e.target.value as ReportReasonFilter);
                setPage(1);
              }}
              className="h-11 sm:h-10 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 text-xs font-bold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
            >
              <option value="all">{t.dashboard.reports.reasonFilterAll}</option>
              <option value="spam">{t.forum.flagReasons.spam}</option>
              <option value="harassment">{t.forum.flagReasons.harassment}</option>
              <option value="off_topic">{t.forum.flagReasons.off_topic}</option>
              <option value="inappropriate">{t.forum.flagReasons.inappropriate}</option>
            </select>

            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/45 dark:text-ink-dark/45" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={t.dashboard.reports.searchPlaceholder}
                className="w-full h-11 sm:h-10 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-4 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex h-11 sm:h-10 items-center justify-center rounded-xl border border-primary/25 px-3 text-xs font-bold text-amber-800 dark:text-primary hover:bg-primary/10 cursor-pointer whitespace-nowrap"
              >
                {t.dashboard.reports.resetFilters}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Feedback Banners */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label={t.dashboard.reports.cancel}
            className="inline-flex size-8 items-center justify-center opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-300"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label={t.dashboard.reports.cancel}
            className="inline-flex size-8 items-center justify-center opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Reports List */}
      <div className="rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark overflow-hidden shadow-xs">
        {paginatedFlags.length === 0 ? (
          <div className="p-10 text-center">
            <Flag className="mx-auto size-8 text-primary/65 mb-3" />
            <p className="text-sm font-medium text-ink-light/70 dark:text-ink-dark/70">
              {forumState.postFlags.length === 0
                ? t.dashboard.reports.emptyAll
                : t.dashboard.reports.emptyFiltered}
            </p>
            {hasActiveFilter && forumState.postFlags.length > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 inline-flex h-10 items-center justify-center rounded-xl border border-primary/25 px-4 text-xs font-bold text-amber-800 dark:text-primary hover:bg-primary/10 cursor-pointer"
              >
                {t.dashboard.reports.resetFilters}
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-primary/15">
            {paginatedFlags.map((flag) => {
              const livePost = postsById.get(flag.postId);
              const liveTopic = topicsById.get(flag.topicId);
              const postRemoved = Boolean(
                livePost?.deletedAt || flag.postDeletedByReport
              );
              const topicRemoved = Boolean(liveTopic?.deletedAt);
              const displayContent =
                !livePost?.deletedAt && livePost?.content
                  ? livePost.content
                  : flag.postExcerpt;
              const relCreated = formatRelativeTimePair(flag.createdAt, nowMs);
              const relResolved = flag.resolvedAt
                ? formatRelativeTimePair(flag.resolvedAt, nowMs)
                : null;
              const authorDeleted = isAuthorDeleted(
                deletedUsersLookup,
                undefined,
                flag.postAuthorName
              );
              const reporterDeleted = isAuthorDeleted(
                deletedUsersLookup,
                flag.reportedById,
                flag.reportedByName
              );

              return (
                <article
                  key={flag.id}
                  className={`p-5 space-y-3 transition-colors ${
                    flag.status === "open"
                      ? "bg-red-500/[0.02] dark:bg-red-500/[0.03]"
                      : ""
                  }`}
                >
                  {/* Top Row: Status + Reason + Topic + Timestamp */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 font-bold ${
                          flag.status === "open"
                            ? "bg-red-500/15 text-red-700 dark:text-red-300"
                            : flag.status === "resolved"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-ink-light/10 dark:bg-ink-dark/15 text-ink-light/70 dark:text-ink-dark/70"
                        }`}
                      >
                        {flag.status === "open"
                          ? t.forum.modStatusOpen
                          : flag.status === "resolved"
                          ? t.forum.modStatusResolved
                          : t.forum.modStatusDismissed}
                      </span>

                      <span className="inline-flex items-center rounded-md bg-primary/14 px-2 py-0.5 font-bold text-amber-800 dark:text-primary">
                        {t.forum.flagReasons[flag.reason]}
                      </span>

                      {postRemoved && (
                        <span className="inline-flex items-center rounded-md bg-red-500/12 px-2 py-0.5 font-semibold text-red-700 dark:text-red-300">
                          {t.dashboard.reports.postRemovedBadge}
                        </span>
                      )}

                      {topicRemoved && (
                        <span className="inline-flex items-center rounded-md bg-ink-light/10 dark:bg-ink-dark/15 px-2 py-0.5 font-semibold text-ink-light/65 dark:text-ink-dark/65">
                          {t.dashboard.reports.topicDeletedBadge}
                        </span>
                      )}

                      <span className="font-mono text-[11px] text-ink-light/50 dark:text-ink-dark/50">
                        #{flag.id}
                      </span>
                    </div>

                    <span
                      title={formatSubmissionDateTooltip(flag.createdAt, locale)}
                      className="text-xs text-ink-light/60 dark:text-ink-dark/60"
                    >
                      {locale === "sl" ? relCreated.sl : relCreated.en}
                    </span>
                  </div>

                  {/* Topic Title & Link */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      {!topicRemoved ? (
                        <Link
                          href={`/forum/${flag.topicId}#post-${flag.postId}`}
                          className="inline-flex items-center gap-1.5 text-sm sm:text-base font-bold text-amber-800 dark:text-primary hover:underline"
                        >
                          <span className="truncate">{flag.topicTitle}</span>
                          <ExternalLink className="size-3.5 shrink-0 opacity-75" />
                        </Link>
                      ) : (
                        <span className="text-sm sm:text-base font-bold text-ink-light/70 dark:text-ink-dark/70">
                          {flag.topicTitle}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Reporter Callout: Who reported & what they said */}
                  <div className="rounded-xl border border-amber-500/35 dark:border-primary/35 bg-primary/[0.08] dark:bg-primary/[0.09] px-4 py-3 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                      <Flag className="size-3.5 shrink-0 text-amber-800 dark:text-primary" />
                      <span className="font-semibold text-amber-900 dark:text-primary">
                        {t.dashboard.reports.reportedByLabel}:
                      </span>
                      <span className="font-bold text-ink-light dark:text-ink-dark">
                        {flag.reportedByName}
                      </span>
                      {reporterDeleted && (
                        <DeletedUserBadge
                          label={t.dashboard.users.deletedBadge}
                        />
                      )}
                    </div>
                    {flag.details && (
                      <p className="text-xs sm:text-sm text-ink-light dark:text-ink-dark leading-relaxed break-words">
                        <span className="font-semibold text-ink-light/80 dark:text-ink-dark/80">
                          {t.dashboard.reports.reportDetailsLabel}:
                        </span>{" "}
                        {flag.details}
                      </p>
                    )}
                  </div>

                  {/* Reported Post Content */}
                  <div className="rounded-xl border border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-light/70 dark:text-ink-dark/70">
                      <span className="font-semibold">
                        {t.dashboard.reports.postAuthorLabel}:
                      </span>
                      <span className="font-bold text-ink-light dark:text-ink-dark">
                        {flag.postAuthorName}
                      </span>
                      {authorDeleted && (
                        <DeletedUserBadge
                          label={t.dashboard.users.deletedBadge}
                        />
                      )}
                    </div>
                    <SafeFormattedText
                      content={displayContent}
                      className="text-xs sm:text-sm text-ink-light/90 dark:text-ink-dark/90 leading-relaxed"
                    />
                  </div>

                  {/* Resolution Metadata & Action Buttons */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
                    {flag.status !== "open" && flag.resolvedByName && (
                      <p className="min-w-0 text-xs text-ink-light/70 dark:text-ink-dark/70">
                        <span>
                          {t.dashboard.reports.resolvedByMeta.replace(
                            "{user}",
                            flag.resolvedByName
                          )}
                        </span>
                        {relResolved && (
                          <span
                            title={
                              flag.resolvedAt
                                ? formatSubmissionDateTooltip(
                                    flag.resolvedAt,
                                    locale
                                  )
                                : undefined
                            }
                          >
                            {" "}
                            · {locale === "sl" ? relResolved.sl : relResolved.en}
                          </span>
                        )}
                        {flag.resolutionNote && (
                          <span>
                            {" "}
                            ·{" "}
                            <span className="font-semibold">
                              {t.dashboard.reports.resolutionNoteLabel}:
                            </span>{" "}
                            {flag.resolutionNote}
                          </span>
                        )}
                      </p>
                    )}

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0 lg:ml-auto">
                      {!topicRemoved && (
                        <Link
                          href={`/forum/${flag.topicId}#post-${flag.postId}`}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl min-h-11 sm:min-h-9 px-3 border border-primary/25 text-xs font-bold text-ink-light/85 dark:text-ink-dark/85 hover:border-primary transition-colors whitespace-nowrap"
                        >
                          <ExternalLink className="size-3.5" />
                          <span>{t.dashboard.reports.viewInTopic}</span>
                        </Link>
                      )}

                      {flag.status === "open" ? (
                        <button
                          type="button"
                          onClick={() => openReviewModal(flag)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl min-h-11 sm:min-h-9 px-3.5 bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-bold shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <span>{t.dashboard.reports.reviewButton}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            handleApplyDecision(flag, "open", false)
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl min-h-11 sm:min-h-9 px-3 border border-primary/25 text-xs font-bold text-ink-light/80 dark:text-ink-dark/80 hover:border-primary transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="size-3.5" />
                          <span>{t.dashboard.reports.reopenButton}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {totalResults > 0 && (
          <PaginationFooter
            currentPage={safePage}
            totalPages={totalPages}
            pageSize={pageSize}
            totalResults={totalResults}
            fromIdx={fromIdx}
            toIdx={toIdx}
            showingLabel={t.searchPage.showingResults}
            perPageLabel={t.searchPage.perPage}
            previousLabel={t.searchPage.previous}
            nextLabel={t.searchPage.next}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
            pageSizeOptions={[...REPORTS_PAGE_SIZE_OPTIONS]}
          />
        )}
      </div>

      {/* Review & Decide Modal */}
      {reviewingFlag && (
        <ResponsiveDialog
          open
          onClose={() => {
            setReviewingFlag(null);
            setModalError(null);
          }}
          ariaLabelledBy="review-report-dialog-title"
          maxWidthClassName="sm:max-w-lg"
          surfaceClassName="border-primary/25"
        >
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
                <Flag className="size-5" />
              </span>
              <div>
                <h2
                  id="review-report-dialog-title"
                  className="text-base font-bold text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.reports.decisionModalTitle} #{reviewingFlag.id}
                </h2>
                <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                  {t.dashboard.reports.decisionModalSubtitle}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setReviewingFlag(null);
                setModalError(null);
              }}
              aria-label={t.dashboard.reports.cancel}
              className="inline-flex size-10 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="space-y-3 mb-4">
            <div className="rounded-xl border border-amber-500/35 dark:border-primary/35 bg-primary/[0.08] dark:bg-primary/[0.09] px-3.5 py-2.5 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm">
                <Flag className="size-3.5 shrink-0 text-amber-800 dark:text-primary" />
                <span className="font-semibold text-amber-900 dark:text-primary">
                  {t.dashboard.reports.reportedByLabel}:
                </span>
                <strong className="text-ink-light dark:text-ink-dark">
                  {reviewingFlag.reportedByName}
                </strong>
              </div>
              {reviewingFlag.details && (
                <p className="text-xs sm:text-sm text-ink-light dark:text-ink-dark leading-relaxed break-words">
                  <span className="font-semibold text-ink-light/80 dark:text-ink-dark/80">
                    {t.dashboard.reports.reportDetailsLabel}:
                  </span>{" "}
                  {reviewingFlag.details}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md bg-primary/15 px-2 py-0.5 font-bold text-amber-800 dark:text-primary">
                  {t.forum.flagReasons[reviewingFlag.reason]}
                </span>
                <span className="font-bold text-ink-light dark:text-ink-dark">
                  {reviewingFlag.topicTitle}
                </span>
                {reviewingPostAlreadyRemoved && (
                  <span className="rounded-md bg-red-500/12 px-2 py-0.5 font-semibold text-red-700 dark:text-red-300">
                    {t.dashboard.reports.postRemovedBadge}
                  </span>
                )}
              </div>
              <p className="text-xs text-ink-light/70 dark:text-ink-dark/70">
                {t.dashboard.reports.postAuthorLabel}:{" "}
                <strong className="text-ink-light dark:text-ink-dark">
                  {reviewingFlag.postAuthorName}
                </strong>
              </p>
              <SafeFormattedText
                content={
                  !reviewingLivePost?.deletedAt && reviewingLivePost?.content
                    ? reviewingLivePost.content
                    : reviewingFlag.postExcerpt
                }
                className="text-xs sm:text-sm text-ink-light/90 dark:text-ink-dark/90"
              />
            </div>
          </div>

          {modalError && (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {modalError}
            </div>
          )}

          <div className="mb-4">
            <label className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
              {t.dashboard.reports.decisionNoteLabel}
            </label>
            <textarea
              value={decisionNote}
              onChange={(e) => setDecisionNote(e.target.value)}
              maxLength={300}
              rows={2}
              placeholder={t.dashboard.reports.decisionNotePlaceholder}
              className="w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 py-2.5 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
          </div>

          <div className="space-y-2">
            {!reviewingPostAlreadyRemoved && (
              <button
                type="button"
                onClick={() =>
                  handleApplyDecision(
                    reviewingFlag,
                    "resolved",
                    true,
                    decisionNote
                  )
                }
                className="w-full rounded-xl border border-red-500/35 bg-red-600 hover:bg-red-700 text-white p-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Trash2 className="size-4 shrink-0" />
                  <span>{t.dashboard.reports.decisionResolveDelete}</span>
                </div>
                <p className="mt-0.5 text-[11px] opacity-90">
                  {t.dashboard.reports.decisionResolveDeleteDesc}
                </p>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                handleApplyDecision(
                  reviewingFlag,
                  "resolved",
                  false,
                  decisionNote
                )
              }
              className="w-full rounded-xl border border-emerald-500/35 bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-900 dark:text-emerald-200 p-3 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <CheckCircle2 className="size-4 shrink-0" />
                <span>{t.dashboard.reports.decisionResolveKeep}</span>
              </div>
              <p className="mt-0.5 text-[11px] opacity-80">
                {t.dashboard.reports.decisionResolveKeepDesc}
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                handleApplyDecision(
                  reviewingFlag,
                  "dismissed",
                  false,
                  decisionNote
                )
              }
              className="w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark hover:border-primary p-3 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-ink-light dark:text-ink-dark">
                <XCircle className="size-4 shrink-0" />
                <span>{t.dashboard.reports.decisionDismiss}</span>
              </div>
              <p className="mt-0.5 text-[11px] text-ink-light/70 dark:text-ink-dark/70">
                {t.dashboard.reports.decisionDismissDesc}
              </p>
            </button>
          </div>
        </ResponsiveDialog>
      )}
    </div>
  );
}

export default function ForumReportsDashboardPage() {
  return (
    <DashboardShell>
      <ForumReportsContent />
    </DashboardShell>
  );
}
