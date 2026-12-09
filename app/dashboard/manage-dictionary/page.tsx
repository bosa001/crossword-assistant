"use client";

import React, {
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { DeletedUserBadge } from "@/app/components/common/DeletedUserBadge";
import {
  ErrorRetryPanel,
  OperationProgressBar,
  SectionErrorBoundary,
} from "@/app/components/common/LoadingIndicators";
import { PullToRefresh } from "@/app/components/common/PullToRefresh";
import { TableResultsSkeleton } from "@/app/components/common/Skeletons";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { ManualDateInput } from "@/app/components/dashboard/ManualDateInput";
import { SubmissionUserFilter } from "@/app/components/dashboard/SubmissionUserFilter";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useGlobalLoading } from "@/lib/loading/LoadingContext";
import {
  computeProgressPercent,
  estimateBulkOperationMs,
} from "@/lib/loading/progress";
import {
  FREE_MONTHLY_SUBMISSION_LIMIT,
  applyBulkSubmissionStatus,
  buildDeletedUserLookup,
  countMonthlySubmissions,
  filterDictionarySubmissions,
  findDuplicateWord,
  formatSubmissionDateTooltip,
  getVisibleSubmissions,
  isAuthorDeleted,
  isDictionaryModerator,
  isEditorialChangeType,
  saveSubmissions,
  searchLiveApprovedWords,
} from "@/lib/dashboard/store";
import { useSubmissionsStore } from "@/lib/dashboard/useSubmissionsStore";
import { useManagedUsersStore } from "@/lib/dashboard/useManagedUsersStore";
import {
  filterWordsByDictionaryConfig,
  getActiveLanguages,
} from "@/lib/config/dictionaryConfig";
import { useDictionaryConfig } from "@/lib/config/useDictionaryConfig";
import { MOCK_WORDS } from "@/lib/mocks/data";
import {
  MAX_MEANING_LENGTH,
  MAX_WORD_LENGTH,
  sanitizeTextInput,
  validateDictionarySubmissionInput,
} from "@/lib/security/validation";
import type {
  DictionarySubmission,
  SubmissionStatus,
  SubmissionType,
  WordEntry,
  WordMeaning,
} from "@/lib/types/domain";

