"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  CornerUpLeft,
  Flag,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Pin,
  PinOff,
  Shield,
  Star,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { Header } from "@/app/components/layout/Header";
import { Footer } from "@/app/components/layout/Footer";
import { RecentForumSidebar } from "@/app/components/layout/RecentForumSidebar";
import { ForumFavoritesSidebar } from "@/app/components/forum/ForumFavoritesSidebar";
import { ForumMobilePanels } from "@/app/components/forum/ForumMobilePanels";
import {
  ForumActionToolbar,
  type ForumActionToolbarItem,
} from "@/app/components/forum/ForumActionToolbar";
import {
  DeleteTopicConfirmModal,
  EditTopicModal,
} from "@/app/components/forum/ForumTopicDialogs";
import { BadgePill } from "@/app/components/forum/BadgePill";
import { FlagPostDialog } from "@/app/components/forum/FlagPostDialog";
import { PostReactionsBar } from "@/app/components/forum/PostReactionsBar";
import { DeletedUserBadge } from "@/app/components/common/DeletedUserBadge";
import { SectionErrorBoundary } from "@/app/components/common/LoadingIndicators";
import { PullToRefresh } from "@/app/components/common/PullToRefresh";
import { ForumDetailSkeleton } from "@/app/components/common/Skeletons";
import { UserAvatar } from "@/app/components/common/UserAvatar";
import {
  RichCommentEditor,
  type RichCommentEditorHandle,
} from "@/app/components/forum/RichCommentEditor";
import { SafeFormattedText } from "@/app/components/forum/SafeFormattedText";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useGlobalLoading } from "@/lib/loading/LoadingContext";
import { getGroupsForUser } from "@/lib/dashboard/groups";
import {
  buildDeletedUserLookup,
  buildUserAvatarLookup,
  isAuthorDeleted,
  resolveUserAvatar,
} from "@/lib/dashboard/store";
import { useManagedUsersStore } from "@/lib/dashboard/useManagedUsersStore";
import { getCategoryAccent } from "@/lib/forum/categoryAccents";
import { isRichCommentEmpty } from "@/lib/forum/rich-text";
import {
  canUserAccessTopic,
  canUserManagePost,
  canUserManageTopic,
  createForumPostInState,
  DEFAULT_FORUM_NOW_MS,
  deleteForumPostInState,
  deleteTopicWithPostsInState,
  editForumPostInState,
  flagPostInState,
  FORUM_POST_EDIT_WINDOW_MS,
  formatRelativeTimePair,
  getBadgesForUser,
  getSelectableForumMembers,
  getUserBookmarkedPostIds,
  getUserFavoriteTopicIds,
  isForumModerator,
  loadForumState,
  mergeServerPostFlagsInState,
  revokePrivateTopicInviteInState,
  saveForumState,
  sortTopicPosts,
  togglePostBookmarkInState,
  togglePostReactionInState,
  toggleTopicFavoriteInState,
  toggleTopicLockInState,
  toggleTopicPinInState,
  updateTopicMetadataInState,
  type ForumMemberOption,
} from "@/lib/forum/store";
import {
  refreshForumCategoriesFromServer,
  useForumCategoriesSync,
  useForumStore,
  useLiveNowMs,
} from "@/lib/forum/useForumStore";
import { useUserGroupsStore } from "@/lib/dashboard/useUserGroupsStore";
import type {
  ForumPost,
  ForumPostFlagReason,
  ForumPostSort,
  ForumReactionType,
  ForumTopicVisibility,
} from "@/lib/types/domain";

const COMMENTS_PER_PAGE = 5;

function ForumTopicDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const topicId = Number(params?.id);
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const { startTask, finishTask } = useGlobalLoading();
  useForumCategoriesSync();
  const forumState = useForumStore();
  const allUserGroups = useUserGroupsStore();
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
  const categories = forumState.categories;

  const editorRef = useRef<RichCommentEditorHandle | null>(null);
  const pendingScrollPostIdRef = useRef<number | null>(null);

  const [commentSort, setCommentSort] = useState<ForumPostSort>("newest");
  const [currentPage, setCurrentPage] = useState(1);
  const [commentBody, setCommentBody] = useState("");
  const [composerError, setComposerError] = useState("");
  const [isComposerUploading, setIsComposerUploading] = useState(false);
  const [replyToPostId, setReplyToPostId] = useState<number | undefined>(
    undefined
  );

  // Inline editing, flagging, feedback, hash highlight & guest prompt state
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");
  const [editError, setEditError] = useState("");
  const [isEditUploading, setIsEditUploading] = useState(false);
  const [guestPromptOpen, setGuestPromptOpen] = useState(false);
  const [isRefreshingDetail, setIsRefreshingDetail] = useState(false);
  const [flaggingPost, setFlaggingPost] = useState<ForumPost | null>(null);
  const [flagError, setFlagError] = useState("");
  const [actionFeedback, setActionFeedback] = useState<{
    tone: "error" | "success";
    message: string;
  } | null>(null);
  const [highlightedPostId, setHighlightedPostId] = useState<number | null>(
    null
  );
  const [postWindowNowMs, setPostWindowNowMs] = useState<number>(
    DEFAULT_FORUM_NOW_MS
  );
  const [editingTopicOpen, setEditingTopicOpen] = useState(false);
  const [deletingTopicOpen, setDeletingTopicOpen] = useState(false);
  const [editTopicMembers, setEditTopicMembers] = useState<ForumMemberOption[]>([]);

  const topic = forumState.topics.find(
    (item) => item.id === topicId && !item.deletedAt
  );
  const hasAccess = topic
    ? canUserAccessTopic(topic, user, allUserGroups)
    : false;

  const sortedPosts = useMemo(() => {
    if (!topic || !hasAccess) return [];
    return sortTopicPosts(forumState.posts, topic.id, commentSort);
  }, [forumState.posts, topic, hasAccess, commentSort]);

  const totalPages = Math.max(
    1,
    Math.ceil(sortedPosts.length / COMMENTS_PER_PAGE)
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedPosts = sortedPosts.slice(
    (safePage - 1) * COMMENTS_PER_PAGE,
    safePage * COMMENTS_PER_PAGE
  );

  const fromIndex =
    sortedPosts.length === 0 ? 0 : (safePage - 1) * COMMENTS_PER_PAGE + 1;
  const toIndex = Math.min(safePage * COMMENTS_PER_PAGE, sortedPosts.length);

  const postById = useMemo(() => {
    const map = new Map<number, ForumPost>();
    for (const p of forumState.posts) {
      map.set(p.id, p);
    }
    return map;
  }, [forumState.posts]);

  const selectableMembers = useMemo(
    () => getSelectableForumMembers(forumState, managedUsers, null),
    [forumState, managedUsers]
  );

  const mentionCandidates = useMemo(() => {
    const members = selectableMembers.map((m) => m.nickname);
    if (
      user?.nickname &&
      !isAuthorDeleted(deletedLookup, user.id, user.nickname) &&
      !members.some((n) => n.toLowerCase() === user.nickname.toLowerCase())
    ) {
      members.push(user.nickname);
    }
    return members;
  }, [selectableMembers, deletedLookup, user]);

  const replyTarget = replyToPostId ? postById.get(replyToPostId) : undefined;
  const canModerate = isForumModerator(user);
  const canManageTopic = topic ? canUserManageTopic(topic, user) : false;
  const favoriteIds = getUserFavoriteTopicIds(forumState, user?.id);
  const isFavorited = topic ? favoriteIds.includes(topic.id) : false;
  const bookmarkedPostIds = getUserBookmarkedPostIds(forumState, user?.id);
  const userGroups = useMemo(
    () => getGroupsForUser(allUserGroups, user),
    [allUserGroups, user]
  );

  const categoryObj = useMemo(() => {
    if (!topic) return undefined;
    return categories.find((c) => c.id === topic.categoryId);
  }, [categories, topic]);

  const categoryLabel = useMemo(() => {
    if (!categoryObj) return "";
    const langTag = (categoryObj.languageCode || "en").toUpperCase();
    const name = locale === "sl" ? categoryObj.nameSl : categoryObj.nameEn;
    return `[${langTag}] ${name}`;
  }, [categoryObj, locale]);

  const categoryAccent = useMemo(
    () => getCategoryAccent(categoryObj, topic?.categoryId ?? 0),
    [categoryObj, topic?.categoryId]
  );

  const topicCreatorBadges = useMemo(
    () => (topic ? getBadgesForUser(forumState, topic.createdById) : []),
    [forumState, topic]
  );

  // Clear unsaved comment drafts and transient editor state whenever leaving
  // the post page (Next.js <Activity> hide) or switching to another topic.
  useLayoutEffect(() => {
    return () => {
      setCommentBody("");
      setComposerError("");
      setReplyToPostId(undefined);
      setEditingPostId(null);
      setEditingText("");
      setEditError("");
      setFlaggingPost(null);
      setFlagError("");
      setActionFeedback(null);
      setHighlightedPostId(null);
      pendingScrollPostIdRef.current = null;
    };
  }, [topicId]);

  useEffect(() => {
    let expiryTimer: number | undefined;

    const scheduleNext = () => {
      const currentNow = Date.now();
      setPostWindowNowMs(currentNow);
      if (!user || canModerate) return;

      const userNickLower = user.nickname.trim().toLowerCase();
      let soonestRemaining = Number.POSITIVE_INFINITY;
      for (const p of sortedPosts) {
        if (p.deletedAt) continue;
        const isAuthor =
          p.createdById === user.id ||
          p.createdBy.trim().toLowerCase() === userNickLower;
        if (!isAuthor) continue;
        const createdMs = Date.parse(p.createdAt);
        if (!Number.isFinite(createdMs)) continue;
        const remaining = createdMs + FORUM_POST_EDIT_WINDOW_MS - currentNow;
        if (remaining > 0 && remaining < soonestRemaining) {
          soonestRemaining = remaining;
        }
      }

      if (Number.isFinite(soonestRemaining)) {
        expiryTimer = window.setTimeout(scheduleNext, soonestRemaining + 50);
      }
    };

    const initTimer = window.setTimeout(scheduleNext, 0);

    return () => {
      window.clearTimeout(initTimer);
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
    };
  }, [user, canModerate, sortedPosts]);

  const jumpToPost = useCallback(
    (targetId: number) => {
      const idx = sortedPosts.findIndex((p) => p.id === targetId);
      if (idx === -1) return;
      const targetPage = Math.floor(idx / COMMENTS_PER_PAGE) + 1;
      setHighlightedPostId(targetId);

      if (targetPage === safePage) {
        window.requestAnimationFrame(() => {
          const el = document.getElementById(`post-${targetId}`);
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
        });
        return;
      }

      pendingScrollPostIdRef.current = targetId;
      setCurrentPage(targetPage);
    },
    [sortedPosts, safePage]
  );

  useEffect(() => {
    const targetId = pendingScrollPostIdRef.current;
    if (targetId === null) return;
    const idx = sortedPosts.findIndex((p) => p.id === targetId);
    if (idx === -1) {
      pendingScrollPostIdRef.current = null;
      return;
    }
    const targetPage = Math.floor(idx / COMMENTS_PER_PAGE) + 1;
    if (targetPage !== safePage) return;

    pendingScrollPostIdRef.current = null;
    window.requestAnimationFrame(() => {
      const el = document.getElementById(`post-${targetId}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [safePage, sortedPosts]);

  useEffect(() => {
    const handleHashScroll = () => {
      if (typeof window === "undefined") return;
      const hash = window.location.hash;
      const match = /^#post-(\d+)$/.exec(hash);
      if (!match) return;
      const targetId = Number(match[1]);

      window.setTimeout(() => {
        jumpToPost(targetId);
      }, 0);
    };

    handleHashScroll();
    window.addEventListener("hashchange", handleHashScroll);
    return () => window.removeEventListener("hashchange", handleHashScroll);
  }, [jumpToPost]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable ||
        Boolean(target?.closest?.('[contenteditable="true"]'))
      ) {
        return;
      }

      if (
        e.key.toLowerCase() === "r" &&
        topic &&
        hasAccess &&
        !topic.isLocked
      ) {
        e.preventDefault();
        if (!user) {
          setGuestPromptOpen(true);
          return;
        }
        const el = document.getElementById("comment-composer");
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        requestAnimationFrame(() => editorRef.current?.focus());
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [topic, hasAccess, user]);

  const formatDate = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat(locale === "sl" ? "sl-SI" : "en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  };

  const handleToggleFavorite = () => {
    if (!topic) return;
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    saveForumState(toggleTopicFavoriteInState(forumState, user.id, topic.id));
  };

  const handleTogglePin = () => {
    if (!topic) return;
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    const res = toggleTopicPinInState(forumState, topic.id, user);
    if (!res.error) {
      saveForumState(res.state);
    }
  };

  const handleToggleLock = () => {
    if (!topic || !canModerate || !user) return;
    const res = toggleTopicLockInState(forumState, topic.id, user);
    if (!res.error) {
      saveForumState(res.state);
    }
  };

  const handleOpenEditTopic = () => {
    if (!topic || !user || !canManageTopic) return;
    setEditTopicMembers(
      getSelectableForumMembers(forumState, managedUsers, null)
    );
    setEditingTopicOpen(true);
  };

  const handleSaveTopicMetadata = (patch: {
    title: string;
    categoryId: number;
    description: string;
    visibility: ForumTopicVisibility;
    allowedNicknames: string[];
    allowedUserIds: string[];
    allowedGroupIds?: string[];
    allowedGroupNames?: string[];
    isPinned?: boolean;
    isLocked?: boolean;
  }) => {
    if (!topic || !user) return;
    const res = updateTopicMetadataInState(forumState, {
      topicId: topic.id,
      actor: user,
      availableMembers: editTopicMembers,
      userGroups: allUserGroups,
      ...patch,
    });
    if (!res.error) {
      saveForumState(res.state);
      setEditingTopicOpen(false);
    }
  };

  const handleConfirmDeleteTopic = () => {
    if (!topic || !user) return;
    const res = deleteTopicWithPostsInState(forumState, topic.id, user);
    if (!res.error) {
      saveForumState(res.state);
      setDeletingTopicOpen(false);
      router.push("/forum");
      return;
    }
    setDeletingTopicOpen(false);
  };

  const formatPolicyError = (
    errorCode: string | undefined,
    retryAfterSec?: number
  ) => {
    if (errorCode === "rate_limited") {
      return t.forum.rateLimitError.replace(
        "{seconds}",
        String(retryAfterSec ?? 5)
      );
    }
    if (errorCode === "duplicate_content") return t.forum.spamDuplicateError;
    if (errorCode === "too_many_links") return t.forum.spamTooManyLinks;
    if (errorCode === "too_many_mentions") return t.forum.spamTooManyMentions;
    if (errorCode === "repetitive_characters") {
      return t.forum.spamRepetitiveError;
    }
    if (errorCode === "unsafe_input") return t.forum.validationUnsafeInput;
    if (errorCode === "too_long") return t.forum.validationTooLong;
    if (errorCode === "edit_window_expired") {
      return t.forum.postEditWindowExpired;
    }
    return t.forum.commentRequired;
  };

  const handleSubmitComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic || !hasAccess || isComposerUploading) return;
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    if (topic.isLocked) return;

    if (isRichCommentEmpty(commentBody)) {
      setComposerError(t.forum.commentRequired);
      return;
    }

    const res = createForumPostInState(forumState, {
      topicId: topic.id,
      actor: user,
      content: commentBody,
      replyToPostId,
      availableMembers: selectableMembers,
      userGroups: allUserGroups,
      enforceRateLimit: true,
    });

    if (res.error) {
      setComposerError(formatPolicyError(res.error, res.retryAfterSec));
      return;
    }

    saveForumState(res.state);
    setCommentBody("");
    setComposerError("");
    setReplyToPostId(undefined);
    setCurrentPage(1);
  };

  const handleToggleReaction = (
    postId: number,
    reactionType: ForumReactionType
  ) => {
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    const res = togglePostReactionInState(
      forumState,
      user.id,
      postId,
      reactionType,
      { enforceRateLimit: true }
    );
    if (res.error) {
      setActionFeedback({
        tone: "error",
        message: formatPolicyError(res.error, res.retryAfterSec),
      });
      return;
    }
    setActionFeedback(null);
    saveForumState(res.state);
  };

  const handleToggleBookmark = (postId: number) => {
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    saveForumState(togglePostBookmarkInState(forumState, user.id, postId));
  };

  const handleOpenFlagModal = (post: ForumPost) => {
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    setFlagError("");
    setFlaggingPost(post);
  };

  const handleSubmitFlag = (reason: ForumPostFlagReason, details: string) => {
    if (!user || !flaggingPost) return;
    const res = flagPostInState(forumState, {
      postId: flaggingPost.id,
      reporter: user,
      reason,
      details,
      enforceRateLimit: true,
    });
    if (res.error) {
      if (res.error === "already_flagged") {
        setFlagError(t.forum.flagAlreadyReported);
      } else {
        setFlagError(formatPolicyError(res.error, res.retryAfterSec));
      }
      return;
    }
    saveForumState(res.state);
    if (typeof fetch === "function" && topic) {
      void fetch("/api/forum/reports", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: flaggingPost.id,
          topicId: topic.id,
          topicTitle: topic.title,
          postAuthorName: flaggingPost.createdBy,
          postExcerpt: flaggingPost.content.slice(0, 200),
          reason,
          details,
        }),
      })
        .then(async (r) => {
          if (!r.ok) return null;
          const ct = r.headers.get("content-type") ?? "";
          if (!ct.includes("application/json")) return null;
          return (await r.json()) as {
            ok?: boolean;
            report?: import("@/lib/types/domain").ForumPostFlag;
          };
        })
        .then((data) => {
          if (data?.ok && data.report) {
            const latest = loadForumState();
            const reconciled = mergeServerPostFlagsInState(latest, [data.report]);
            if (reconciled !== latest) {
              saveForumState(reconciled);
            }
          }
        })
        .catch(() => {
          // local state already saved; ignore transient sync error
        });
    }
    setFlaggingPost(null);
    setFlagError("");
    setActionFeedback({
      tone: "success",
      message: t.forum.flagSuccessNotice,
    });
  };

  const handleRevokeInvite = (options: {
    targetNickname?: string;
    targetGroupId?: string;
  }) => {
    if (!topic || !user || !canManageTopic) return;
    const res = revokePrivateTopicInviteInState(forumState, {
      topicId: topic.id,
      actor: user,
      ...options,
    });
    if (!res.error) {
      saveForumState(res.state);
    }
  };

  const focusComposer = () => {
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    if (topic?.isLocked) return;
    const el = document.getElementById("comment-composer");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    requestAnimationFrame(() => editorRef.current?.focus());
  };

  const handleReplyToPost = (postId: number) => {
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    if (topic?.isLocked) return;
    setReplyToPostId(postId);
    focusComposer();
  };

  const handleStartEdit = (post: ForumPost) => {
    setEditingPostId(post.id);
    setEditingText(post.content);
    setEditError("");
  };

  const handleSaveEdit = (postId: number) => {
    if (!topic || !user) return;
    if (isRichCommentEmpty(editingText)) {
      setEditError(t.forum.commentRequired);
      return;
    }
    const res = editForumPostInState(forumState, {
      postId,
      actor: user,
      content: editingText,
      availableMembers: selectableMembers,
      userGroups: allUserGroups,
    });
    if (res.error) {
      setEditError(formatPolicyError(res.error));
      return;
    }

    saveForumState(res.state);
    setEditingPostId(null);
    setEditingText("");
    setEditError("");
  };

  const handleDeletePost = (postId: number) => {
    if (!topic || !user) return;
    const res = deleteForumPostInState(forumState, {
      postId,
      actor: user,
    });
    if (res.error) {
      setActionFeedback({
        tone: "error",
        message: formatPolicyError(res.error),
      });
      return;
    }

    saveForumState(res.state);
    if (editingPostId === postId) {
      setEditingPostId(null);
      setEditingText("");
      setEditError("");
    }
  };

  const handlePullRefresh = async () => {
    if (typeof window !== "undefined" && !window.navigator.onLine) {
      throw new Error(t.loading.offlineRefreshError);
    }
    setIsRefreshingDetail(true);
    startTask("forum-detail-refresh", t.loading.loadingTopicDetail, 350);
    try {
      await Promise.all([
        refreshForumCategoriesFromServer(),
        new Promise((resolve) => window.setTimeout(resolve, 320)),
      ]);
    } finally {
      setIsRefreshingDetail(false);
      finishTask("forum-detail-refresh");
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Header />

      <main className="mx-auto flex w-full max-w-[1440px] flex-1">
        <RecentForumSidebar />

        <div className="min-w-0 flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-20 sm:pb-8">
          <PullToRefresh onRefresh={handlePullRefresh}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <Link
              href="/forum"
              className="inline-flex items-center gap-1.5 min-h-12 sm:min-h-0 text-sm font-medium text-ink-light/70 dark:text-ink-dark/70 hover:text-amber-700 dark:hover:text-primary transition-colors"
            >
              <ArrowLeft className="size-4" />
              <span>{t.forum.backToForum}</span>
            </Link>

            {topic && hasAccess && !topic.isLocked && (
              <span className="hidden sm:inline text-[11px] text-ink-light/50 dark:text-ink-dark/50">
                {t.forum.shortcutsDetailHint}
              </span>
            )}
          </div>

          <ForumMobilePanels />

          {isRefreshingDetail ? (
            <ForumDetailSkeleton statusText={t.loading.loadingTopicDetail} />
          ) : !topic ? (
            <div className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-10 text-center shadow-sm">
              <h1 className="text-xl font-bold text-ink-light dark:text-ink-dark">
                {t.forum.notFoundTitle}
              </h1>
              <p className="mt-2 text-sm text-ink-light/65 dark:text-ink-dark/65">
                {t.forum.notFoundDesc}
              </p>
              <Link
                href="/forum"
                className="mt-5 inline-flex items-center justify-center rounded-xl h-12 sm:h-10 px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-bold"
              >
                {t.forum.backToForum}
              </Link>
            </div>
          ) : !hasAccess ? (
            <div className="rounded-2xl border border-primary/25 bg-surface-light dark:bg-surface-dark p-10 text-center shadow-sm">
              <Shield className="mx-auto size-8 text-primary mb-3" />
              <h1 className="text-xl font-bold text-ink-light dark:text-ink-dark">
                {t.forum.privateRestrictedTitle}
              </h1>
              <p className="mt-2 text-sm text-ink-light/65 dark:text-ink-dark/65 max-w-md mx-auto">
                {t.forum.privateRestrictedDesc}
              </p>
              <div className="mt-5 flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3">
                {!user && (
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-bold"
                  >
                    {t.forum.goToLogin}
                  </Link>
                )}
                <Link
                  href="/forum"
                  className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-5 border border-primary/25 text-sm font-bold hover:bg-primary/10"
                >
                  {t.forum.backToForum}
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Guest Prompt */}
              {guestPromptOpen && !user && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3.5">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-ink-light dark:text-ink-dark">
                      {t.forum.guestActionTitle}
                    </p>
                    <p className="text-xs text-ink-light/75 dark:text-ink-dark/75 mt-0.5">
                      {t.forum.guestActionDesc}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href="/login"
                      className="inline-flex items-center justify-center rounded-xl h-12 sm:h-9 px-4 bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-bold whitespace-nowrap"
                    >
                      {t.forum.goToLogin}
                    </Link>
                    <button
                      type="button"
                      onClick={() => setGuestPromptOpen(false)}
                      aria-label={t.forum.cancel}
                      className="inline-flex items-center justify-center rounded-xl size-12 sm:size-9 border border-primary/25 hover:bg-primary/15 cursor-pointer"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Unified Topic Opening Card */}
              <section className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 sm:p-5 shadow-xs">
                {/* Top Header Row: Author & Topic Metadata Left <---> Unified Icon Actions Right */}
                <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2.5 sm:gap-3">
                  <div className="flex items-center gap-2.5 min-w-[180px] flex-1">
                    <UserAvatar
                      nickname={topic.createdBy}
                      avatarUrl={resolveUserAvatar(
                        avatarLookup,
                        topic.createdById,
                        topic.createdBy
                      )}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs sm:text-sm">
                        <span className="font-bold text-ink-light dark:text-ink-dark">
                          {topic.createdBy}
                        </span>
                        {isAuthorDeleted(
                          deletedLookup,
                          topic.createdById,
                          topic.createdBy
                        ) && (
                          <DeletedUserBadge
                            label={t.dashboard.users.deletedBadge}
                          />
                        )}
                        {topicCreatorBadges.slice(0, 2).map((badge) => (
                          <BadgePill
                            key={badge.id}
                            badgeId={badge.badgeId}
                            compact
                          />
                        ))}
                        <span
                          aria-hidden="true"
                          className="text-ink-light/35 dark:text-ink-dark/35"
                        >
                          ·
                        </span>
                        <span className="text-xs text-ink-light/55 dark:text-ink-dark/55 tabular-nums">
                          {formatDate(topic.createdAt)}
                        </span>
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        {categoryLabel && (
                          <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-amber-800 dark:text-primary">
                            <span
                              aria-hidden="true"
                              className={`size-1.5 rounded-xs shrink-0 ${categoryAccent.dotClass}`}
                            />
                            <span>{categoryLabel}</span>
                          </span>
                        )}
                        {topic.isPinned && (
                          <>
                            {categoryLabel && (
                              <span
                                aria-hidden="true"
                                className="text-ink-light/35 dark:text-ink-dark/35"
                              >
                                ·
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-primary">
                              <Pin className="size-3 shrink-0" />
                              <span>{t.forum.pinnedLabel}</span>
                            </span>
                          </>
                        )}
                        {topic.isLocked && (
                          <>
                            <span
                              aria-hidden="true"
                              className="text-ink-light/35 dark:text-ink-dark/35"
                            >
                              ·
                            </span>
                            <span className="inline-flex items-center gap-1 font-medium text-ink-light/65 dark:text-ink-dark/65">
                              <Lock className="size-3 shrink-0" />
                              <span>{t.forum.lockedLabel}</span>
                            </span>
                          </>
                        )}
                        {topic.visibility === "private" && (
                          <>
                            <span
                              aria-hidden="true"
                              className="text-ink-light/35 dark:text-ink-dark/35"
                            >
                              ·
                            </span>
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300">
                              <Shield className="size-3 shrink-0" />
                              <span>{t.forum.privateLabel}</span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <ForumActionToolbar
                    ariaLabel={t.forum.topicActionsLabel}
                    items={[
                      {
                        key: "favorite",
                        onClick: handleToggleFavorite,
                        ariaLabel: isFavorited
                          ? t.forum.favoriteRemove
                          : t.forum.favoriteAdd,
                        title: isFavorited
                          ? t.forum.favoriteRemove
                          : t.forum.favoriteAdd,
                        active: isFavorited,
                        pressed: isFavorited,
                        icon: (
                          <Star
                            className={`size-4 sm:size-3.5 ${
                              isFavorited ? "fill-primary text-primary" : ""
                            }`}
                          />
                        ),
                      },
                      {
                        key: "pin",
                        onClick: handleTogglePin,
                        ariaLabel: topic.isPinned
                          ? t.forum.unpinTopic
                          : t.forum.pinTopic,
                        title: topic.isPinned
                          ? t.forum.unpinTopic
                          : t.forum.pinTopic,
                        active: topic.isPinned,
                        pressed: topic.isPinned,
                        icon: topic.isPinned ? (
                          <PinOff className="size-4 sm:size-3.5" />
                        ) : (
                          <Pin className="size-4 sm:size-3.5" />
                        ),
                      },
                      ...(canModerate
                        ? [
                            {
                              key: "lock",
                              onClick: handleToggleLock,
                              ariaLabel: topic.isLocked
                                ? t.forum.unlockTopic
                                : t.forum.lockTopic,
                              title: topic.isLocked
                                ? t.forum.unlockTopic
                                : t.forum.lockTopic,
                              active: topic.isLocked,
                              pressed: topic.isLocked,
                              icon: topic.isLocked ? (
                                <Unlock className="size-4 sm:size-3.5" />
                              ) : (
                                <Lock className="size-4 sm:size-3.5" />
                              ),
                            },
                          ]
                        : []),
                      ...(canManageTopic
                        ? [
                            {
                              key: "edit-topic",
                              onClick: handleOpenEditTopic,
                              ariaLabel: t.forum.editTopicButton,
                              title: t.forum.editTopicButton,
                              icon: <Pencil className="size-4 sm:size-3.5" />,
                            },
                            {
                              key: "delete-topic",
                              onClick: () => setDeletingTopicOpen(true),
                              ariaLabel: t.forum.deleteTopic,
                              title: t.forum.deleteTopic,
                              tone: "danger" as const,
                              icon: <Trash2 className="size-4 sm:size-3.5" />,
                            },
                          ]
                        : []),
                    ]}
                  />
                </div>

                {/* Body: Topic Title, Description & Private Participants */}
                <div className="mt-3 min-w-0">
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-light dark:text-ink-dark leading-snug text-balance">
                    {topic.title}
                  </h1>

                  <SafeFormattedText
                    content={topic.description}
                    className="mt-2 text-sm sm:text-base leading-relaxed text-ink-light/90 dark:text-ink-dark/90"
                  />

                  {topic.visibility === "private" && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-ink-light/70 dark:text-ink-dark/70">
                      <span className="font-semibold">
                        {t.forum.privateMembersListLabel}:
                      </span>
                      <span className="inline-flex items-center rounded-md border border-primary/20 bg-bg-light dark:bg-bg-dark px-2 py-0.5 font-medium">
                        {topic.createdBy}
                      </span>
                      {(topic.allowedNicknames ?? []).map((nick) => (
                        <span
                          key={`member-${nick}`}
                          className="inline-flex items-center gap-1 rounded-md border border-primary/20 bg-bg-light dark:bg-bg-dark px-2 py-0.5"
                        >
                          <span>{nick}</span>
                          {canManageTopic && (
                            <button
                              type="button"
                              onClick={() =>
                                handleRevokeInvite({ targetNickname: nick })
                              }
                              aria-label={`${t.forum.modRevokeAccess}: ${nick}`}
                              title={t.forum.modRevokeAccess}
                              className="inline-flex size-4 items-center justify-center rounded hover:bg-red-500/15 text-ink-light/55 hover:text-red-600 cursor-pointer"
                            >
                              <X className="size-3" />
                            </button>
                          )}
                        </span>
                      ))}
                      {(topic.allowedGroupIds ?? []).map((gid, idx) => {
                        const gName =
                          topic.allowedGroupNames?.[idx] ??
                          allUserGroups.find((g) => g.id === gid)?.name ??
                          gid;
                        return (
                          <span
                            key={`group-${gid}`}
                            className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 font-semibold text-amber-800 dark:text-primary"
                          >
                            <span>{gName}</span>
                            {canManageTopic && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleRevokeInvite({ targetGroupId: gid })
                                }
                                aria-label={`${t.forum.modRevokeAccess}: ${gName}`}
                                title={t.forum.modRevokeAccess}
                                className="inline-flex size-4 items-center justify-center rounded hover:bg-red-500/15 text-amber-800/75 dark:text-primary/80 hover:text-red-600 cursor-pointer"
                              >
                                <X className="size-3" />
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Bottom Footer: Post Count */}
                <div className="mt-3.5 pt-3 border-t border-primary/12 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-3 text-ink-light/70 dark:text-ink-dark/70">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-ink-light/75 dark:text-ink-dark/75 tabular-nums whitespace-nowrap">
                      <MessageSquare className="size-3.5 opacity-75" />
                      <span>
                        {sortedPosts.length}{" "}
                        {sortedPosts.length === 1
                          ? t.forum.replySingular
                          : t.forum.replies}
                      </span>
                    </span>
                  </div>
                </div>
              </section>

              {/* Add a Comment Composer */}
              <section id="comment-composer" className="space-y-3">
                <h2 className="text-base font-bold text-ink-light dark:text-ink-dark">
                  {t.forum.addCommentTitle}
                </h2>

                {topic.isLocked ? (
                  <div className="flex items-start gap-3 rounded-2xl border border-primary/25 bg-surface-light dark:bg-surface-dark p-4">
                    <Lock className="size-5 text-amber-700 dark:text-primary shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-ink-light dark:text-ink-dark">
                        {t.forum.lockedBannerTitle}
                      </p>
                      <p className="text-xs text-ink-light/65 dark:text-ink-dark/65 mt-0.5">
                        {t.forum.lockedBannerDesc}
                      </p>
                    </div>
                  </div>
                ) : !user ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-surface-light dark:bg-surface-dark p-4">
                    <p className="text-sm text-ink-light/75 dark:text-ink-dark/75">
                      {t.forum.guestCommentPrompt}
                    </p>
                    <Link
                      href="/login"
                      className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-bold whitespace-nowrap shrink-0"
                    >
                      {t.forum.goToLogin}
                    </Link>
                  </div>
                ) : (
                  <form
                    onSubmit={handleSubmitComment}
                    className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 shadow-sm space-y-3"
                  >
                    {replyTarget && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/10 px-3 py-2 text-xs">
                        <button
                          type="button"
                          onClick={() => jumpToPost(replyTarget.id)}
                          title={t.forum.jumpToOriginalPost}
                          aria-label={`${t.forum.jumpToOriginalPost}: @${replyTarget.createdBy}`}
                          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md text-left text-ink-light dark:text-ink-dark hover:opacity-80 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                        >
                          <span className="shrink-0 font-bold text-amber-800 dark:text-primary hover:underline">
                            {t.forum.replyingTo} @{replyTarget.createdBy}:
                          </span>
                          <SafeFormattedText
                            content={replyTarget.content}
                            compact
                            disableLinks
                            className="min-w-0 line-clamp-1 opacity-85"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplyToPostId(undefined)}
                          aria-label={t.forum.cancelReply}
                          className="inline-flex items-center min-h-12 sm:min-h-0 px-2 sm:px-0 shrink-0 font-bold text-amber-700 dark:text-primary hover:underline cursor-pointer"
                        >
                          {t.forum.cancelReply}
                        </button>
                      </div>
                    )}

                    <RichCommentEditor
                      key={topic.id}
                      ref={editorRef}
                      value={commentBody}
                      onChange={(next) => {
                        setCommentBody(next);
                        if (composerError) setComposerError("");
                      }}
                      candidates={mentionCandidates}
                      mentionListLabel={t.forum.mentionListLabel}
                      placeholder={t.forum.commentPlaceholder}
                      errorMessage={composerError}
                      topicId={topic.id}
                      onUploadStateChange={setIsComposerUploading}
                      labels={{
                        formatBold: t.forum.formatBold,
                        formatItalic: t.forum.formatItalic,
                        formatLink: t.forum.formatLink,
                        formatImage: t.forum.formatImage,
                        linkUrlPromptLabel: t.forum.linkUrlPromptLabel,
                        linkTextPromptLabel: t.forum.linkTextPromptLabel,
                        imageUrlPromptLabel: t.forum.imageUrlPromptLabel,
                        insertSnippet: t.forum.insertSnippet,
                        cancel: t.forum.cancel,
                        invalidUrlHint: t.forum.invalidUrlHint,
                        mentionHint: t.forum.mentionHint,
                        uploadImageTab: t.forum.uploadImageTab,
                        imageUrlTab: t.forum.imageUrlTab,
                        chooseImageFile: t.forum.chooseImageFile,
                        uploadingImage: t.forum.uploadingImage,
                        dropImageHint: t.forum.dropImageHint,
                        imageTooManyError: t.forum.imageTooManyError,
                        imageInvalidTypeError: t.forum.imageInvalidTypeError,
                        imageTooLargeError: t.forum.imageTooLargeError,
                        imageUploadFailedError: t.forum.imageUploadFailedError,
                        imageAltPromptLabel: t.forum.imageAltPromptLabel,
                        removeImage: t.forum.removeImage,
                      }}
                      footerRightSlot={
                        <button
                          type="submit"
                          disabled={isComposerUploading}
                          className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-bold shadow-sm transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {t.forum.submitComment}
                        </button>
                      }
                    />
                  </form>
                )}
              </section>

              {/* Comments Feed */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-bold text-ink-light dark:text-ink-dark tabular-nums">
                    {t.forum.commentsHeading} ({sortedPosts.length})
                  </h2>

                  <div className="relative inline-flex items-center">
                    <ArrowUpDown className="pointer-events-none absolute left-3 size-3.5 text-ink-light/55 dark:text-ink-dark/55" />
                    <select
                      aria-label={t.forum.sortByLabel}
                      value={commentSort}
                      onChange={(e) => {
                        setCommentSort(e.target.value as ForumPostSort);
                        setCurrentPage(1);
                      }}
                      className="h-11 sm:h-9 rounded-xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark pl-8 pr-3.5 text-xs sm:text-sm font-medium text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                    >
                      <option value="newest">{t.forum.sortCommentsNewest}</option>
                      <option value="oldest">{t.forum.sortCommentsOldest}</option>
                      <option value="most_liked">
                        {t.forum.sortCommentsMostLiked}
                      </option>
                    </select>
                  </div>
                </div>

                {actionFeedback && (
                  <div
                    role={actionFeedback.tone === "error" ? "alert" : "status"}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                      actionFeedback.tone === "error"
                        ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                    }`}
                  >
                    <span>{actionFeedback.message}</span>
                    <button
                      type="button"
                      onClick={() => setActionFeedback(null)}
                      aria-label={t.forum.cancel}
                      className="inline-flex size-10 sm:size-7 shrink-0 items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                )}

                {paginatedPosts.length === 0 ? (
                  <div className="rounded-2xl border border-primary/15 bg-surface-light dark:bg-surface-dark p-8 text-center text-sm text-ink-light/65 dark:text-ink-dark/65">
                    {t.forum.noCommentsYet}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {paginatedPosts.map((post) => {
                      const rel = formatRelativeTimePair(post.createdAt, nowMs);
                      const isBookmarked = bookmarkedPostIds.includes(post.id);
                      const authorBadges = getBadgesForUser(
                        forumState,
                        post.createdById
                      );
                      const canManagePost = canUserManagePost(
                        post,
                        user,
                        postWindowNowMs
                      );
                      const parentPost = post.replyToPostId
                        ? postById.get(post.replyToPostId)
                        : undefined;
                      const canJumpToParent = Boolean(
                        parentPost &&
                          !parentPost.deletedAt &&
                          sortedPosts.some((item) => item.id === parentPost.id)
                      );
                      const isEditing = editingPostId === post.id;
                      const isHighlighted = highlightedPostId === post.id;

                      const postActionItems: ForumActionToolbarItem[] = [
                        {
                          key: "bookmark",
                          onClick: () => handleToggleBookmark(post.id),
                          ariaLabel: isBookmarked
                            ? t.forum.removeBookmark
                            : t.forum.bookmarkPost,
                          title: isBookmarked
                            ? t.forum.removeBookmark
                            : t.forum.bookmarkPost,
                          active: isBookmarked,
                          pressed: isBookmarked,
                          icon: (
                            <Bookmark
                              className={`size-4 sm:size-3.5 ${
                                isBookmarked ? "fill-current" : ""
                              }`}
                            />
                          ),
                        },
                        {
                          key: "flag",
                          onClick: () => handleOpenFlagModal(post),
                          ariaLabel: t.forum.flagPostButton,
                          title: t.forum.flagPostButton,
                          tone: "danger",
                          icon: <Flag className="size-4 sm:size-3.5" />,
                        },
                        ...(canManagePost && !isEditing
                          ? [
                              {
                                key: "edit",
                                onClick: () => handleStartEdit(post),
                                ariaLabel: t.forum.editButton,
                                title: t.forum.editButton,
                                icon: <Pencil className="size-4 sm:size-3.5" />,
                              },
                              {
                                key: "delete",
                                onClick: () => handleDeletePost(post.id),
                                ariaLabel: t.forum.deleteButton,
                                title: t.forum.deleteButton,
                                tone: "danger" as const,
                                icon: <Trash2 className="size-4 sm:size-3.5" />,
                              },
                            ]
                          : []),
                      ];

                      return (
                        <article
                          key={post.id}
                          id={`post-${post.id}`}
                          className={`rounded-2xl border bg-surface-light dark:bg-surface-dark p-4 sm:p-5 shadow-xs transition-colors ${
                            isHighlighted
                              ? "border-primary/60 ring-2 ring-primary/45"
                              : "border-primary/20 dark:border-primary/15"
                          }`}
                        >
                          {/* Top Header Row: Author & Timestamp Left <---> Unified Icon Actions Right */}
                          <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2.5 sm:gap-3">
                            <div className="flex items-center gap-2.5 min-w-[180px] flex-1">
                              <UserAvatar
                                nickname={post.createdBy}
                                avatarUrl={resolveUserAvatar(
                                  avatarLookup,
                                  post.createdById,
                                  post.createdBy
                                )}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs sm:text-sm">
                                  <span className="font-bold text-ink-light dark:text-ink-dark">
                                    {post.createdBy}
                                  </span>
                                  {isAuthorDeleted(
                                    deletedLookup,
                                    post.createdById,
                                    post.createdBy
                                  ) && (
                                    <DeletedUserBadge
                                      label={t.dashboard.users.deletedBadge}
                                    />
                                  )}
                                  {authorBadges.slice(0, 2).map((badge) => (
                                    <BadgePill
                                      key={badge.id}
                                      badgeId={badge.badgeId}
                                      compact
                                    />
                                  ))}
                                  <span
                                    aria-hidden="true"
                                    className="text-ink-light/35 dark:text-ink-dark/35"
                                  >
                                    ·
                                  </span>
                                  <span className="text-xs text-ink-light/55 dark:text-ink-dark/55 tabular-nums">
                                    {locale === "sl" ? rel.sl : rel.en}
                                  </span>
                                  {post.isEdited && (
                                    <span className="text-[11px] font-normal italic text-ink-light/50 dark:text-ink-dark/50">
                                      ({t.forum.editedLabel})
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <ForumActionToolbar items={postActionItems} />
                          </div>

                          {/* Threaded Reply Context */}
                          {parentPost &&
                            (canJumpToParent ? (
                              <button
                                type="button"
                                onClick={() => jumpToPost(parentPost.id)}
                                title={t.forum.jumpToOriginalPost}
                                aria-label={`${t.forum.jumpToOriginalPost}: @${parentPost.createdBy}`}
                                className="group/quote mt-3 flex w-full items-start justify-between gap-2 rounded-xl border border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 px-3 py-2 text-left text-xs text-ink-light/70 dark:text-ink-dark/70 hover:border-primary/40 hover:bg-primary/8 dark:hover:bg-primary/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                              >
                                <div className="min-w-0 flex-1">
                                  <span className="inline-flex flex-wrap items-center gap-1 font-bold text-amber-700 dark:text-primary group-hover/quote:underline">
                                    <span>
                                      {t.forum.replyingTo} @{parentPost.createdBy}
                                    </span>
                                    {isAuthorDeleted(
                                      deletedLookup,
                                      parentPost.createdById,
                                      parentPost.createdBy
                                    ) && (
                                      <DeletedUserBadge
                                        label={t.dashboard.users.deletedBadge}
                                      />
                                    )}
                                    <span>:</span>
                                  </span>{" "}
                                  <SafeFormattedText
                                    content={parentPost.content}
                                    compact
                                    disableLinks
                                    className="line-clamp-1 mt-0.5 block"
                                  />
                                </div>
                                <CornerUpLeft
                                  aria-hidden="true"
                                  className="mt-0.5 size-3.5 shrink-0 text-amber-700/70 dark:text-primary/70 opacity-75 group-hover/quote:opacity-100 transition-opacity"
                                />
                              </button>
                            ) : (
                              <div className="mt-3 rounded-xl border border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 px-3 py-2 text-xs text-ink-light/70 dark:text-ink-dark/70">
                                <span className="inline-flex flex-wrap items-center gap-1 font-bold text-amber-700 dark:text-primary">
                                  <span>
                                    {t.forum.replyingTo} @{parentPost.createdBy}
                                  </span>
                                  {isAuthorDeleted(
                                    deletedLookup,
                                    parentPost.createdById,
                                    parentPost.createdBy
                                  ) && (
                                    <DeletedUserBadge
                                      label={t.dashboard.users.deletedBadge}
                                    />
                                  )}
                                  <span>:</span>
                                </span>{" "}
                                <span className="line-clamp-1">—</span>
                              </div>
                            ))}

                          {/* Post Body or Inline Edit */}
                          <div className="mt-3 min-w-0">
                            {isEditing ? (
                              <RichCommentEditor
                                key={`edit-${post.id}`}
                                value={editingText}
                                onChange={(next) => {
                                  setEditingText(next);
                                  if (editError) setEditError("");
                                }}
                                candidates={mentionCandidates}
                                mentionListLabel={t.forum.mentionListLabel}
                                placeholder={t.forum.commentPlaceholder}
                                minHeightClassName="min-h-[84px]"
                                errorMessage={editError}
                                autoFocus
                                topicId={topic.id}
                                onUploadStateChange={setIsEditUploading}
                                labels={{
                                  formatBold: t.forum.formatBold,
                                  formatItalic: t.forum.formatItalic,
                                  formatLink: t.forum.formatLink,
                                  formatImage: t.forum.formatImage,
                                  linkUrlPromptLabel: t.forum.linkUrlPromptLabel,
                                  linkTextPromptLabel: t.forum.linkTextPromptLabel,
                                  imageUrlPromptLabel: t.forum.imageUrlPromptLabel,
                                  insertSnippet: t.forum.insertSnippet,
                                  cancel: t.forum.cancel,
                                  invalidUrlHint: t.forum.invalidUrlHint,
                                  mentionHint: t.forum.mentionHint,
                                  uploadImageTab: t.forum.uploadImageTab,
                                  imageUrlTab: t.forum.imageUrlTab,
                                  chooseImageFile: t.forum.chooseImageFile,
                                  uploadingImage: t.forum.uploadingImage,
                                  dropImageHint: t.forum.dropImageHint,
                                  imageTooManyError: t.forum.imageTooManyError,
                                  imageInvalidTypeError: t.forum.imageInvalidTypeError,
                                  imageTooLargeError: t.forum.imageTooLargeError,
                                  imageUploadFailedError: t.forum.imageUploadFailedError,
                                  imageAltPromptLabel: t.forum.imageAltPromptLabel,
                                  removeImage: t.forum.removeImage,
                                }}
                                footerRightSlot={
                                  <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 w-full sm:w-auto">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingPostId(null);
                                        setEditError("");
                                      }}
                                      className="rounded-xl sm:rounded-lg h-12 sm:h-8 w-full sm:w-auto px-4 sm:px-3 border border-primary/25 text-xs font-semibold cursor-pointer"
                                    >
                                      {t.forum.cancel}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isEditUploading}
                                      onClick={() => handleSaveEdit(post.id)}
                                      className="rounded-xl sm:rounded-lg h-12 sm:h-8 w-full sm:w-auto px-4 sm:px-3 bg-primary text-primary-foreground text-xs font-bold cursor-pointer disabled:opacity-50"
                                    >
                                      {t.forum.saveEdit}
                                    </button>
                                  </div>
                                }
                              />
                            ) : (
                              <SafeFormattedText
                                content={post.content}
                                className="text-sm text-ink-light/90 dark:text-ink-dark/90"
                              />
                            )}
                          </div>

                          {/* Footer Actions: Reactions & Reply */}
                          <PostReactionsBar
                            post={post}
                            currentUserId={user?.id}
                            isLocked={Boolean(topic.isLocked)}
                            onToggleReaction={handleToggleReaction}
                            onReply={handleReplyToPost}
                          />
                        </article>
                      );
                    })}
                  </div>
                )}

                {/* Comments Pagination */}
                {sortedPosts.length > 0 && (
                  <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-ink-light/70 dark:text-ink-dark/70">
                    <p className="tabular-nums">
                      {t.forum.showingComments
                        .replace("{from}", String(fromIndex))
                        .replace("{to}", String(toIndex))
                        .replace("{total}", String(sortedPosts.length))}
                    </p>

                    {totalPages > 1 && (
                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() =>
                            setCurrentPage((p) => Math.max(1, p - 1))
                          }
                          aria-label={t.forum.previous}
                          className="inline-flex items-center justify-center rounded-lg size-11 sm:size-9 border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 hover:border-primary cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ChevronLeft className="size-4" />
                        </button>
                        {Array.from(
                          { length: totalPages },
                          (_, idx) => idx + 1
                        ).map((pageNum) => (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setCurrentPage(pageNum)}
                            className={`inline-flex items-center justify-center rounded-lg size-11 sm:size-9 text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                              pageNum === safePage
                                ? "bg-primary text-primary-foreground shadow-sm"
                                : "border border-primary/20 bg-surface-light dark:bg-surface-dark hover:border-primary"
                            }`}
                          >
                            {pageNum}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() =>
                            setCurrentPage((p) => Math.min(totalPages, p + 1))
                          }
                          aria-label={t.forum.next}
                          className="inline-flex items-center justify-center rounded-lg size-11 sm:size-9 border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 hover:border-primary cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ChevronRight className="size-4" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}
          </PullToRefresh>
        </div>

        <ForumFavoritesSidebar />
      </main>

      {/* Mobile Floating Reply Button */}
      {topic && hasAccess && !topic.isLocked && (
        <button
          type="button"
          onClick={focusComposer}
          aria-label={t.forum.floatingReplyLabel}
          title={t.forum.floatingReplyLabel}
          className={`sm:hidden fixed right-4 z-40 flex size-14 items-center justify-center rounded-2xl bg-primary hover:bg-primary-hover text-primary-foreground shadow-lg transition-transform active:scale-95 cursor-pointer ${
            user
              ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]"
              : "bottom-[max(1.25rem,env(safe-area-inset-bottom))]"
          }`}
        >
          <MessageSquarePlus className="size-6" />
        </button>
      )}

      {flaggingPost && (
        <FlagPostDialog
          post={flaggingPost}
          errorMessage={flagError}
          onClose={() => {
            setFlaggingPost(null);
            setFlagError("");
          }}
          onSubmit={handleSubmitFlag}
        />
      )}

      {topic && editingTopicOpen && (
        <EditTopicModal
          topic={topic}
          categories={categories}
          availableMembers={editTopicMembers}
          availableGroups={userGroups}
          canModerate={canModerate}
          onClose={() => setEditingTopicOpen(false)}
          onSave={handleSaveTopicMetadata}
        />
      )}

      {topic && deletingTopicOpen && (
        <DeleteTopicConfirmModal
          topic={topic}
          activePostCount={sortedPosts.length}
          onClose={() => setDeletingTopicOpen(false)}
          onConfirm={handleConfirmDeleteTopic}
        />
      )}

      <Footer />
    </div>
  );
}

export default function ForumTopicDetailPage() {
  return (
    <SectionErrorBoundary>
      <Suspense fallback={<ForumDetailSkeleton />}>
        <ForumTopicDetailContent />
      </Suspense>
    </SectionErrorBoundary>
  );
}
