"use client";

import React, { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpDown,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flag,
  Globe,
  HeartHandshake,
  Lock,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Trash2,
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
import { DeletedUserBadge } from "@/app/components/common/DeletedUserBadge";
import { SectionErrorBoundary } from "@/app/components/common/LoadingIndicators";
import { PullToRefresh } from "@/app/components/common/PullToRefresh";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { ForumTopicsSkeleton } from "@/app/components/common/Skeletons";
import { UserAvatar } from "@/app/components/common/UserAvatar";
import { PrivateMembersPicker } from "@/app/components/forum/PrivateMembersPicker";
import { RichCommentEditor } from "@/app/components/forum/RichCommentEditor";
import { SafeFormattedText } from "@/app/components/forum/SafeFormattedText";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useGlobalLoading } from "@/lib/loading/LoadingContext";
import {
  getGroupsForUser,
  resolvePrivateTopicParticipants,
} from "@/lib/dashboard/groups";
import { useUserGroupsStore } from "@/lib/dashboard/useUserGroupsStore";
import {
  buildDeletedUserLookup,
  buildUserAvatarLookup,
  isAuthorDeleted,
  resolveUserAvatar,
} from "@/lib/dashboard/store";
import { isRichCommentEmpty } from "@/lib/forum/rich-text";
import {
  MAX_FORUM_TITLE_LENGTH,
  MAX_SEARCH_QUERY_LENGTH,
  sanitizeTextInput,
} from "@/lib/security/validation";
import { useManagedUsersStore } from "@/lib/dashboard/useManagedUsersStore";
import { BadgePill } from "@/app/components/forum/BadgePill";
import { getCategoryAccent } from "@/lib/forum/categoryAccents";
import {
  canUserManageTopic,
  createForumTopicInState,
  deleteTopicWithPostsInState,
  getBadgesForUser,
  getBookmarkedPostsForUser,
  getSelectableForumMembers,
  getTotalReactionsForPost,
  getUserFavoriteTopicIds,
  isForumModerator,
  resolvePostFlagInState,
  saveForumState,
  searchForumTopicsWithEngine,
  togglePostBookmarkInState,
  toggleTopicFavoriteInState,
  toggleTopicPinInState,
  updateTopicMetadataInState,
  type ForumMemberOption,
} from "@/lib/forum/store";
import {
  useDictionaryConfig,
} from "@/lib/config/useDictionaryConfig";
import {
  refreshForumCategoriesFromServer,
  refreshForumReportsFromServer,
  syncReportDecisionToServer,
  useForumCategoriesSync,
  useForumStore,
} from "@/lib/forum/useForumStore";
import type { UiLocale } from "@/lib/i18n/types";
import type {
  ForumCategory,
  ForumModerationAction,
  ForumTopic,
  ForumTopicSort,
  ForumTopicVisibility,
} from "@/lib/types/domain";

const TOPICS_PER_PAGE = 6;