function ManageDictionaryContent() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const { startTask, updateTask, finishTask } = useGlobalLoading();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const dictConfig = useDictionaryConfig();
  const activeLanguages = useMemo(
    () => getActiveLanguages(dictConfig),
    [dictConfig]
  );

  const initialAddRequest = useMemo(() => {
    if (searchParams.get("action") !== "add") return null;
    const rawLang = searchParams.get("lang")?.trim().toLowerCase() || "";
    const resolvedLang = activeLanguages.some((l) => l.code === rawLang)
      ? rawLang
      : activeLanguages.some((l) => l.code === user?.defaultLanguageCode)
      ? user?.defaultLanguageCode || activeLanguages[0]?.code || "en"
      : activeLanguages[0]?.code || "en";
    return {
      word: sanitizeTextInput(searchParams.get("word") || "", {
        maxLength: MAX_WORD_LENGTH,
      }),
      lang: resolvedLang,
    };
  }, [searchParams, activeLanguages, user?.defaultLanguageCode]);

  const submissions = useSubmissionsStore();
  const [statusFilter, setStatusFilter] = useState<"all" | SubmissionStatus>(
    "pending"
  );
  const [typeFilter, setTypeFilter] = useState<"all" | SubmissionType>("all");
  const [langFilter, setLangFilter] = useState<string>("all");
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [submittedByQuery, setSubmittedByQuery] = useState<string>("");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [pageSize] = useState<number>(8);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const addRequestKey = initialAddRequest
    ? `${initialAddRequest.lang}:${initialAddRequest.word}`
    : null;
  const [handledAddKey, setHandledAddKey] = useState<string | null>(
    addRequestKey
  );
  const [formMode, setFormMode] = useState<
    "closed" | "add" | "edit" | "lookup" | "stage_change"
  >(() => (initialAddRequest ? "add" : "closed"));
  const [editorMode, setEditorMode] = useState<boolean>(false);
  const [lookupQuery, setLookupQuery] = useState<string>("");
  const [lookupLang, setLookupLang] = useState<string>("all");
  const [stagedChangeType, setStagedChangeType] = useState<
    "EDIT_WORD" | "DELETE_WORD" | "EDIT_MEANING" | "DELETE_MEANING"
  >("EDIT_WORD");
  const [stagedTargetWord, setStagedTargetWord] = useState<WordEntry | null>(
    null
  );
  const [stagedTargetMeaning, setStagedTargetMeaning] =
    useState<WordMeaning | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingType, setEditingType] = useState<SubmissionType>("WORD");
  const [formLang, setFormLang] = useState<string>(() =>
    initialAddRequest
      ? initialAddRequest.lang
      : user?.defaultLanguageCode || "en"
  );
  const [formWord, setFormWord] = useState<string>(
    () => initialAddRequest?.word ?? ""
  );
  const [formMeaning, setFormMeaning] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isBulkProcessing, setIsBulkProcessing] = useState<boolean>(false);
  const [bulkProgress, setBulkProgress] = useState<number>(0);
  const [bulkRemainingMs, setBulkRemainingMs] = useState<number>(0);
  const [bulkCount, setBulkCount] = useState<number>(0);
  const [bulkError, setBulkError] = useState<{
    message: string;
    nextStatus: "approved" | "declined";
  } | null>(null);
  const [isRefreshingList, setIsRefreshingList] = useState<boolean>(false);
  const bulkTimerRef = useRef<number | null>(null);
  const bulkIntervalRef = useRef<number | null>(null);
  const defaultLangRef = useRef<string>(user?.defaultLanguageCode || "en");

  useEffect(() => {
    defaultLangRef.current = user?.defaultLanguageCode || "en";
  }, [user?.defaultLanguageCode]);

  // Reset filters, forms, Editor Mode, and transient notices when leaving Manage Dictionary
  // (including Next.js <Activity> hide) so returning starts fresh.
  useLayoutEffect(() => {
    return () => {
      if (bulkTimerRef.current !== null) {
        window.clearTimeout(bulkTimerRef.current);
        bulkTimerRef.current = null;
      }
      if (bulkIntervalRef.current !== null) {
        window.clearInterval(bulkIntervalRef.current);
        bulkIntervalRef.current = null;
      }
      finishTask("manage-dict-bulk");
      finishTask("manage-dict-refresh");
      setStatusFilter("pending");
      setTypeFilter("all");
      setLangFilter("all");
      setSelectedUsers([]);
      setSubmittedByQuery("");
      setDateFrom("");
      setDateTo("");
      setPage(1);
      setSelectedIds([]);
      setHandledAddKey(null);
      setFormMode("closed");
      setEditorMode(false);
      setLookupQuery("");
      setLookupLang("all");
      setStagedChangeType("EDIT_WORD");
      setStagedTargetWord(null);
      setStagedTargetMeaning(null);
      setEditingId(null);
      setEditingType("WORD");
      setFormLang(defaultLangRef.current);
      setFormWord("");
      setFormMeaning("");
      setFormError(null);
      setNotice(null);
      setIsBulkProcessing(false);
      setBulkProgress(0);
      setBulkRemainingMs(0);
      setBulkCount(0);
      setBulkError(null);
      setIsRefreshingList(false);
    };
  }, [finishTask]);

  if (initialAddRequest && addRequestKey !== handledAddKey) {
    setHandledAddKey(addRequestKey);
    setFormMode("add");
    setEditingId(null);
    setFormLang(initialAddRequest.lang);
    setFormWord(initialAddRequest.word);
    setFormMeaning("");
    setFormError(null);
    setNotice(null);
  } else if (!initialAddRequest && handledAddKey !== null) {
    setHandledAddKey(null);
  }

  const canModerate = isDictionaryModerator(user);

  useEffect(() => {
    if (searchParams.get("action") === "add") {
      router.replace(pathname, { scroll: false });
    }
  }, [searchParams, router, pathname]);

  const monthlyUsed = useMemo(() => {
    if (!user) return 0;
    return countMonthlySubmissions(submissions, user.id, user.nickname);
  }, [submissions, user]);

  const isPaid = user?.planTier === "paid";
  const monthlyRemaining = isPaid
    ? Infinity
    : Math.max(0, FREE_MONTHLY_SUBMISSION_LIMIT - monthlyUsed);

  const managedUsers = useManagedUsersStore();
  const deletedLookup = useMemo(
    () => buildDeletedUserLookup(managedUsers),
    [managedUsers]
  );

  const visibleSubmissions = useMemo(() => {
    if (!user) return [];
    return getVisibleSubmissions(submissions, user);
  }, [submissions, user]);

  const submitterSuggestions = useMemo(() => {
    const names = new Set<string>();
    for (const item of visibleSubmissions) {
      if (item.submittedBy.trim()) names.add(item.submittedBy.trim());
    }
    if (canModerate) {
      for (const managed of managedUsers) {
        if (!managed.deletedAt && managed.nickname.trim()) {
          names.add(managed.nickname.trim());
        }
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [visibleSubmissions, canModerate, managedUsers]);

  const filteredSubmissions = useMemo(() => {
    return filterDictionarySubmissions(visibleSubmissions, {
      status: statusFilter,
      languageCode: langFilter,
      type: typeFilter,
      submittedByUsers: selectedUsers,
      submittedByQuery,
      dateFrom,
      dateTo,
    });
  }, [
    visibleSubmissions,
    statusFilter,
    langFilter,
    typeFilter,
    selectedUsers,
    submittedByQuery,
    dateFrom,
    dateTo,
  ]);

  const hasCustomFilters =
    statusFilter !== "pending" ||
    typeFilter !== "all" ||
    langFilter !== "all" ||
    selectedUsers.length > 0 ||
    submittedByQuery.trim() !== "" ||
    dateFrom.trim() !== "" ||
    dateTo.trim() !== "";

  const resetFilters = () => {
    setStatusFilter("pending");
    setTypeFilter("all");
    setLangFilter("all");
    setSelectedUsers([]);
    setSubmittedByQuery("");
    setDateFrom("");
    setDateTo("");
    setSelectedIds([]);
    setPage(1);
  };

  const totalResults = filteredSubmissions.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedSubmissions = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredSubmissions.slice(start, start + pageSize);
  }, [filteredSubmissions, safePage, pageSize]);

  const pendingPageIds = useMemo(
    () =>
      canModerate
        ? pagedSubmissions
            .filter((item) => item.status === "pending")
            .map((item) => item.id)
        : [],
    [canModerate, pagedSubmissions]
  );

  const activeSelectedIds = useMemo(() => {
    const visiblePending = new Set(pendingPageIds);
    return selectedIds.filter((id) => visiblePending.has(id));
  }, [selectedIds, pendingPageIds]);

  const allPendingPageSelected =
    pendingPageIds.length > 0 &&
    pendingPageIds.every((id) => activeSelectedIds.includes(id));

  const duplicateMatch = useMemo(() => {
    if (formMode !== "add") return null;
    const baseWords = filterWordsByDictionaryConfig(MOCK_WORDS, dictConfig);
    return findDuplicateWord(
      baseWords,
      submissions,
      dictConfig.languages,
      formWord,
      formLang
    );
  }, [formMode, submissions, dictConfig, formWord, formLang]);

  const liveLookupResults = useMemo(() => {
    if (formMode !== "lookup" || !canModerate || !editorMode) return [];
    const baseWords = filterWordsByDictionaryConfig(MOCK_WORDS, dictConfig);
    return searchLiveApprovedWords(
      baseWords,
      submissions,
      lookupQuery,
      lookupLang
    ).slice(0, 20);
  }, [
    formMode,
    canModerate,
    editorMode,
    dictConfig,
    submissions,
    lookupQuery,
    lookupLang,
  ]);

  const persistSubmissions = (next: DictionarySubmission[]) => {
    saveSubmissions(next);
  };

  const handleToggleEditorMode = () => {
    if (!canModerate) return;
    setEditorMode((prev) => {
      const next = !prev;
      if (!next && (formMode === "lookup" || formMode === "stage_change")) {
        setFormMode("closed");
        setStagedTargetWord(null);
        setStagedTargetMeaning(null);
        setFormError(null);
      }
      return next;
    });
  };

  const openAddForm = () => {
    const preferredCode = user?.defaultLanguageCode;
    const fallbackCode = activeLanguages.some((l) => l.code === preferredCode)
      ? preferredCode || activeLanguages[0]?.code || "en"
      : activeLanguages[0]?.code || "en";
    setFormMode("add");
    setEditingId(null);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setFormLang(fallbackCode);
    setFormWord("");
    setFormMeaning("");
    setFormError(null);
    setNotice(null);
  };

  const openLookupPanel = () => {
    if (!canModerate) return;
    setEditorMode(true);
    setFormMode("lookup");
    setEditingId(null);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setFormError(null);
    setNotice(null);
  };

  const openStagedChange = (
    changeType: "EDIT_WORD" | "DELETE_WORD" | "EDIT_MEANING" | "DELETE_MEANING",
    targetWord: WordEntry,
    targetMeaning?: WordMeaning
  ) => {
    if (!canModerate) return;
    setFormMode("stage_change");
    setStagedChangeType(changeType);
    setStagedTargetWord(targetWord);
    setStagedTargetMeaning(targetMeaning ?? null);
    setFormLang(targetWord.languageCode);
    setFormWord(targetWord.word);
    setFormMeaning(
      targetMeaning?.meaning ?? targetWord.meanings[0]?.meaning ?? ""
    );
    setFormError(null);
    setNotice(null);
  };

  const openEditForm = (item: DictionarySubmission) => {
    setFormMode("edit");
    setEditingId(item.id);
    setEditingType(item.type);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setFormLang(item.languageCode);
    setFormWord(item.word);
    setFormMeaning(item.meaning);
    setFormError(null);
    setNotice(null);
  };

  const closeForm = () => {
    setFormMode("closed");
    setEditingId(null);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setFormError(null);
  };

  const handleStageEditorialChange = (targetStatus: "pending" | "approved") => {
    if (!user || !canModerate || !editorMode || !stagedTargetWord) return;

    if (
      stagedChangeType === "EDIT_WORD" ||
      stagedChangeType === "EDIT_MEANING"
    ) {
      const validation = validateDictionarySubmissionInput(
        {
          word:
            stagedChangeType === "EDIT_WORD" ? formWord : stagedTargetWord.word,
          meaning:
            stagedChangeType === "EDIT_MEANING"
              ? formMeaning
              : stagedTargetWord.meanings[0]?.meaning || "—",
          languageCode: stagedTargetWord.languageCode,
        },
        "manage-dictionary-editorial"
      );
      if (!validation.ok) {
        if (validation.errorCode === "unsafe_input") {
          setFormError(t.dashboard.manageDictionary.validationUnsafeInput);
        } else if (validation.errorCode === "too_long") {
          setFormError(t.dashboard.manageDictionary.validationTooLong);
        } else {
          setFormError(t.dashboard.manageDictionary.validationRequired);
        }
        return;
      }

      if (stagedChangeType === "EDIT_WORD") {
        if (validation.value.word === stagedTargetWord.word.trim()) {
          setFormError(t.dashboard.manageDictionary.validationNoChange);
          return;
        }
      } else if (stagedTargetMeaning) {
        if (validation.value.meaning === stagedTargetMeaning.meaning.trim()) {
          setFormError(t.dashboard.manageDictionary.validationNoChange);
          return;
        }
      }

      const nextId =
        submissions.reduce((max, s) => Math.max(max, s.id), 1000) + 1;
      const newEntry: DictionarySubmission = {
        id: nextId,
        type: stagedChangeType,
        word:
          stagedChangeType === "EDIT_WORD"
            ? validation.value.word
            : stagedTargetWord.word,
        languageCode: stagedTargetWord.languageCode,
        meaning:
          stagedChangeType === "EDIT_MEANING"
            ? validation.value.meaning
            : stagedTargetWord.meanings[0]?.meaning || "",
        status: targetStatus,
        submittedBy: user.nickname,
        submittedById: user.id,
        createdAt: new Date().toISOString(),
        existingWordId: stagedTargetWord.id,
        targetMeaningId:
          stagedChangeType === "EDIT_MEANING"
            ? stagedTargetMeaning?.id
            : undefined,
        previousWord: stagedTargetWord.word,
        previousMeaning: stagedTargetMeaning?.meaning,
      };
      persistSubmissions([newEntry, ...submissions]);
      setNotice(
        targetStatus === "approved"
          ? t.dashboard.manageDictionary.successApplied
          : t.dashboard.manageDictionary.successCreated
      );
      setPage(1);
      closeForm();
      return;
    }

    // DELETE_WORD or DELETE_MEANING
    const nextId =
      submissions.reduce((max, s) => Math.max(max, s.id), 1000) + 1;
    const targetMeaningText =
      stagedChangeType === "DELETE_MEANING"
        ? stagedTargetMeaning?.meaning ?? ""
        : stagedTargetWord.meanings[0]?.meaning ?? "";

    const deleteEntry: DictionarySubmission = {
      id: nextId,
      type: stagedChangeType,
      word: stagedTargetWord.word,
      languageCode: stagedTargetWord.languageCode,
      meaning: targetMeaningText,
      status: targetStatus,
      submittedBy: user.nickname,
      submittedById: user.id,
      createdAt: new Date().toISOString(),
      existingWordId: stagedTargetWord.id,
      targetMeaningId:
        stagedChangeType === "DELETE_MEANING"
          ? stagedTargetMeaning?.id
          : undefined,
      previousWord: stagedTargetWord.word,
      previousMeaning:
        stagedChangeType === "DELETE_MEANING"
          ? stagedTargetMeaning?.meaning
          : undefined,
    };

    persistSubmissions([deleteEntry, ...submissions]);
    setNotice(
      targetStatus === "approved"
        ? t.dashboard.manageDictionary.successApplied
        : t.dashboard.manageDictionary.successCreated
    );
    setPage(1);
    closeForm();
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const existingEditingItem =
      formMode === "edit" && editingId !== null
        ? submissions.find((s) => s.id === editingId)
        : undefined;

    const effectiveWord =
      formMode === "edit" && existingEditingItem?.type === "EDIT_MEANING"
        ? existingEditingItem.word
        : formWord;
    const effectiveMeaning =
      formMode === "edit" && existingEditingItem?.type === "EDIT_WORD"
        ? existingEditingItem.meaning || "—"
        : formMeaning;

    const validation = validateDictionarySubmissionInput(
      {
        word: effectiveWord,
        meaning: effectiveMeaning,
        languageCode: formLang,
      },
      "manage-dictionary"
    );
    if (!validation.ok) {
      if (validation.errorCode === "unsafe_input") {
        setFormError(t.dashboard.manageDictionary.validationUnsafeInput);
      } else if (validation.errorCode === "too_long") {
        setFormError(t.dashboard.manageDictionary.validationTooLong);
      } else {
        setFormError(t.dashboard.manageDictionary.validationRequired);
      }
      return;
    }

    const cleanWord = validation.value.word;
    const cleanMeaning = validation.value.meaning;
    const cleanLang = validation.value.languageCode;

    if (formMode === "add") {
      if (monthlyRemaining !== Infinity && monthlyRemaining <= 0) {
        setFormError(t.dashboard.manageDictionary.quotaReached);
        return;
      }

      const nextId =
        submissions.reduce((max, s) => Math.max(max, s.id), 1000) + 1;
      const newEntry: DictionarySubmission = {
        id: nextId,
        type: duplicateMatch ? "MEANING" : "WORD",
        word: duplicateMatch ? duplicateMatch.word : cleanWord,
        languageCode: cleanLang,
        meaning: cleanMeaning,
        status: "pending",
        submittedBy: user.nickname,
        submittedById: user.id,
        createdAt: new Date().toISOString(),
        existingWordId: duplicateMatch?.existingWordId,
      };
      persistSubmissions([newEntry, ...submissions]);
      setNotice(t.dashboard.manageDictionary.successCreated);
      setPage(1);
      closeForm();
      return;
    }

    if (formMode === "edit" && editingId !== null) {
      const updated = submissions.map((item) =>
        item.id === editingId
          ? {
              ...item,
              languageCode: isEditorialChangeType(item.type)
                ? item.languageCode
                : cleanLang,
              word: item.type === "EDIT_MEANING" ? item.word : cleanWord,
              meaning: item.type === "EDIT_WORD" ? item.meaning : cleanMeaning,
            }
          : item
      );
      persistSubmissions(updated);
      setNotice(t.dashboard.manageDictionary.successUpdated);
      closeForm();
    }
  };

  const handleStatusChange = (id: number, status: SubmissionStatus) => {
    const updated = submissions.map((item) =>
      item.id === id ? { ...item, status } : item
    );
    persistSubmissions(updated);
    setSelectedIds((prev) => prev.filter((itemId) => itemId !== id));
  };

  const handleToggleRowSelection = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllPage = () => {
    if (allPendingPageSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pendingPageIds);
    }
  };

  const handleBulkStatus = (nextStatus: "approved" | "declined") => {
    if (!canModerate || activeSelectedIds.length === 0 || isBulkProcessing) return;

    const targetIds = [...activeSelectedIds];
    const estimatedMs = estimateBulkOperationMs(targetIds.length);
    const label = t.loading.processingBulk.replace(
      "{count}",
      String(targetIds.length)
    );

    setBulkError(null);
    setBulkCount(targetIds.length);
    setIsBulkProcessing(true);
    setBulkProgress(12);
    setBulkRemainingMs(estimatedMs);
    startTask("manage-dict-bulk", label, estimatedMs);

    if (bulkTimerRef.current !== null) window.clearTimeout(bulkTimerRef.current);
    if (bulkIntervalRef.current !== null) window.clearInterval(bulkIntervalRef.current);

    let elapsed = 0;
    bulkIntervalRef.current = window.setInterval(() => {
      elapsed += 60;
      const pct = computeProgressPercent(elapsed, estimatedMs);
      setBulkProgress(pct);
      setBulkRemainingMs(Math.max(0, estimatedMs - elapsed));
      updateTask("manage-dict-bulk", pct, label);
    }, 60);

    bulkTimerRef.current = window.setTimeout(() => {
      if (bulkIntervalRef.current !== null) {
        window.clearInterval(bulkIntervalRef.current);
        bulkIntervalRef.current = null;
      }
      try {
        const result = applyBulkSubmissionStatus(
          submissions,
          targetIds,
          nextStatus
        );
        setIsBulkProcessing(false);
        setBulkProgress(100);
        setBulkRemainingMs(0);
        finishTask("manage-dict-bulk");
        if (result.updatedCount === 0) return;
        persistSubmissions(result.submissions);
        setSelectedIds([]);
        const template =
          nextStatus === "approved"
            ? t.dashboard.manageDictionary.bulkApprovedNotice
            : t.dashboard.manageDictionary.bulkDeclinedNotice;
        setNotice(template.replace("{count}", String(result.updatedCount)));
      } catch {
        setIsBulkProcessing(false);
        setBulkProgress(0);
        setBulkRemainingMs(0);
        finishTask("manage-dict-bulk");
        setBulkError({
          message: t.loading.searchLoadError,
          nextStatus,
        });
      }
    }, estimatedMs);
  };

  const handleDelete = (id: number) => {
    const updated = submissions.filter((item) => item.id !== id);
    persistSubmissions(updated);
    setSelectedIds((prev) => prev.filter((itemId) => itemId !== id));
  };

  const statusBadgeClass = (status: SubmissionStatus): string => {
    switch (status) {
      case "approved":
        return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25";
      case "declined":
        return "bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/25";
      case "pending":
        return "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25";
    }
  };

  const statusLabel = (status: SubmissionStatus): string => {
    switch (status) {
      case "approved":
        return t.dashboard.manageDictionary.statusApproved;
      case "declined":
        return t.dashboard.manageDictionary.statusDeclined;
      case "pending":
        return t.dashboard.manageDictionary.statusPending;
    }
  };

  const submissionTypeLabel = (type: SubmissionType): string => {
    switch (type) {
      case "WORD":
        return t.dashboard.manageDictionary.typeWord;
      case "MEANING":
        return t.dashboard.manageDictionary.typeMeaning;
      case "EDIT_WORD":
        return t.dashboard.manageDictionary.typeEditWord;
      case "DELETE_WORD":
        return t.dashboard.manageDictionary.typeDeleteWord;
      case "EDIT_MEANING":
        return t.dashboard.manageDictionary.typeEditMeaning;
      case "DELETE_MEANING":
        return t.dashboard.manageDictionary.typeDeleteMeaning;
    }
  };

  const submissionTypeTextClass = (type: SubmissionType): string => {
    switch (type) {
      case "DELETE_WORD":
      case "DELETE_MEANING":
        return "text-red-700 dark:text-red-300";
      case "EDIT_WORD":
      case "EDIT_MEANING":
        return "text-sky-700 dark:text-sky-300";
      default:
        return "text-amber-700 dark:text-primary";
    }
  };

  const fromIdx = totalResults === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const toIdx = Math.min(safePage * pageSize, totalResults);

  if (!user) return null;

  const handlePullRefresh = async () => {
    if (typeof window !== "undefined" && !window.navigator.onLine) {
      throw new Error(t.loading.offlineRefreshError);
    }
    setIsRefreshingList(true);
    startTask("manage-dict-refresh", t.loading.refreshing, 350);
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 320));
    } finally {
      setIsRefreshingList(false);
      finishTask("manage-dict-refresh");
    }
  };

  return (
    <PullToRefresh onRefresh={handlePullRefresh}>
      <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {formMode === "add"
              ? t.dashboard.manageDictionary.addTitle
              : formMode === "edit"
              ? t.dashboard.manageDictionary.editTitle
              : formMode === "lookup"
              ? t.dashboard.manageDictionary.lookupTitle
              : formMode === "stage_change"
              ? stagedChangeType === "EDIT_WORD"
                ? t.dashboard.manageDictionary.editWordTitle
                : stagedChangeType === "EDIT_MEANING"
                ? t.dashboard.manageDictionary.editMeaningTitle
                : stagedChangeType === "DELETE_WORD"
                ? t.dashboard.manageDictionary.deleteWordTitle
                : t.dashboard.manageDictionary.deleteMeaningTitle
              : t.dashboard.manageDictionary.title}
          </h1>
          <p className="mt-1 text-sm text-ink-light/70 dark:text-ink-dark/70">
            {formMode === "add"
              ? t.dashboard.manageDictionary.addSubtitle
              : formMode === "lookup"
              ? t.dashboard.manageDictionary.lookupSubtitle
              : t.dashboard.manageDictionary.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <div className="rounded-xl border border-primary/25 bg-surface-light dark:bg-surface-dark px-3.5 py-2 text-xs font-medium tabular-nums">
            <span className="text-ink-light/65 dark:text-ink-dark/65">
              {t.dashboard.manageDictionary.monthlyQuota}:{" "}
            </span>
            <strong className="text-amber-700 dark:text-primary">
              {monthlyRemaining === Infinity
                ? t.dashboard.manageDictionary.unlimited
                : `${monthlyRemaining} / ${FREE_MONTHLY_SUBMISSION_LIMIT}`}
            </strong>
          </div>

          {canModerate && (
            <button
              type="button"
              onClick={handleToggleEditorMode}
              aria-pressed={editorMode}
              className={`inline-flex h-12 sm:h-11 items-center gap-2 rounded-xl border px-4 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                editorMode
                  ? "border-primary bg-primary/15 text-amber-900 dark:text-primary"
                  : "border-primary/25 bg-surface-light dark:bg-surface-dark text-ink-light/80 dark:text-ink-dark/80 hover:border-primary"
              }`}
            >
              <ShieldCheck className="size-4 shrink-0" />
              <span>{t.dashboard.manageDictionary.editorModeLabel}</span>
            </button>
          )}

          {canModerate && editorMode && formMode === "closed" && (
            <button
              type="button"
              onClick={openLookupPanel}
              className="inline-flex h-12 sm:h-11 items-center gap-2 rounded-xl border border-primary/40 bg-surface-light dark:bg-surface-dark hover:border-primary hover:bg-primary/10 px-4 text-xs sm:text-sm font-bold text-amber-800 dark:text-primary transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Pencil className="size-4 shrink-0" />
              <span>{t.dashboard.manageDictionary.editorModeAction}</span>
            </button>
          )}

          {formMode === "closed" && (
            <button
              type="button"
              onClick={openAddForm}
              disabled={monthlyRemaining !== Infinity && monthlyRemaining <= 0}
              className="inline-flex h-12 sm:h-11 items-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="size-4" />
              <span>{t.dashboard.manageDictionary.addSubmission}</span>
            </button>
          )}
        </div>
      </div>

      {canModerate && editorMode && formMode === "closed" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/8 px-4 py-2.5 text-xs sm:text-sm text-ink-light/85 dark:text-ink-dark/85">
          <span className="font-medium">
            {t.dashboard.manageDictionary.editorModeOnHint}
          </span>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-300">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="inline-flex size-12 sm:size-auto items-center justify-center opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {monthlyRemaining !== Infinity && monthlyRemaining <= 0 && formMode === "closed" && (
        <div className="rounded-xl border border-primary/40 bg-primary/12 px-4 py-3 text-xs sm:text-sm font-medium text-ink-light dark:text-ink-dark">
          {t.dashboard.manageDictionary.quotaReached}
        </div>
      )}

      {/* Lookup Existing Approved Dictionary Panel (Editor Mode) */}
      {formMode === "lookup" ? (
        <div className="space-y-4 max-w-4xl">
          <div className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/45 dark:text-ink-dark/45" />
                <input
                  type="text"
                  autoFocus
                  value={lookupQuery}
                  onChange={(e) => setLookupQuery(e.target.value)}
                  placeholder={t.dashboard.manageDictionary.lookupPlaceholder}
                  aria-label={t.dashboard.manageDictionary.lookupPlaceholder}
                  className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>

              <select
                aria-label={t.dashboard.manageDictionary.filterLangLabel}
                value={lookupLang}
                onChange={(e) => setLookupLang(e.target.value)}
                className="h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60 sm:w-48 shrink-0"
              >
                <option value="all">
                  {t.dashboard.manageDictionary.filterLangAll}
                </option>
                {activeLanguages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name} ({lang.code.toUpperCase()})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={closeForm}
                className="inline-flex h-12 sm:h-11 items-center justify-center rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap shrink-0"
              >
                {t.dashboard.manageDictionary.cancel}
              </button>
            </div>

            {!lookupQuery.trim() ? (
              <div className="rounded-xl border border-dashed border-primary/25 px-4 py-8 text-center text-sm text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.manageDictionary.lookupMinChars}
              </div>
            ) : liveLookupResults.length === 0 ? (
              <div className="rounded-xl border border-dashed border-primary/25 px-4 py-8 text-center text-sm text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.manageDictionary.lookupEmpty}
              </div>
            ) : (
              <div className="divide-y divide-primary/15 border border-primary/20 rounded-xl overflow-hidden bg-bg-light/40 dark:bg-bg-dark/40">
                {liveLookupResults.map((entry) => (
                  <div key={`${entry.id}-${entry.languageCode}`} className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5 text-sm min-w-0">
                        <span className="text-base font-bold text-ink-light dark:text-ink-dark">
                          {entry.word}
                        </span>
                        <span aria-hidden="true" className="text-ink-light/30 dark:text-ink-dark/30">
                          ·
                        </span>
                        <span className="font-mono text-xs uppercase text-ink-light/70 dark:text-ink-dark/70">
                          {entry.languageCode}
                        </span>
                        <span aria-hidden="true" className="text-ink-light/30 dark:text-ink-dark/30">
                          ·
                        </span>
                        <span className="text-xs text-ink-light/65 dark:text-ink-dark/65 tabular-nums">
                          {t.dashboard.manageDictionary.lookupMeaningsCount.replace(
                            "{count}",
                            String(entry.meanings.length)
                          )}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openStagedChange("EDIT_WORD", entry)}
                          className="inline-flex h-11 sm:h-8 items-center gap-1.5 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-3 text-xs font-bold text-amber-800 dark:text-primary hover:border-primary cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="size-3.5" />
                          <span>{t.dashboard.manageDictionary.renameWordAction}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openStagedChange("DELETE_WORD", entry)}
                          className="inline-flex h-11 sm:h-8 items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/8 px-3 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-500/15 cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="size-3.5" />
                          <span>{t.dashboard.manageDictionary.deleteWordAction}</span>
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-primary/10 border-t border-primary/12 pt-2">
                      {entry.meanings.map((meaningObj, idx) => (
                        <div
                          key={meaningObj.id}
                          className="py-2.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <p className="text-sm text-ink-light/85 dark:text-ink-dark/85 leading-relaxed min-w-0">
                            <span className="font-mono text-xs text-ink-light/50 dark:text-ink-dark/50 mr-2 tabular-nums">
                              {idx + 1}.
                            </span>
                            {meaningObj.meaning}
                          </p>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                openStagedChange(
                                  "EDIT_MEANING",
                                  entry,
                                  meaningObj
                                )
                              }
                              className="inline-flex h-10 sm:h-7 items-center gap-1 rounded-lg border border-primary/20 px-2.5 text-xs font-semibold text-ink-light/80 dark:text-ink-dark/80 hover:border-primary hover:text-amber-800 dark:hover:text-primary cursor-pointer whitespace-nowrap"
                            >
                              <Pencil className="size-3" />
                              <span>
                                {t.dashboard.manageDictionary.modifyMeaningAction}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openStagedChange(
                                  "DELETE_MEANING",
                                  entry,
                                  meaningObj
                                )
                              }
                              className="inline-flex h-10 sm:h-7 items-center gap-1 rounded-lg border border-red-500/25 px-2.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/12 cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 className="size-3" />
                              <span>
                                {t.dashboard.manageDictionary.deleteMeaningAction}
                              </span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : formMode === "stage_change" && stagedTargetWord ? (
        <div className="space-y-4 max-w-3xl">
          <div className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {formError}
              </div>
            )}

            {/* Copied Target Snapshot */}
            <div className="rounded-xl border border-primary/20 bg-bg-light/70 dark:bg-bg-dark/60 p-4 space-y-1.5 text-sm">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-light/65 dark:text-ink-dark/65">
                <span className="font-semibold">
                  {t.dashboard.manageDictionary.originalLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono uppercase">
                  {stagedTargetWord.languageCode}
                </span>
              </div>
              <p className="font-bold text-ink-light dark:text-ink-dark">
                {stagedTargetWord.word}
              </p>
              {stagedTargetMeaning && (
                <p className="text-ink-light/80 dark:text-ink-dark/80 leading-relaxed">
                  {stagedTargetMeaning.meaning}
                </p>
              )}
              {stagedChangeType === "DELETE_WORD" && (
                <p className="text-xs text-red-700 dark:text-red-300 pt-1">
                  {t.dashboard.manageDictionary.deleteTargetAllMeanings} (
                  {stagedTargetWord.meanings.length})
                </p>
              )}
            </div>

            {stagedChangeType === "DELETE_MEANING" &&
              stagedTargetWord.meanings.length <= 1 && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/12 px-4 py-3 text-xs font-medium text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                  <span>
                    {t.dashboard.manageDictionary.lastMeaningDeleteWarning}
                  </span>
                </div>
              )}

            {stagedChangeType === "EDIT_WORD" && (
              <div>
                <label
                  htmlFor="stage-word"
                  className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.manageDictionary.fieldWord}
                </label>
                <input
                  id="stage-word"
                  type="text"
                  maxLength={MAX_WORD_LENGTH + 20}
                  value={formWord}
                  onChange={(e) => {
                    setFormWord(e.target.value);
                    setFormError(null);
                  }}
                  placeholder={t.dashboard.manageDictionary.fieldWordPlaceholder}
                  className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>
            )}

            {stagedChangeType === "EDIT_MEANING" && (
              <div>
                <label
                  htmlFor="stage-meaning"
                  className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.manageDictionary.fieldMeaning}
                </label>
                <textarea
                  id="stage-meaning"
                  rows={4}
                  maxLength={MAX_MEANING_LENGTH + 50}
                  value={formMeaning}
                  onChange={(e) => {
                    setFormMeaning(e.target.value);
                    setFormError(null);
                  }}
                  placeholder={
                    t.dashboard.manageDictionary.fieldMeaningPlaceholder
                  }
                  className="w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>
            )}

            {(stagedChangeType === "DELETE_WORD" ||
              stagedChangeType === "DELETE_MEANING") && (
              <p className="text-xs text-ink-light/70 dark:text-ink-dark/70">
                {t.dashboard.manageDictionary.deleteConfirmPrompt}
              </p>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={openLookupPanel}
                className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap"
              >
                {t.dashboard.manageDictionary.cancel}
              </button>
              <button
                type="button"
                onClick={() => handleStageEditorialChange("pending")}
                className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-primary/40 bg-surface-light dark:bg-surface-dark hover:bg-primary/10 px-4 text-sm font-bold text-amber-800 dark:text-primary cursor-pointer whitespace-nowrap"
              >
                <span>{t.dashboard.manageDictionary.queuePendingAction}</span>
              </button>
              <button
                type="button"
                onClick={() => handleStageEditorialChange("approved")}
                className={`inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold shadow-sm cursor-pointer whitespace-nowrap ${
                  stagedChangeType === "DELETE_WORD" ||
                  stagedChangeType === "DELETE_MEANING"
                    ? "bg-red-600 hover:bg-red-700 text-white"
                    : "bg-primary hover:bg-primary-hover text-primary-foreground"
                }`}
              >
                <Check className="size-4" />
                <span>
                  {stagedChangeType === "DELETE_WORD"
                    ? t.dashboard.manageDictionary.confirmDeleteWordAction
                    : stagedChangeType === "DELETE_MEANING"
                    ? t.dashboard.manageDictionary.confirmDeleteMeaningAction
                    : t.dashboard.manageDictionary.approveApplyNowAction}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : formMode === "add" || formMode === "edit" ? (
        <div className="space-y-4 max-w-3xl">
          <form
            onSubmit={handleFormSubmit}
            className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm space-y-4"
          >
            {monthlyRemaining !== Infinity &&
              monthlyRemaining <= 0 &&
              formMode === "add" && (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-500/35 bg-amber-500/12 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200"
                >
                  {t.dashboard.manageDictionary.quotaReached}
                </div>
              )}

            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {formError}
              </div>
            )}

            <div>
              <label
                htmlFor="sub-lang"
                className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
              >
                {t.dashboard.manageDictionary.fieldLanguage}
              </label>
              <select
                id="sub-lang"
                value={formLang}
                disabled={
                  formMode === "edit" && isEditorialChangeType(editingType)
                }
                onChange={(e) => setFormLang(e.target.value)}
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/35 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary/60 disabled:opacity-60"
              >
                {activeLanguages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name} ({lang.code.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>

            {!(formMode === "edit" && editingType === "EDIT_MEANING") && (
              <div>
                <label
                  htmlFor="sub-word"
                  className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.manageDictionary.fieldWord}
                </label>
                <input
                  id="sub-word"
                  type="text"
                  maxLength={MAX_WORD_LENGTH + 20}
                  value={formWord}
                  onChange={(e) => setFormWord(e.target.value)}
                  placeholder={t.dashboard.manageDictionary.fieldWordPlaceholder}
                  className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>
            )}

            {!(formMode === "edit" && editingType === "EDIT_WORD") && (
              <div>
                <label
                  htmlFor="sub-meaning"
                  className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.manageDictionary.fieldMeaning}
                </label>
                <textarea
                  id="sub-meaning"
                  rows={4}
                  maxLength={MAX_MEANING_LENGTH + 50}
                  value={formMeaning}
                  onChange={(e) => setFormMeaning(e.target.value)}
                  placeholder={
                    t.dashboard.manageDictionary.fieldMeaningPlaceholder
                  }
                  className="w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={closeForm}
                className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer"
              >
                {t.dashboard.manageDictionary.cancel}
              </button>
              <button
                type="submit"
                disabled={
                  formMode === "add" &&
                  monthlyRemaining !== Infinity &&
                  monthlyRemaining <= 0
                }
                className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Check className="size-4" />
                <span>
                  {formMode === "edit"
                    ? t.dashboard.manageDictionary.saveChanges
                    : duplicateMatch
                    ? t.dashboard.manageDictionary.submitMeaningOnly
                    : t.dashboard.manageDictionary.submitEntry}
                </span>
              </button>
            </div>
          </form>

          {/* Duplicate Entry Found Warning + Existing Entry Preview */}
          {duplicateMatch && (
            <div className="space-y-3">
              <div className="flex items-start gap-3 rounded-2xl border border-red-500/35 bg-red-500/10 p-4">
                <AlertTriangle className="size-5 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-red-700 dark:text-red-300">
                    {t.dashboard.manageDictionary.duplicateTitle}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-red-700/85 dark:text-red-300/85">
                    {t.dashboard.manageDictionary.duplicateDesc.replace(
                      "{word}",
                      duplicateMatch.word
                    )}
                  </p>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-primary/25 bg-surface-light dark:bg-surface-dark shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider">
                      <th className="px-5 py-3 w-1/4">{t.searchPage.tableWord}</th>
                      <th className="px-4 py-3 w-24">{t.searchPage.tableFreq}</th>
                      <th className="px-5 py-3">{t.searchPage.tableMeaning}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="px-5 py-4 align-top font-bold text-ink-light dark:text-ink-dark">
                        {duplicateMatch.word}
                      </td>
                      <td className="px-4 py-4 align-top">
                        <span className="inline-flex rounded-md bg-primary/20 px-2.5 py-1 text-xs font-bold text-amber-900 dark:text-primary">
                          {duplicateMatch.frequencyTier === "high"
                            ? t.freqBadge.high
                            : duplicateMatch.frequencyTier === "med"
                            ? t.freqBadge.med
                            : t.freqBadge.low}
                        </span>
                      </td>
                      <td className="px-5 py-4 align-top space-y-2">
                        {duplicateMatch.meanings.map((m, idx) => (
                          <p
                            key={idx}
                            className={`text-sm text-ink-light/85 dark:text-ink-dark/85 ${
                              idx > 0 ? "pt-2 border-t border-primary/15" : ""
                            }`}
                          >
                            {m}
                          </p>
                        ))}
                      </td>
                    </tr>
                  </tbody>
                </table>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Filters */}
          <div className="rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-3.5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark p-1">
                {(["all", "pending", "approved", "declined"] as const).map(
                  (status) => {
                    const label =
                      status === "all"
                        ? t.dashboard.manageDictionary.filterStatusAll
                        : statusLabel(status);
                    const active = statusFilter === status;
                    return (
                      <button
                        key={status}
                        type="button"
                        onClick={() => {
                          setStatusFilter(status);
                          setSelectedIds([]);
                          setPage(1);
                        }}
                        className={`inline-flex items-center rounded-lg min-h-12 sm:min-h-0 px-3.5 py-2 sm:px-3 sm:py-1.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? "bg-primary text-primary-foreground"
                            : "text-ink-light/70 dark:text-ink-dark/70 hover:text-ink-light dark:hover:text-ink-dark"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  }
                )}
              </div>

              {hasCustomFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-12 sm:h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 text-xs font-bold text-ink-light/80 dark:text-ink-dark/80 hover:border-primary hover:text-ink-light dark:hover:text-ink-dark transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="size-3.5" />
                  <span>{t.dashboard.manageDictionary.resetFilters}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-start">
              {/* Filter by Type */}
              <div className="lg:col-span-3 space-y-1">
                <label
                  htmlFor="filter-type"
                  className="block text-[11px] font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65"
                >
                  {t.dashboard.manageDictionary.filterTypeLabel}
                </label>
                <select
                  id="filter-type"
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value as "all" | SubmissionType);
                    setSelectedIds([]);
                    setPage(1);
                  }}
                  className="h-12 sm:h-10 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 text-xs font-bold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                >
                  <option value="all">
                    {t.dashboard.manageDictionary.filterTypeAll}
                  </option>
                  <option value="WORD">
                    {t.dashboard.manageDictionary.typeWord}
                  </option>
                  <option value="MEANING">
                    {t.dashboard.manageDictionary.typeMeaning}
                  </option>
                  <option value="EDIT_WORD">
                    {t.dashboard.manageDictionary.typeEditWord}
                  </option>
                  <option value="DELETE_WORD">
                    {t.dashboard.manageDictionary.typeDeleteWord}
                  </option>
                  <option value="EDIT_MEANING">
                    {t.dashboard.manageDictionary.typeEditMeaning}
                  </option>
                  <option value="DELETE_MEANING">
                    {t.dashboard.manageDictionary.typeDeleteMeaning}
                  </option>
                </select>
              </div>

              {/* Filter by Language */}
              <div className="lg:col-span-3 space-y-1">
                <label
                  htmlFor="filter-lang"
                  className="block text-[11px] font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65"
                >
                  {t.dashboard.manageDictionary.filterLangLabel}
                </label>
                <select
                  id="filter-lang"
                  value={langFilter}
                  onChange={(e) => {
                    setLangFilter(e.target.value);
                    setSelectedIds([]);
                    setPage(1);
                  }}
                  className="h-12 sm:h-10 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 text-xs font-bold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                >
                  <option value="all">
                    {t.dashboard.manageDictionary.filterLangAll}
                  </option>
                  {activeLanguages.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.name} ({lang.code.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>

              {/* Filter by Submitting User (@mention / group-picker style) */}
              <div className="sm:col-span-2 lg:col-span-6">
                <SubmissionUserFilter
                  id="filter-user"
                  label={t.dashboard.manageDictionary.filterUserLabel}
                  placeholder={t.dashboard.manageDictionary.filterUserPlaceholder}
                  emptyLabel={t.dashboard.manageDictionary.filterUserEmpty}
                  listLabel={t.forum.mentionListLabel}
                  clearLabel={t.dashboard.manageDictionary.resetFilters}
                  availableNicknames={submitterSuggestions}
                  selectedNicknames={selectedUsers}
                  query={submittedByQuery}
                  onChangeSelected={(next) => {
                    setSelectedUsers(next);
                    setSelectedIds([]);
                    setPage(1);
                  }}
                  onChangeQuery={(next) => {
                    setSubmittedByQuery(next);
                    setSelectedIds([]);
                    setPage(1);
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Filter by Date From */}
              <ManualDateInput
                id="filter-date-from"
                label={t.dashboard.manageDictionary.filterDateFromLabel}
                value={dateFrom}
                onChange={(next) => {
                  setDateFrom(next);
                  setSelectedIds([]);
                  setPage(1);
                }}
                formatHint={t.dashboard.manageDictionary.filterDateFormatHint}
                invalidMessage={t.dashboard.manageDictionary.filterDateInvalid}
                clearLabel={t.dashboard.manageDictionary.clearDateFilter}
                pickCalendarLabel={
                  t.dashboard.manageDictionary.filterDatePickCalendar
                }
                locale={locale}
              />

              {/* Filter by Date To */}
              <ManualDateInput
                id="filter-date-to"
                label={t.dashboard.manageDictionary.filterDateToLabel}
                value={dateTo}
                onChange={(next) => {
                  setDateTo(next);
                  setSelectedIds([]);
                  setPage(1);
                }}
                formatHint={t.dashboard.manageDictionary.filterDateFormatHint}
                invalidMessage={t.dashboard.manageDictionary.filterDateInvalid}
                clearLabel={t.dashboard.manageDictionary.clearDateFilter}
                pickCalendarLabel={
                  t.dashboard.manageDictionary.filterDatePickCalendar
                }
                locale={locale}
              />
            </div>
          </div>

          {/* Table */}
          {isRefreshingList ? (
            <TableResultsSkeleton
              rows={Math.min(6, pageSize)}
              statusText={t.loading.refreshing}
            />
          ) : totalResults === 0 ? (
            <div className="rounded-2xl border border-dashed border-primary/30 bg-surface-light dark:bg-surface-dark p-10 text-center">
              <p className="text-base font-bold text-ink-light dark:text-ink-dark">
                {t.dashboard.manageDictionary.emptyTitle}
              </p>
              <p className="mt-1.5 text-sm text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.manageDictionary.emptyDesc}
              </p>
              {hasCustomFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 inline-flex h-12 sm:h-9 items-center gap-1.5 rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-4 text-xs font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer"
                >
                  <RotateCcw className="size-3.5" />
                  <span>{t.dashboard.manageDictionary.resetFilters}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {bulkError && (
                <ErrorRetryPanel
                  message={bulkError.message}
                  onRetry={() => handleBulkStatus(bulkError.nextStatus)}
                  onDismiss={() => setBulkError(null)}
                />
              )}

              {isBulkProcessing && (
                <div className="rounded-2xl border border-primary/35 bg-primary/10 px-4 py-3">
                  <OperationProgressBar
                    label={t.loading.processingBulk.replace(
                      "{count}",
                      String(bulkCount)
                    )}
                    progress={bulkProgress}
                    estimatedRemainingMs={bulkRemainingMs}
                  />
                </div>
              )}

              {canModerate && activeSelectedIds.length > 0 && !isBulkProcessing && (
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 rounded-2xl border border-primary/35 bg-primary/10 px-4 py-3 sm:py-2.5">
                  <span className="text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark tabular-nums">
                    {t.dashboard.manageDictionary.bulkSelectedCount.replace(
                      "{count}",
                      String(activeSelectedIds.length)
                    )}
                  </span>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleBulkStatus("approved")}
                      className="inline-flex h-12 sm:h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Check className="size-3.5" />
                      <span>{t.dashboard.manageDictionary.bulkApprove}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkStatus("declined")}
                      className="inline-flex h-12 sm:h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/12 hover:bg-red-500/20 px-3.5 text-xs font-bold text-red-700 dark:text-red-300 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <X className="size-3.5" />
                      <span>{t.dashboard.manageDictionary.bulkDecline}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="inline-flex h-12 sm:h-9 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/25 bg-surface-light dark:bg-surface-dark px-3 text-xs font-semibold text-ink-light/75 dark:text-ink-dark/75 hover:border-primary cursor-pointer whitespace-nowrap"
                    >
                      {t.dashboard.manageDictionary.bulkClearSelection}
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-hidden rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider">
                        {canModerate && (
                          <th className="w-10 px-4 py-3.5">
                            <input
                              type="checkbox"
                              checked={allPendingPageSelected}
                              disabled={pendingPageIds.length === 0}
                              onChange={handleToggleSelectAllPage}
                              aria-label={
                                t.dashboard.manageDictionary.bulkSelectAllPage
                              }
                              title={
                                t.dashboard.manageDictionary.bulkSelectAllPage
                              }
                              className="size-4 rounded border-primary-foreground/50 accent-ink-light cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            />
                          </th>
                        )}
                        <th className="px-4 py-3.5 whitespace-nowrap">
                          {t.dashboard.manageDictionary.colType}
                        </th>
                        <th className="px-4 py-3.5 whitespace-nowrap">
                          {t.dashboard.manageDictionary.colContent}
                        </th>
                        <th className="px-3 py-3.5 whitespace-nowrap">
                          {t.dashboard.manageDictionary.colLang}
                        </th>
                        <th className="px-4 py-3.5">
                          {t.dashboard.manageDictionary.colMeaning}
                        </th>
                        <th className="px-4 py-3.5 whitespace-nowrap">
                          {t.dashboard.manageDictionary.colStatus}
                        </th>
                        <th className="px-4 py-3.5 whitespace-nowrap">
                          {t.dashboard.manageDictionary.colSubmitted}
                        </th>
                        <th className="px-4 py-3.5 text-right whitespace-nowrap">
                          {t.dashboard.manageDictionary.colActions}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-primary/15 text-sm">
                      {pagedSubmissions.map((item) => {
                        const isOwner =
                          item.submittedById === user.id ||
                          item.submittedBy.toLowerCase() ===
                            user.nickname.toLowerCase();
                        const canEditRow =
                          (canModerate &&
                            (editorMode || item.status === "pending") &&
                            item.type !== "DELETE_WORD" &&
                            item.type !== "DELETE_MEANING") ||
                          (isOwner &&
                            item.status === "pending" &&
                            !isEditorialChangeType(item.type));
                        const canDeleteRow =
                          (canModerate && editorMode) ||
                          user.dictionaryRole === "admin" ||
                          (isOwner && item.status === "pending");
                        const isPendingRow = item.status === "pending";
                        const isRowSelected = activeSelectedIds.includes(item.id);

                        const formattedSubmissionDate = formatSubmissionDateTooltip(
                          item.createdAt,
                          locale
                        );
                        const submittedTooltip =
                          t.dashboard.manageDictionary.submittedAtTooltip.replace(
                            "{date}",
                            formattedSubmissionDate
                          );

                        return (
                          <tr
                            key={item.id}
                            className={`transition-colors ${
                              isRowSelected
                                ? "bg-primary/10"
                                : "hover:bg-primary/5"
                            }`}
                          >
                            {canModerate && (
                              <td className="px-4 py-3.5 align-top">
                                <input
                                  type="checkbox"
                                  checked={isRowSelected}
                                  disabled={!isPendingRow}
                                  onChange={() => handleToggleRowSelection(item.id)}
                                  aria-label={`${t.dashboard.manageDictionary.bulkSelectRow}: ${item.word}`}
                                  className="size-4 rounded border-primary/40 text-primary focus:ring-primary cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                />
                              </td>
                            )}
                            <td className="px-4 py-3.5 align-top whitespace-nowrap">
                              <span
                                className={`text-xs font-bold tracking-wide ${submissionTypeTextClass(
                                  item.type
                                )}`}
                              >
                                {submissionTypeLabel(item.type)}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 align-top font-bold text-ink-light dark:text-ink-dark whitespace-nowrap">
                              {item.type === "EDIT_WORD" && item.previousWord ? (
                                <div className="space-y-0.5">
                                  <span className="block text-xs font-normal line-through text-ink-light/55 dark:text-ink-dark/55">
                                    {item.previousWord}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <ArrowRight className="size-3 text-sky-600 dark:text-sky-400 shrink-0" />
                                    <span>{item.word}</span>
                                  </span>
                                </div>
                              ) : item.type === "DELETE_WORD" ? (
                                <span
                                  className={
                                    item.status === "approved"
                                      ? "line-through text-ink-light/55 dark:text-ink-dark/55"
                                      : "text-red-700 dark:text-red-300"
                                  }
                                >
                                  {item.word}
                                </span>
                              ) : (
                                item.word
                              )}
                            </td>
                          <td className="px-3 py-3.5 align-top font-mono text-xs uppercase text-ink-light/75 dark:text-ink-dark/75">
                            {item.languageCode}
                          </td>
                          <td className="px-4 py-3.5 align-top max-w-md text-ink-light/85 dark:text-ink-dark/85 leading-relaxed">
                            {item.type === "EDIT_MEANING" &&
                            item.previousMeaning ? (
                              <div className="space-y-1">
                                <p className="text-xs line-through text-ink-light/55 dark:text-ink-dark/55">
                                  {item.previousMeaning}
                                </p>
                                <p>{item.meaning}</p>
                              </div>
                            ) : item.type === "DELETE_WORD" ? (
                              <span className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                                {t.dashboard.manageDictionary.deleteTargetAllMeanings}
                              </span>
                            ) : item.type === "DELETE_MEANING" ? (
                              <span className="line-through text-ink-light/60 dark:text-ink-dark/60">
                                {item.previousMeaning || item.meaning}
                              </span>
                            ) : (
                              item.meaning
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-top whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${statusBadgeClass(
                                item.status
                              )}`}
                            >
                              {statusLabel(item.status)}
                            </span>
                          </td>
                          <td
                            title={submittedTooltip}
                            className="px-4 py-3.5 align-top text-xs text-ink-light/75 dark:text-ink-dark/75 whitespace-nowrap"
                          >
                            <div className="inline-flex items-center gap-1.5">
                              <span
                                tabIndex={0}
                                title={submittedTooltip}
                                className="inline-flex items-center cursor-help underline decoration-dotted decoration-primary/45 underline-offset-4 rounded focus:outline-none focus:ring-2 focus:ring-primary/50"
                              >
                                {item.submittedBy}
                              </span>
                              {isAuthorDeleted(
                                deletedLookup,
                                item.submittedById,
                                item.submittedBy
                              ) && (
                                <DeletedUserBadge
                                  label={t.dashboard.users.deletedBadge}
                                />
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {canModerate && item.status !== "approved" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleStatusChange(item.id, "approved")
                                  }
                                  title={t.dashboard.manageDictionary.approve}
                                  aria-label={t.dashboard.manageDictionary.approve}
                                  className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 cursor-pointer"
                                >
                                  <Check className="size-4" />
                                </button>
                              )}
                              {canModerate && item.status !== "declined" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleStatusChange(item.id, "declined")
                                  }
                                  title={t.dashboard.manageDictionary.decline}
                                  aria-label={t.dashboard.manageDictionary.decline}
                                  className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-red-700 dark:text-red-300 hover:bg-red-500/15 cursor-pointer"
                                >
                                  <X className="size-4" />
                                </button>
                              )}
                              {canEditRow && (
                                <button
                                  type="button"
                                  onClick={() => openEditForm(item)}
                                  title={t.dashboard.manageDictionary.edit}
                                  aria-label={t.dashboard.manageDictionary.edit}
                                  className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-amber-700 dark:text-primary hover:bg-primary/15 cursor-pointer"
                                >
                                  <Pencil className="size-4" />
                                </button>
                              )}
                              {canDeleteRow && (
                                <button
                                  type="button"
                                  onClick={() => handleDelete(item.id)}
                                  title={t.dashboard.manageDictionary.delete}
                                  aria-label={t.dashboard.manageDictionary.delete}
                                  className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-ink-light/65 dark:text-ink-dark/65 hover:text-red-600 hover:bg-red-500/15 cursor-pointer"
                                >
                                  <Trash2 className="size-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-primary/15 px-5 py-3.5 bg-bg-light/50 dark:bg-bg-dark/40 text-xs tabular-nums">
                <span className="text-ink-light/70 dark:text-ink-dark/70">
                  {t.searchPage.showingResults
                    .replace("{from}", String(fromIdx))
                    .replace("{to}", String(toIdx))
                    .replace("{total}", String(totalResults))}
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds([]);
                      setPage((p) => Math.max(1, p - 1));
                    }}
                    disabled={safePage <= 1}
                    aria-label={t.searchPage.previous}
                    className="inline-flex size-12 sm:size-9 items-center justify-center rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <span className="px-2 text-xs font-semibold text-ink-light/75 dark:text-ink-dark/75 tabular-nums">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds([]);
                      setPage((p) => Math.min(totalPages, p + 1));
                    }}
                    disabled={safePage >= totalPages}
                    aria-label={t.searchPage.next}
                    className="inline-flex size-12 sm:size-9 items-center justify-center rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>
              </div>
              </div>
            </div>
          )}
        </>
      )}
      </div>
    </PullToRefresh>
  );
}

export default function ManageDictionaryPage() {
  return (
    <DashboardShell>
      <SectionErrorBoundary>
        <Suspense fallback={<TableResultsSkeleton rows={6} />}>
          <ManageDictionaryContent />
        </Suspense>
      </SectionErrorBoundary>
    </DashboardShell>
  );
}