function ForumContent() {
  const { user, isHydrated } = useAuth();
  const { locale, t } = useI18n();
  const { startTask, finishTask } = useGlobalLoading();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  useForumCategoriesSync();
  const forumState = useForumStore();
  const dictConfig = useDictionaryConfig();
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
  const mentionCandidates = useMemo(() => {
    const members = getSelectableForumMembers(
      forumState,
      managedUsers,
      null
    ).map((m) => m.nickname);
    if (
      user?.nickname &&
      !isAuthorDeleted(deletedLookup, user.id, user.nickname) &&
      !members.some((n) => n.toLowerCase() === user.nickname.toLowerCase())
    ) {
      members.push(user.nickname);
    }
    return members;
  }, [forumState, managedUsers, deletedLookup, user]);
  const categories = forumState.categories;
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedLanguage, setSelectedLanguage] = useState<string | "all">(() => locale);
  const [lastSyncedLocale, setLastSyncedLocale] = useState<UiLocale>(locale);
  const [selectedCategory, setSelectedCategory] = useState<number | "all">("all");

  const forumLanguageOptions = useMemo(() => {
    const byCode = new Map<string, { code: string; label: string }>();
    for (const lang of dictConfig.languages) {
      if (!lang.isActive) continue;
      const code = lang.code.trim().toLowerCase();
      if (!code) continue;
      byCode.set(code, {
        code,
        label: `${lang.name} (${code.toUpperCase()})`,
      });
    }
    for (const cat of categories) {
      const code = (cat.languageCode || "en").trim().toLowerCase();
      if (!code || byCode.has(code)) continue;
      const matched = dictConfig.languages.find(
        (l) => l.code.trim().toLowerCase() === code
      );
      byCode.set(code, {
        code,
        label: matched
          ? `${matched.name} (${code.toUpperCase()})`
          : code.toUpperCase(),
      });
    }
    return Array.from(byCode.values());
  }, [dictConfig.languages, categories]);

  if (locale !== lastSyncedLocale) {
    setLastSyncedLocale(locale);
    if (forumLanguageOptions.some((l) => l.code === locale)) {
      setSelectedLanguage(locale);
      if (selectedCategory !== "all") {
        const currentCat = categories.find((c) => c.id === selectedCategory);
        if (
          currentCat &&
          (currentCat.languageCode || "en").toLowerCase() !== locale
        ) {
          setSelectedCategory("all");
        }
      }
    }
  }

  const effectiveSelectedLanguage =
    selectedLanguage === "all" ||
    forumLanguageOptions.some((l) => l.code === selectedLanguage)
      ? selectedLanguage
      : "all";

  const filteredCategoryOptions = useMemo(() => {
    if (effectiveSelectedLanguage === "all") return categories;
    return categories.filter(
      (c) => (c.languageCode || "en").trim().toLowerCase() === effectiveSelectedLanguage
    );
  }, [categories, effectiveSelectedLanguage]);
  const [searchInput, setSearchInput] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [authorFilter, setAuthorFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [showBookmarksView, setShowBookmarksView] = useState(false);
  const [sortBy, setSortBy] = useState<ForumTopicSort>("newest");
  const [currentPage, setCurrentPage] = useState(1);

  const [guestPromptOpen, setGuestPromptOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newTopicLanguage, setNewTopicLanguage] = useState<string>(() => locale);
  const [newCategoryId, setNewCategoryId] = useState<number>(categories[0]?.id ?? 1);
  const [newDescription, setNewDescription] = useState("");
  const [newVisibility, setNewVisibility] = useState<ForumTopicVisibility>("public");
  const [availableMembers, setAvailableMembers] = useState<ForumMemberOption[]>([]);
  const [selectedNicknames, setSelectedNicknames] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [modalError, setModalError] = useState("");
  const [isCreatingTopicUploading, setIsCreatingTopicUploading] = useState(false);

  const effectiveNewTopicLanguage = forumLanguageOptions.some(
    (l) => l.code === newTopicLanguage
  )
    ? newTopicLanguage
    : (forumLanguageOptions[0]?.code ?? "en");

  const newTopicCategoryOptions = useMemo(
    () =>
      categories.filter(
        (c) =>
          (c.languageCode || "en").trim().toLowerCase() ===
          effectiveNewTopicLanguage
      ),
    [categories, effectiveNewTopicLanguage]
  );

  const effectiveNewCategoryId = newTopicCategoryOptions.some(
    (c) => c.id === newCategoryId
  )
    ? newCategoryId
    : (newTopicCategoryOptions[0]?.id ?? 0);

  const [showModerationLog, setShowModerationLog] = useState(false);
  const [showModerationQueue, setShowModerationQueue] = useState(false);
  const [modLogFilter, setModLogFilter] = useState<
    "all" | "pin_lock" | "content" | "flags_invites"
  >("all");
  const [editingTopic, setEditingTopic] = useState<ForumTopic | null>(null);
  const [deletingTopic, setDeletingTopic] = useState<ForumTopic | null>(null);
  const [editMembers, setEditMembers] = useState<ForumMemberOption[]>([]);
  const [isRefreshingTopics, setIsRefreshingTopics] = useState(false);

  const rawDiscuss = searchParams.get("discuss");
  const discussWord = rawDiscuss
    ? sanitizeTextInput(rawDiscuss, { maxLength: MAX_FORUM_TITLE_LENGTH })
    : "";
  const rawDiscussLang = (searchParams.get("lang") || "").trim().toUpperCase();
  const [handledDiscussWord, setHandledDiscussWord] = useState<string | null>(
    null
  );

  if (isHydrated && discussWord && handledDiscussWord !== discussWord) {
    setHandledDiscussWord(discussWord);
    if (user) {
      const escapeHtml = (str: string) =>
        str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

      const discussLangLower = rawDiscussLang.toLowerCase();
      const crosswordCat =
        (discussLangLower
          ? categories.find(
              (c) =>
                c.slug === "crossword" &&
                (c.languageCode || "en").toLowerCase() === discussLangLower
            ) ??
            categories.find(
              (c) => (c.languageCode || "en").toLowerCase() === discussLangLower
            )
          : undefined) ??
        categories.find((c) => c.slug === "crossword") ??
        categories[0];
      const crosswordCatId = crosswordCat?.id ?? 1;
      const langLabel = rawDiscussLang || locale.toUpperCase();
      const starterText = t.forum.discussWordStarter
        .replace("{word}", discussWord)
        .replace("{lang}", langLabel)
        .replace("{meaning}", "")
        .replace(/\n{2,}$/, "");
      const safeParagraphs = starterText
        .split(/\n{2,}/)
        .filter(Boolean)
        .map((p) => `<p>${escapeHtml(p)}</p>`)
        .join("");

      setModalError("");
      setNewTitle(t.forum.discussWordTitle.replace("{word}", discussWord));
      setNewTopicLanguage(
        (crosswordCat?.languageCode || discussLangLower || locale).toLowerCase()
      );
      setNewCategoryId(crosswordCatId);
      setNewVisibility("public");
      setSelectedNicknames([]);
      setSelectedGroupIds([]);
      setAvailableMembers(
        getSelectableForumMembers(forumState, managedUsers, user)
      );
      setNewDescription(safeParagraphs);
      setCreateModalOpen(true);
    } else {
      setSearchInput(discussWord);
      setSubmittedQuery(discussWord);
      setGuestPromptOpen(true);
    }
  } else if (!discussWord && handledDiscussWord !== null) {
    setHandledDiscussWord(null);
  }

  useEffect(() => {
    if (isHydrated && searchParams.get("discuss")) {
      router.replace(pathname, { scroll: false });
    }
  }, [isHydrated, searchParams, router, pathname]);

  const canModerate = isForumModerator(user);

  useEffect(() => {
    if (!canModerate) return;
    void refreshForumReportsFromServer();
  }, [canModerate]);
  const favoriteIds = getUserFavoriteTopicIds(forumState, user?.id);
  const bookmarkedItems = useMemo(
    () => getBookmarkedPostsForUser(forumState, user, allUserGroups),
    [forumState, user, allUserGroups]
  );
  const openFlagsCount = useMemo(
    () => forumState.postFlags.filter((f) => f.status === "open").length,
    [forumState.postFlags]
  );
  const userGroups = useMemo(
    () => getGroupsForUser(allUserGroups, user),
    [allUserGroups, user]
  );

  const activeQuery = submittedQuery || searchInput;
  const hasAdvancedFilter = Boolean(
    authorFilter.trim() || dateFrom || dateTo || bookmarkedOnly
  );

  const searchHits = useMemo(
    () =>
      searchForumTopicsWithEngine(
        forumState,
        {
          categoryId: selectedCategory,
          languageCode: effectiveSelectedLanguage,
          query: activeQuery,
          author: authorFilter,
          dateFrom,
          dateTo,
          bookmarkedOnly,
          sort: sortBy,
        },
        {
          user,
          userGroups: allUserGroups,
        }
      ),
    [
      forumState,
      selectedCategory,
      effectiveSelectedLanguage,
      activeQuery,
      authorFilter,
      dateFrom,
      dateTo,
      bookmarkedOnly,
      sortBy,
      user,
      allUserGroups,
    ]
  );

  const totalPages = Math.max(1, Math.ceil(searchHits.length / TOPICS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedHits = searchHits.slice(
    (safePage - 1) * TOPICS_PER_PAGE,
    safePage * TOPICS_PER_PAGE
  );

  const reactionTotalsByTopic = useMemo(() => {
    const map = new Map<number, number>();
    for (const p of forumState.posts) {
      if (p.deletedAt) continue;
      const count = getTotalReactionsForPost(p);
      map.set(p.topicId, (map.get(p.topicId) ?? 0) + count);
    }
    return map;
  }, [forumState.posts]);

  const fromIndex =
    searchHits.length === 0 ? 0 : (safePage - 1) * TOPICS_PER_PAGE + 1;
  const toIndex = Math.min(safePage * TOPICS_PER_PAGE, searchHits.length);

  const categoryByIdMap = useMemo(() => {
    const map = new Map<number, ForumCategory>();
    for (const c of categories) {
      map.set(c.id, c);
    }
    return map;
  }, [categories]);

  const categoryMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const c of categories) {
      map.set(c.id, locale === "sl" ? c.nameSl : c.nameEn);
    }
    return map;
  }, [categories, locale]);

  const existingTopicIds = useMemo(() => {
    const ids = new Set<number>();
    for (const topic of forumState.topics) {
      if (!topic.deletedAt) ids.add(topic.id);
    }
    return ids;
  }, [forumState.topics]);

  const filteredModLogs = useMemo(() => {
    const logs = forumState.moderationLogs ?? [];
    if (modLogFilter === "pin_lock") {
      return logs.filter(
        (l) =>
          l.action === "pin" ||
          l.action === "unpin" ||
          l.action === "lock" ||
          l.action === "unlock"
      );
    }
    if (modLogFilter === "content") {
      return logs.filter(
        (l) =>
          l.action === "delete_topic" ||
          l.action === "edit_topic" ||
          l.action === "edit_post" ||
          l.action === "delete_post" ||
          l.action === "visibility_change"
      );
    }
    if (modLogFilter === "flags_invites") {
      return logs.filter(
        (l) =>
          l.action === "flag_post" ||
          l.action === "resolve_flag" ||
          l.action === "dismiss_flag" ||
          l.action === "revoke_invite"
      );
    }
    return logs;
  }, [forumState.moderationLogs, modLogFilter]);

  const formatTopicDate = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat(locale === "sl" ? "sl-SI" : "en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(date);
  };

  const formatModAction = (action: ForumModerationAction): string => {
    switch (action) {
      case "pin":
        return t.forum.modActionPin;
      case "unpin":
        return t.forum.modActionUnpin;
      case "lock":
        return t.forum.modActionLock;
      case "unlock":
        return t.forum.modActionUnlock;
      case "edit_topic":
        return t.forum.modActionEditTopic;
      case "delete_topic":
        return t.forum.modActionDeleteTopic;
      case "edit_post":
        return t.forum.modActionEditPost;
      case "delete_post":
        return t.forum.modActionDeletePost;
      case "visibility_change":
        return t.forum.modActionVisibilityChange;
      case "flag_post":
        return t.forum.modActionFlagPost;
      case "resolve_flag":
        return t.forum.modActionResolveFlag;
      case "dismiss_flag":
        return t.forum.modActionDismissFlag;
      case "revoke_invite":
        return t.forum.modActionRevokeInvite;
    }
  };

  const resolveDefaultNewTopicLanguage = () => {
    if (selectedCategory !== "all") {
      const cat = categories.find((c) => c.id === selectedCategory);
      if (cat?.languageCode) return cat.languageCode.trim().toLowerCase();
    }
    if (effectiveSelectedLanguage !== "all") {
      return effectiveSelectedLanguage;
    }
    if (forumLanguageOptions.some((l) => l.code === locale)) {
      return locale;
    }
    return forumLanguageOptions[0]?.code ?? "en";
  };

  const handleOpenNewTopic = () => {
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    const initLang = resolveDefaultNewTopicLanguage();
    const matchingCats = categories.filter(
      (c) => (c.languageCode || "en").trim().toLowerCase() === initLang
    );
    setModalError("");
    setNewTitle("");
    setNewDescription("");
    setNewVisibility("public");
    setSelectedNicknames([]);
    setSelectedGroupIds([]);
    setAvailableMembers(
      getSelectableForumMembers(forumState, managedUsers, user)
    );
    setNewTopicLanguage(initLang);
    setNewCategoryId(
      selectedCategory !== "all" &&
        matchingCats.some((c) => c.id === selectedCategory)
        ? selectedCategory
        : (matchingCats[0]?.id ?? 0)
    );
    setCreateModalOpen(true);
  };

  useLayoutEffect(() => {
    return () => {
      setCreateModalOpen(false);
      setNewTitle("");
      setNewDescription("");
      setSelectedNicknames([]);
      setSelectedGroupIds([]);
      setModalError("");
      setEditingTopic(null);
      setDeletingTopic(null);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") {
        if (createModalOpen) {
          setCreateModalOpen(false);
        }
        if (editingTopic) {
          setEditingTopic(null);
        }
        if (deletingTopic) {
          setDeletingTopic(null);
        }
        return;
      }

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

      if (e.key === "/") {
        e.preventDefault();
        setShowModerationLog(false);
        searchInputRef.current?.focus();
      } else if (e.key.toLowerCase() === "n" && !createModalOpen) {
        e.preventDefault();
        if (!user) {
          setGuestPromptOpen(true);
          return;
        }
        const initLang =
          selectedCategory !== "all"
            ? (categories
                .find((c) => c.id === selectedCategory)
                ?.languageCode?.trim()
                .toLowerCase() ?? effectiveSelectedLanguage)
            : effectiveSelectedLanguage !== "all"
              ? effectiveSelectedLanguage
              : forumLanguageOptions.some((l) => l.code === locale)
                ? locale
                : (forumLanguageOptions[0]?.code ?? "en");
        const matchingCats = categories.filter(
          (c) => (c.languageCode || "en").trim().toLowerCase() === initLang
        );
        setModalError("");
        setNewTitle("");
        setNewDescription("");
        setNewVisibility("public");
        setSelectedNicknames([]);
        setSelectedGroupIds([]);
        setAvailableMembers(
          getSelectableForumMembers(forumState, managedUsers, user)
        );
        setNewTopicLanguage(initLang);
        setNewCategoryId(
          selectedCategory !== "all" &&
            matchingCats.some((c) => c.id === selectedCategory)
            ? selectedCategory
            : (matchingCats[0]?.id ?? 0)
        );
        setCreateModalOpen(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [createModalOpen, editingTopic, deletingTopic, user, forumState, managedUsers, selectedCategory, effectiveSelectedLanguage, forumLanguageOptions, locale, categories]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setShowModerationLog(false);
    setShowModerationQueue(false);
    setShowBookmarksView(false);
    setSubmittedQuery(searchInput);
    if (searchInput.trim() && sortBy === "newest") {
      setSortBy("relevance");
    }
    setCurrentPage(1);
  };

  const handleResetFilters = () => {
    setSelectedLanguage("all");
    setSelectedCategory("all");
    setSearchInput("");
    setSubmittedQuery("");
    setAuthorFilter("");
    setDateFrom("");
    setDateTo("");
    setBookmarkedOnly(false);
    setShowBookmarksView(false);
    setSortBy("newest");
    setCurrentPage(1);
  };

  const handleResolveFlag = (
    flagId: number,
    decision: "resolved" | "dismissed",
    deletePost = false
  ) => {
    if (!user || !canModerate) return;
    const res = resolvePostFlagInState(forumState, {
      flagId,
      moderator: user,
      decision,
      deletePost,
    });
    if (!res.error) {
      const targetFlag = forumState.postFlags.find((f) => f.id === flagId);
      saveForumState(res.state);
      void syncReportDecisionToServer({
        flagId,
        postId: targetFlag?.postId,
        reportedById: targetFlag?.reportedById,
        decision,
        deletePost,
      });
    }
  };

  const handleToggleFavorite = (topicId: number) => {
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    const nextState = toggleTopicFavoriteInState(forumState, user.id, topicId);
    saveForumState(nextState);
  };

  const handleTogglePinTopic = (topicId: number) => {
    if (!user) {
      setGuestPromptOpen(true);
      return;
    }
    const res = toggleTopicPinInState(forumState, topicId, user);
    if (!res.error) {
      saveForumState(res.state);
    }
  };

  const handleOpenEditTopic = (topic: ForumTopic) => {
    if (!user || !canUserManageTopic(topic, user)) return;
    setEditMembers(
      getSelectableForumMembers(forumState, managedUsers, null)
    );
    setEditingTopic(topic);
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
    if (!editingTopic || !user) return;
    const res = updateTopicMetadataInState(forumState, {
      topicId: editingTopic.id,
      actor: user,
      availableMembers: editMembers,
      userGroups: allUserGroups,
      ...patch,
    });
    if (!res.error) {
      saveForumState(res.state);
      setEditingTopic(null);
    }
  };

  const handleConfirmDeleteTopic = () => {
    if (!deletingTopic || !user) return;
    const res = deleteTopicWithPostsInState(
      forumState,
      deletingTopic.id,
      user
    );
    if (!res.error) {
      saveForumState(res.state);
    }
    setDeletingTopic(null);
  };

  const handleCreateTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!newTitle.trim() || isRichCommentEmpty(newDescription)) {
      setModalError(t.forum.validationRequired);
      return;
    }
    if (effectiveNewCategoryId <= 0 || newTopicCategoryOptions.length === 0) {
      setModalError(t.forum.noCategoriesForLanguage);
      return;
    }

    const resolved =
      newVisibility === "private"
        ? resolvePrivateTopicParticipants({
            individualNicknames: selectedNicknames,
            selectedGroupIds,
            availableGroups: userGroups,
            availableMembers,
            excludeNickname: user.nickname,
          })
        : {
            allowedNicknames: [],
            allowedUserIds: [],
            allowedGroupIds: [],
            allowedGroupNames: [],
          };

    if (
      newVisibility === "private" &&
      resolved.allowedNicknames.length === 0
    ) {
      setModalError(t.forum.validationPrivateMembersRequired);
      return;
    }

    const res = createForumTopicInState(forumState, {
      actor: user,
      title: newTitle,
      categoryId: effectiveNewCategoryId,
      description: newDescription,
      visibility: newVisibility,
      allowedUserIds: resolved.allowedUserIds,
      allowedNicknames: resolved.allowedNicknames,
      allowedGroupIds: resolved.allowedGroupIds,
      allowedGroupNames: resolved.allowedGroupNames,
      availableMembers: getSelectableForumMembers(forumState, managedUsers, null),
      userGroups: allUserGroups,
      enforceRateLimit: true,
    });

    if (res.error || !res.topic) {
      if (res.error === "unsafe_input") {
        setModalError(t.forum.validationUnsafeInput);
      } else if (res.error === "too_long") {
        setModalError(t.forum.validationTooLong);
      } else if (res.error === "rate_limited") {
        setModalError(
          t.forum.rateLimitError.replace("{seconds}", String(res.retryAfterSec ?? 30))
        );
      } else if (res.error === "too_many_links") {
        setModalError(t.forum.spamTooManyLinks);
      } else if (res.error === "too_many_mentions") {
        setModalError(t.forum.spamTooManyMentions);
      } else if (res.error === "repetitive_characters") {
        setModalError(t.forum.spamRepetitiveError);
      } else if (res.error === "duplicate_content") {
        setModalError(t.forum.spamDuplicateError);
      } else {
        setModalError(t.forum.validationRequired);
      }
      return;
    }

    saveForumState(res.state);
    setCreateModalOpen(false);
    router.push(`/forum/${res.topic.id}`);
  };

  const handlePullRefresh = async () => {
    if (typeof window !== "undefined" && !window.navigator.onLine) {
      throw new Error(t.loading.offlineRefreshError);
    }
    setIsRefreshingTopics(true);
    startTask("forum-refresh", t.loading.loadingForum, 350);
    try {
      await Promise.all([
        refreshForumCategoriesFromServer(),
        new Promise((resolve) => window.setTimeout(resolve, 320)),
      ]);
    } finally {
      setIsRefreshingTopics(false);
      finishTask("forum-refresh");
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Header />

      <main className="mx-auto flex w-full max-w-[1440px] flex-1">
        <RecentForumSidebar />

        <div className="min-w-0 flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-20 sm:pb-8">
          <PullToRefresh onRefresh={handlePullRefresh}>
          {/* Guest Participation Prompt */}
          {guestPromptOpen && !user && (
            <div className="mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3.5">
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

          {/* Top Controls */}
          <div className="space-y-3 mb-5">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
            >
              <select
                aria-label={t.forum.filterLanguageLabel}
                value={effectiveSelectedLanguage}
                onChange={(e) => {
                  const nextLang = e.target.value;
                  setSelectedLanguage(nextLang);
                  if (nextLang !== "all" && selectedCategory !== "all") {
                    const currentCat = categoryByIdMap.get(selectedCategory);
                    if (
                      currentCat &&
                      (currentCat.languageCode || "en").toLowerCase() !== nextLang
                    ) {
                      setSelectedCategory("all");
                    }
                  }
                  setShowModerationLog(false);
                  setCurrentPage(1);
                }}
                className="h-12 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60 sm:w-44 shrink-0"
              >
                <option value="all">{t.forum.filterLanguageAll}</option>
                {forumLanguageOptions.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>

              <select
                aria-label={t.forum.fieldCategory}
                value={selectedCategory}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedCategory(val === "all" ? "all" : Number(val));
                  setShowModerationLog(false);
                  setCurrentPage(1);
                }}
                className="h-12 sm:h-11 rounded-xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark px-3.5 text-sm font-medium text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60 sm:w-52 shrink-0"
              >
                <option value="all">{t.forum.anyCategory}</option>
                {filteredCategoryOptions.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    [{(cat.languageCode || "en").toUpperCase()}]{" "}
                    {locale === "sl" ? cat.nameSl : cat.nameEn}
                  </option>
                ))}
              </select>

              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/45 dark:text-ink-dark/45" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchInput}
                  maxLength={MAX_SEARCH_QUERY_LENGTH}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setSubmittedQuery(e.target.value);
                    setShowModerationLog(false);
                    setCurrentPage(1);
                  }}
                  placeholder={t.forum.searchPlaceholder}
                  className="h-12 sm:h-11 w-full rounded-xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark pl-10 pr-4 text-sm text-ink-light dark:text-ink-dark placeholder:text-ink-light/45 dark:placeholder:text-ink-dark/45 focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>

              <button
                type="submit"
                className="inline-flex items-center justify-center rounded-xl h-12 sm:h-11 px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-bold shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.forum.searchButton}
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative inline-flex items-center">
                  <ArrowUpDown className="pointer-events-none absolute left-3 size-3.5 text-ink-light/55 dark:text-ink-dark/55" />
                  <select
                    aria-label={t.forum.sortByLabel}
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value as ForumTopicSort);
                      setShowModerationLog(false);
                      setShowModerationQueue(false);
                      setShowBookmarksView(false);
                      setCurrentPage(1);
                    }}
                    className="h-12 sm:h-10 rounded-xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark pl-8 pr-3.5 text-sm font-medium text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                  >
                    <option value="newest">{t.forum.sortNewest}</option>
                    <option value="active">{t.forum.sortActive}</option>
                    <option value="popular">{t.forum.sortPopular}</option>
                    {activeQuery.trim() && (
                      <option value="relevance">{t.forum.sortRelevance}</option>
                    )}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setShowFiltersPanel((prev) => !prev)}
                  aria-expanded={showFiltersPanel}
                  className={`inline-flex items-center gap-1.5 rounded-xl h-12 sm:h-10 px-3.5 border text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    showFiltersPanel || hasAdvancedFilter
                      ? "border-primary bg-primary/15 text-amber-800 dark:text-primary"
                      : "border-primary/25 bg-surface-light dark:bg-surface-dark text-ink-light/80 dark:text-ink-dark/80 hover:border-primary"
                  }`}
                >
                  <SlidersHorizontal className="size-4" />
                  <span>{t.forum.advancedSearchToggle}</span>
                </button>

                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowBookmarksView((prev) => !prev);
                      setShowModerationLog(false);
                      setShowModerationQueue(false);
                    }}
                    aria-expanded={showBookmarksView}
                    className={`inline-flex items-center gap-1.5 rounded-xl h-12 sm:h-10 px-3.5 border text-xs font-bold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      showBookmarksView
                        ? "border-primary bg-primary/15 text-amber-800 dark:text-primary"
                        : "border-primary/25 bg-surface-light dark:bg-surface-dark text-ink-light/80 dark:text-ink-dark/80 hover:border-primary"
                    }`}
                  >
                    <Bookmark className="size-4 text-primary" />
                    <span>{t.forum.bookmarksSectionTitle}</span>
                    <span className="opacity-70">({bookmarkedItems.length})</span>
                  </button>
                )}

                {canModerate && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowModerationQueue((prev) => !prev);
                        setShowModerationLog(false);
                        setShowBookmarksView(false);
                      }}
                      aria-expanded={showModerationQueue}
                      className={`inline-flex items-center gap-1.5 rounded-xl h-12 sm:h-10 px-3.5 border text-xs font-bold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                        showModerationQueue
                          ? "border-primary bg-primary/15 text-amber-800 dark:text-primary"
                          : "border-primary/25 bg-surface-light dark:bg-surface-dark text-ink-light/80 dark:text-ink-dark/80 hover:border-primary"
                      }`}
                    >
                      <Flag className="size-4 text-red-600 dark:text-red-400" />
                      <span>{t.forum.modQueueButton}</span>
                      <span className="opacity-75">({openFlagsCount})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowModerationLog((prev) => !prev);
                        setShowModerationQueue(false);
                        setShowBookmarksView(false);
                      }}
                      aria-expanded={showModerationLog}
                      className={`inline-flex items-center gap-1.5 rounded-xl h-12 sm:h-10 px-3.5 border text-xs font-bold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                        showModerationLog
                          ? "border-primary bg-primary/15 text-amber-800 dark:text-primary"
                          : "border-primary/25 bg-surface-light dark:bg-surface-dark text-ink-light/80 dark:text-ink-dark/80 hover:border-primary"
                      }`}
                    >
                      <ShieldCheck className="size-4 text-primary" />
                      <span>{t.forum.moderationLogButton}</span>
                      <span className="opacity-70">
                        ({(forumState.moderationLogs ?? []).length})
                      </span>
                    </button>
                  </>
                )}

                <span className="hidden xl:inline text-[11px] text-ink-light/50 dark:text-ink-dark/50">
                  {t.forum.shortcutsHint}
                </span>
              </div>

              <button
                type="button"
                onClick={handleOpenNewTopic}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl h-12 sm:h-10 px-4 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-bold shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="size-4" />
                <span>{t.forum.newTopicButton}</span>
              </button>
            </div>

            {showFiltersPanel && (
              <div className="rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65 mb-1">
                    {t.forum.filterAuthorLabel}
                  </label>
                  <input
                    type="text"
                    value={authorFilter}
                    onChange={(e) => {
                      setAuthorFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder={t.forum.filterAuthorPlaceholder}
                    className="h-11 sm:h-10 w-full rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark px-3 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65 mb-1">
                    {t.forum.filterDateFrom}
                  </label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => {
                      setDateFrom(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="h-11 sm:h-10 w-full rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark dark:[color-scheme:dark] px-3 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65 mb-1">
                    {t.forum.filterDateTo}
                  </label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => {
                      setDateTo(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="h-11 sm:h-10 w-full rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark dark:[color-scheme:dark] px-3 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                </div>
                <div className="flex flex-col justify-end gap-2">
                  {user && (
                    <label className="flex min-h-11 sm:min-h-10 items-center gap-2 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark px-3 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bookmarkedOnly}
                        onChange={(e) => {
                          setBookmarkedOnly(e.target.checked);
                          setCurrentPage(1);
                        }}
                        className="size-4 rounded border-primary/40 text-primary focus:ring-primary"
                      />
                      <span>{t.forum.bookmarkedOnlyLabel}</span>
                    </label>
                  )}
                  {hasAdvancedFilter && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="text-xs font-bold text-amber-700 dark:text-primary hover:underline text-left cursor-pointer"
                    >
                      {t.forum.resetFilters}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Collapsible Mobile / Tablet Sidebars */}
          <ForumMobilePanels />

          {/* Bookmarked Posts View */}
          {showBookmarksView && user ? (
            <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base sm:text-lg font-bold text-ink-light dark:text-ink-dark flex items-center gap-2">
                  <Bookmark className="size-5 text-primary fill-current" />
                  <span>{t.forum.bookmarksSectionTitle}</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setShowBookmarksView(false)}
                  className="inline-flex items-center rounded-xl h-10 px-3.5 border border-primary/25 text-xs font-bold hover:border-primary cursor-pointer"
                >
                  {t.forum.bookmarksClearView}
                </button>
              </div>

              {bookmarkedItems.length === 0 ? (
                <p className="py-6 text-center text-sm text-ink-light/65 dark:text-ink-dark/65">
                  {t.forum.bookmarksEmpty}
                </p>
              ) : (
                <div className="divide-y divide-primary/12">
                  {bookmarkedItems.map(({ post, topic }) => (
                    <div
                      key={post.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 space-y-1">
                        <Link
                          href={`/forum/${topic.id}#post-${post.id}`}
                          className="text-sm font-bold text-amber-700 dark:text-primary hover:underline block truncate"
                        >
                          {topic.title}
                        </Link>
                        <SafeFormattedText
                          content={post.content}
                          compact
                          className="text-xs text-ink-light/80 dark:text-ink-dark/80 line-clamp-2"
                        />
                        <p className="text-[11px] text-ink-light/55 dark:text-ink-dark/55">
                          {post.createdBy} · {formatTopicDate(post.createdAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          saveForumState(
                            togglePostBookmarkInState(forumState, user.id, post.id)
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl min-h-12 sm:min-h-9 px-3 border border-primary/25 text-xs font-bold hover:bg-primary/10 shrink-0 cursor-pointer"
                      >
                        <Bookmark className="size-3.5 text-primary fill-current" />
                        <span>{t.forum.removeBookmark}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : showModerationQueue && canModerate ? (
            <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-ink-light dark:text-ink-dark flex items-center gap-2">
                    <Flag className="size-5 text-red-600 dark:text-red-400" />
                    <span>{t.forum.modQueueTitle}</span>
                  </h2>
                  <p className="text-xs text-ink-light/65 dark:text-ink-dark/65 mt-0.5">
                    {t.forum.modQueueSubtitle}
                  </p>
                </div>

                <Link
                  href="/dashboard/reports"
                  className="inline-flex items-center gap-1.5 rounded-xl h-10 px-3.5 border border-primary/30 bg-bg-light dark:bg-bg-dark text-xs font-bold text-amber-800 dark:text-primary hover:border-primary transition-colors whitespace-nowrap"
                >
                  <span>{t.dashboard.reports.openDashboardWorkspace}</span>
                  <ExternalLink className="size-3.5" />
                </Link>
              </div>

              {forumState.postFlags.length === 0 ? (
                <p className="py-6 text-center text-sm text-ink-light/65 dark:text-ink-dark/65">
                  {t.forum.modQueueEmpty}
                </p>
              ) : (
                <div className="divide-y divide-primary/12">
                  {forumState.postFlags.map((flag) => (
                    <div
                      key={flag.id}
                      className="py-4 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`rounded-md px-2 py-0.5 font-bold ${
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
                          <span className="font-bold text-ink-light dark:text-ink-dark">
                            {t.forum.flagReasons[flag.reason]}
                          </span>
                          <Link
                            href={`/forum/${flag.topicId}#post-${flag.postId}`}
                            className="text-amber-700 dark:text-primary font-semibold hover:underline truncate"
                          >
                            {flag.topicTitle}
                          </Link>
                        </div>
                        <p className="text-xs text-ink-light/80 dark:text-ink-dark/80 line-clamp-2">
                          <strong>{flag.postAuthorName}:</strong> {flag.postExcerpt}
                        </p>
                        <p className="text-[11px] text-ink-light/60 dark:text-ink-dark/60">
                          {t.forum.modReportedBy.replace("{user}", flag.reportedByName)} ·{" "}
                          {formatTopicDate(flag.createdAt)}
                          {flag.details ? ` — ${flag.details}` : ""}
                        </p>
                      </div>

                      {flag.status === "open" && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleResolveFlag(flag.id, "resolved", true)
                            }
                            className="inline-flex items-center justify-center rounded-xl min-h-12 sm:min-h-9 px-3 bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                          >
                            {t.forum.modResolveAndDelete}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleResolveFlag(flag.id, "resolved", false)
                            }
                            className="inline-flex items-center justify-center rounded-xl min-h-12 sm:min-h-9 px-3 border border-primary/30 text-xs font-bold hover:bg-primary/10 cursor-pointer"
                          >
                            {t.forum.modResolveKeep}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleResolveFlag(flag.id, "dismissed", false)
                            }
                            className="inline-flex items-center justify-center rounded-xl min-h-12 sm:min-h-9 px-3 border border-primary/20 text-xs font-medium text-ink-light/75 dark:text-ink-dark/75 hover:bg-primary/10 cursor-pointer"
                          >
                            {t.forum.modDismissFlag}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : showModerationLog && canModerate ? (
            <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-ink-light dark:text-ink-dark flex items-center gap-2">
                    <ShieldCheck className="size-5 text-primary" />
                    <span>{t.forum.moderationLogTitle}</span>
                  </h2>
                  <p className="text-xs text-ink-light/65 dark:text-ink-dark/65 mt-0.5">
                    {t.forum.moderationLogSubtitle}
                  </p>
                </div>

                <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-bg-light dark:bg-bg-dark p-1 border border-primary/15">
                  <button
                    type="button"
                    onClick={() => setModLogFilter("all")}
                    className={`inline-flex items-center rounded-lg min-h-12 sm:min-h-0 px-3 py-2 sm:px-2.5 sm:py-1.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      modLogFilter === "all"
                        ? "bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark shadow-xs"
                        : "text-ink-light/65 dark:text-ink-dark/65 hover:text-ink-light dark:hover:text-ink-dark"
                    }`}
                  >
                    {t.forum.moderationFilterAll}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModLogFilter("pin_lock")}
                    className={`inline-flex items-center rounded-lg min-h-12 sm:min-h-0 px-3 py-2 sm:px-2.5 sm:py-1.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      modLogFilter === "pin_lock"
                        ? "bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark shadow-xs"
                        : "text-ink-light/65 dark:text-ink-dark/65 hover:text-ink-light dark:hover:text-ink-dark"
                    }`}
                  >
                    {t.forum.moderationFilterPinLock}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModLogFilter("content")}
                    className={`inline-flex items-center rounded-lg min-h-12 sm:min-h-0 px-3 py-2 sm:px-2.5 sm:py-1.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      modLogFilter === "content"
                        ? "bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark shadow-xs"
                        : "text-ink-light/65 dark:text-ink-dark/65 hover:text-ink-light dark:hover:text-ink-dark"
                    }`}
                  >
                    {t.forum.moderationFilterContent}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModLogFilter("flags_invites")}
                    className={`inline-flex items-center rounded-lg min-h-12 sm:min-h-0 px-3 py-2 sm:px-2.5 sm:py-1.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      modLogFilter === "flags_invites"
                        ? "bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark shadow-xs"
                        : "text-ink-light/65 dark:text-ink-dark/65 hover:text-ink-light dark:hover:text-ink-dark"
                    }`}
                  >
                    {t.forum.moderationFilterFlagsInvites}
                  </button>
                </div>
              </div>

              {filteredModLogs.length === 0 ? (
                <p className="py-6 text-center text-sm text-ink-light/65 dark:text-ink-dark/65">
                  {t.forum.moderationLogEmpty}
                </p>
              ) : (
                <div className="divide-y divide-primary/12">
                  {filteredModLogs.map((entry) => {
                    const topicExists = existingTopicIds.has(entry.topicId);
                    return (
                      <div
                        key={entry.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm">
                            <span className="font-bold text-amber-800 dark:text-primary">
                              {formatModAction(entry.action)}
                            </span>
                            <span className="text-ink-light/40 dark:text-ink-dark/40">
                              ·
                            </span>
                            {topicExists ? (
                              <Link
                                href={
                                  entry.postId
                                    ? `/forum/${entry.topicId}#post-${entry.postId}`
                                    : `/forum/${entry.topicId}`
                                }
                                className="font-semibold text-ink-light dark:text-ink-dark hover:underline truncate"
                              >
                                {entry.topicTitle}
                              </Link>
                            ) : (
                              <span className="font-semibold text-ink-light/70 dark:text-ink-dark/70 truncate">
                                {entry.topicTitle}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-ink-light/65 dark:text-ink-dark/65 flex flex-wrap items-center gap-1.5">
                            <span>{entry.actorName}</span>
                            {isAuthorDeleted(
                              deletedLookup,
                              entry.actorId,
                              entry.actorName
                            ) && (
                              <DeletedUserBadge
                                label={t.dashboard.users.deletedBadge}
                              />
                            )}
                            {entry.details ? (
                              <span>— {entry.details}</span>
                            ) : null}
                          </p>
                        </div>

                        <span className="text-xs text-ink-light/55 dark:text-ink-dark/55 whitespace-nowrap tabular-nums shrink-0">
                          {formatTopicDate(entry.createdAt)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            <>
              {/* Topics List */}
              {isRefreshingTopics ? (
                <ForumTopicsSkeleton
                  rows={TOPICS_PER_PAGE}
                  statusText={t.loading.loadingForum}
                />
              ) : paginatedHits.length === 0 ? (
                <div className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-10 text-center shadow-sm">
                  <p className="text-base font-bold text-ink-light dark:text-ink-dark">
                    {t.forum.noTopicsTitle}
                  </p>
                  <p className="mt-1.5 text-sm text-ink-light/65 dark:text-ink-dark/65">
                    {t.forum.noTopicsDesc}
                  </p>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="mt-4 inline-flex items-center justify-center rounded-xl h-12 sm:h-10 px-4 border border-primary/35 hover:bg-primary/10 text-sm font-bold cursor-pointer"
                  >
                    {t.forum.resetFilters}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {paginatedHits.map((hit) => {
                    const topic = hit.topic;
                    const isFav = favoriteIds.includes(topic.id);
                    const categoryObj = categoryByIdMap.get(topic.categoryId);
                    const categoryName = categoryMap.get(topic.categoryId) ?? "";
                    const categoryAccent = getCategoryAccent(
                      categoryObj,
                      topic.categoryId
                    );
                    const isPrivate = topic.visibility === "private";
                    const livePrivateMembers = new Set<string>([
                      topic.createdBy.trim().toLowerCase(),
                      ...(topic.allowedNicknames ?? []).map((n) =>
                        n.trim().toLowerCase()
                      ),
                    ]);
                    if (topic.allowedGroupIds?.length) {
                      for (const g of allUserGroups) {
                        if (!topic.allowedGroupIds.includes(g.id)) continue;
                        for (const nick of g.memberNicknames) {
                          livePrivateMembers.add(nick.trim().toLowerCase());
                        }
                      }
                    }
                    const memberCount = livePrivateMembers.size;

                    const canManage = canUserManageTopic(topic, user);
                    const authorBadges = getBadgesForUser(
                      forumState,
                      topic.createdById
                    );
                    const topicReactions = reactionTotalsByTopic.get(topic.id) ?? 0;

                    const actionItems: ForumActionToolbarItem[] = [
                      {
                        key: "favorite",
                        onClick: () => handleToggleFavorite(topic.id),
                        ariaLabel: isFav
                          ? t.forum.favoriteRemove
                          : t.forum.favoriteAdd,
                        title: isFav
                          ? t.forum.favoriteRemove
                          : t.forum.favoriteAdd,
                        active: isFav,
                        pressed: isFav,
                        icon: (
                          <Star
                            className={`size-4 sm:size-3.5 ${
                              isFav ? "fill-primary text-primary" : ""
                            }`}
                          />
                        ),
                      },
                      {
                        key: "pin",
                        onClick: () => handleTogglePinTopic(topic.id),
                        ariaLabel: topic.isPinned
                          ? `${t.forum.unpinTopic}: ${topic.title}`
                          : `${t.forum.pinTopic}: ${topic.title}`,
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
                      ...(canManage
                        ? [
                            {
                              key: "edit",
                              onClick: () => handleOpenEditTopic(topic),
                              ariaLabel: `${t.forum.editTopicButton}: ${topic.title}`,
                              title: t.forum.editTopicButton,
                              icon: <Pencil className="size-4 sm:size-3.5" />,
                            },
                            {
                              key: "delete",
                              onClick: () => setDeletingTopic(topic),
                              ariaLabel: `${t.forum.deleteTopic}: ${topic.title}`,
                              title: t.forum.deleteTopic,
                              tone: "danger" as const,
                              icon: <Trash2 className="size-4 sm:size-3.5" />,
                            },
                          ]
                        : []),
                    ];

                    return (
                      <article
                        key={topic.id}
                        className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 sm:p-5 shadow-xs transition-colors hover:border-primary/40"
                      >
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
                                  {formatTopicDate(topic.createdAt)}
                                </span>
                              </div>

                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                {categoryName && (
                                  <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-amber-800 dark:text-primary">
                                    <span
                                      aria-hidden="true"
                                      className={`size-1.5 rounded-xs shrink-0 ${categoryAccent.dotClass}`}
                                    />
                                    <span>
                                      [{(categoryObj?.languageCode || "en").toUpperCase()}]{" "}
                                      {categoryName}
                                    </span>
                                  </span>
                                )}
                                {topic.isPinned && (
                                  <>
                                    {categoryName && (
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
                                {isPrivate && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="text-ink-light/35 dark:text-ink-dark/35"
                                    >
                                      ·
                                    </span>
                                    <span className="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                                      <Shield className="size-3 shrink-0" />
                                      <span>
                                        {t.forum.privateLabel} ·{" "}
                                        {t.forum.privateMembersBadge.replace(
                                          "{count}",
                                          String(memberCount)
                                        )}
                                      </span>
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <ForumActionToolbar
                            ariaLabel={t.forum.topicActionsLabel}
                            items={actionItems}
                          />
                        </div>

                        {/* Body: Thread Title & Excerpt */}
                        <div className="mt-3 min-w-0">
                          <Link
                            href={`/forum/${topic.id}`}
                            className="text-base sm:text-lg font-bold text-amber-800 dark:text-primary hover:underline leading-snug block"
                          >
                            {topic.title}
                          </Link>

                          <SafeFormattedText
                            content={topic.description}
                            compact
                            className="mt-1.5 block text-sm leading-relaxed text-ink-light/75 dark:text-ink-dark/75 line-clamp-2"
                          />

                          {hit.matchedPostExcerpt && hit.matchedPostId && (
                            <Link
                              href={`/forum/${topic.id}#post-${hit.matchedPostId}`}
                              className="mt-2.5 block rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs text-ink-light/85 dark:text-ink-dark/85 hover:border-primary/45 transition-colors"
                            >
                              <span className="font-bold text-amber-800 dark:text-primary">
                                {t.forum.matchedInReplyBy.replace(
                                  "{author}",
                                  hit.matchedPostAuthor ?? ""
                                )}
                                :{" "}
                              </span>
                              <span className="line-clamp-1">
                                {hit.matchedPostExcerpt}
                              </span>
                            </Link>
                          )}
                        </div>

                        {/* Unified Bottom Footer: Replies & Reactions Left <---> Last Activity Timestamp Right */}
                        <div className="mt-3.5 pt-3 border-t border-primary/12 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-3 text-ink-light/70 dark:text-ink-dark/70 min-w-0">
                            <Link
                              href={`/forum/${topic.id}`}
                              className="inline-flex items-center gap-1.5 font-semibold text-ink-light/75 dark:text-ink-dark/75 hover:text-amber-700 dark:hover:text-primary tabular-nums whitespace-nowrap"
                            >
                              <MessageSquare className="size-3.5 opacity-75" />
                              <span>
                                {topic.postCount}{" "}
                                {topic.postCount === 1
                                  ? t.forum.replySingular
                                  : t.forum.replies}
                              </span>
                            </Link>

                            {topicReactions > 0 && (
                              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800/80 dark:text-primary/85 tabular-nums whitespace-nowrap">
                                <HeartHandshake className="size-3.5" />
                                <span>{topicReactions}</span>
                              </span>
                            )}
                          </div>

                          <span className="text-[11px] font-medium text-ink-light/55 dark:text-ink-dark/55 whitespace-nowrap tabular-nums">
                            {t.forum.lastPost}: {formatTopicDate(topic.lastPostAt)}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Pagination */}
              {searchHits.length > 0 && (
                <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-ink-light/70 dark:text-ink-dark/70">
                  <p className="tabular-nums">
                    {t.forum.showingTopics
                      .replace("{from}", String(fromIndex))
                      .replace("{to}", String(toIndex))
                      .replace("{total}", String(searchHits.length))}
                  </p>

                  {totalPages > 1 && (
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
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
            </>
          )}
          </PullToRefresh>
        </div>

        <ForumFavoritesSidebar />
      </main>

      {/* Mobile Floating + New Topic Button */}
      <button
        type="button"
        onClick={handleOpenNewTopic}
        aria-label={t.forum.newTopicButton}
        title={t.forum.newTopicButton}
        className={`sm:hidden fixed right-4 z-40 flex size-14 items-center justify-center rounded-2xl bg-primary hover:bg-primary-hover text-primary-foreground shadow-lg transition-transform active:scale-95 cursor-pointer ${
          user
            ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]"
            : "bottom-[max(1.25rem,env(safe-area-inset-bottom))]"
        }`}
      >
        <Plus className="size-6" />
      </button>

      {/* New Topic Modal */}
      <ResponsiveDialog
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        ariaLabelledBy="new-topic-modal-title"
        maxWidthClassName="sm:max-w-lg"
        surfaceClassName="border-primary/25"
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2
              id="new-topic-modal-title"
              className="text-lg font-bold text-ink-light dark:text-ink-dark"
            >
              {t.forum.modalTitle}
            </h2>
            <p className="text-xs text-ink-light/65 dark:text-ink-dark/65 mt-0.5">
              {t.forum.modalSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreateModalOpen(false)}
            aria-label={t.forum.cancel}
            className="inline-flex items-center justify-center rounded-xl size-11 sm:size-9 hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <X className="size-4" />
          </button>
        </div>

        {modalError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
          >
            {modalError}
          </div>
        )}

        <form onSubmit={handleCreateTopic} className="space-y-4">
          <div>
            <label
              htmlFor="new-topic-title"
              className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5"
            >
              {t.forum.fieldTitle}
            </label>
            <input
              id="new-topic-title"
              type="text"
              value={newTitle}
              maxLength={MAX_FORUM_TITLE_LENGTH + 20}
              onChange={(e) => {
                setNewTitle(e.target.value);
                if (modalError) setModalError("");
              }}
              placeholder={t.forum.fieldTitlePlaceholder}
              className="h-12 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="new-topic-language"
                className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5"
              >
                {t.forum.filterLanguageLabel}
              </label>
              <select
                id="new-topic-language"
                aria-label={t.forum.filterLanguageLabel}
                value={effectiveNewTopicLanguage}
                onChange={(e) => {
                  const nextLang = e.target.value;
                  setNewTopicLanguage(nextLang);
                  const matching = categories.filter(
                    (c) =>
                      (c.languageCode || "en").trim().toLowerCase() === nextLang
                  );
                  setNewCategoryId(matching[0]?.id ?? 0);
                  if (modalError) setModalError("");
                }}
                className="h-12 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
              >
                {forumLanguageOptions.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-topic-category"
                className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5"
              >
                {t.forum.fieldCategory}
              </label>
              <select
                id="new-topic-category"
                aria-label={t.forum.fieldCategory}
                value={effectiveNewCategoryId || ""}
                disabled={newTopicCategoryOptions.length === 0}
                onChange={(e) => {
                  setNewCategoryId(Number(e.target.value));
                  if (modalError) setModalError("");
                }}
                className="h-12 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60 disabled:opacity-55"
              >
                {newTopicCategoryOptions.length === 0 ? (
                  <option value="">{t.forum.noCategoriesForLanguage}</option>
                ) : (
                  newTopicCategoryOptions.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {locale === "sl" ? cat.nameSl : cat.nameEn}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* Topic Visibility Options */}
          <div>
            <span className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
              {t.forum.fieldVisibility}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setNewVisibility("public");
                  if (modalError) setModalError("");
                }}
                className={`flex min-h-12 items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  newVisibility === "public"
                    ? "border-primary bg-primary/12"
                    : "border-primary/20 bg-bg-light dark:bg-bg-dark hover:border-primary/50"
                }`}
              >
                <Globe className="size-4 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink-light dark:text-ink-dark">
                    {t.forum.visibilityPublic}
                  </p>
                  <p className="text-[11px] text-ink-light/65 dark:text-ink-dark/65 mt-0.5 leading-snug">
                    {t.forum.visibilityPublicDesc}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setNewVisibility("private")}
                className={`flex min-h-12 items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  newVisibility === "private"
                    ? "border-primary bg-primary/12"
                    : "border-primary/20 bg-bg-light dark:bg-bg-dark hover:border-primary/50"
                }`}
              >
                <Shield className="size-4 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink-light dark:text-ink-dark">
                    {t.forum.visibilityPrivate}
                  </p>
                  <p className="text-[11px] text-ink-light/65 dark:text-ink-dark/65 mt-0.5 leading-snug">
                    {t.forum.visibilityPrivateDesc}
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Mention-Style Allowed Nicknames & Groups Selector when Private */}
          {newVisibility === "private" && (
            <PrivateMembersPicker
              availableMembers={availableMembers}
              selectedNicknames={selectedNicknames}
              onChangeSelected={(next) => {
                setSelectedNicknames(next);
                if (modalError) setModalError("");
              }}
              availableGroups={userGroups}
              selectedGroupIds={selectedGroupIds}
              onChangeSelectedGroups={(next) => {
                setSelectedGroupIds(next);
                if (modalError) setModalError("");
              }}
              showManageGroupsLink
            />
          )}

          <div>
            <label className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
              {t.forum.fieldDescription}
            </label>
            <RichCommentEditor
              value={newDescription}
              onChange={(next) => {
                setNewDescription(next);
                if (modalError) setModalError("");
              }}
              candidates={mentionCandidates}
              mentionListLabel={t.forum.mentionListLabel}
              placeholder={t.forum.fieldDescriptionPlaceholder}
              minHeightClassName="min-h-[112px]"
              onUploadStateChange={setIsCreatingTopicUploading}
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
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-4 border border-primary/30 text-sm font-bold hover:bg-primary/10 cursor-pointer whitespace-nowrap"
            >
              {t.forum.cancel}
            </button>
            <button
              type="submit"
              disabled={isCreatingTopicUploading}
              className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-bold shadow-sm cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {t.forum.createTopicSubmit}
            </button>
          </div>
        </form>
      </ResponsiveDialog>

      {/* Edit Topic Metadata Modal */}
      {editingTopic && (
        <EditTopicModal
          topic={editingTopic}
          categories={categories}
          availableMembers={editMembers}
          availableGroups={userGroups}
          canModerate={canModerate}
          onClose={() => setEditingTopic(null)}
          onSave={handleSaveTopicMetadata}
        />
      )}

      {/* Delete Topic & All Posts Confirmation Modal */}
      {deletingTopic && (
        <DeleteTopicConfirmModal
          topic={deletingTopic}
          activePostCount={
            forumState.posts.filter(
              (p) => p.topicId === deletingTopic.id && !p.deletedAt
            ).length
          }
          onClose={() => setDeletingTopic(null)}
          onConfirm={handleConfirmDeleteTopic}
        />
      )}

      <Footer />
    </div>
  );
}

export default function ForumPage() {
  return (
    <SectionErrorBoundary>
      <Suspense fallback={<ForumTopicsSkeleton rows={TOPICS_PER_PAGE} />}>
        <ForumContent />
      </Suspense>
    </SectionErrorBoundary>
  );
}
