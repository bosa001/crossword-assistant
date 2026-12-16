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
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { DeletedUserBadge } from "@/app/components/common/DeletedUserBadge";
import {
  ErrorRetryPanel,
  OperationProgressBar,
  SectionErrorBoundary,
} from "@/app/components/common/LoadingIndicators";
import {
  PaginationFooter,
  useStoredPageSize,
} from "@/app/components/common/PaginationFooter";
import { PullToRefresh } from "@/app/components/common/PullToRefresh";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { TableResultsSkeleton } from "@/app/components/common/Skeletons";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { DictionaryExportPanel } from "@/app/components/dashboard/DictionaryExportPanel";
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
  type DuplicateWordMatch,
  type DuplicateWordMeaningItem,
  FREE_MONTHLY_SUBMISSION_LIMIT,
  filterDictionarySubmissions,
  formatSubmissionDateTooltip,
  getDuplicateMeaningItems,
  getVisibleSubmissions,
  isDictionaryModerator,
  isEditorialChangeType,
} from "@/lib/dashboard/store";
import {
  getActiveLanguages,
  resolveLocaleSyncedDictionaryLanguage,
} from "@/lib/config/dictionaryConfig";
import { useDictionaryConfig } from "@/lib/config/useDictionaryConfig";
import {
  CSV_IMPORT_BATCH_SIZE,
  CSV_IMPORT_MAX_FILE_BYTES,
  CSV_SAMPLE_CONTENT,
  type CsvImportRowErrorReason,
  type ParsedCsvImportResult,
  parseDictionaryCsv,
  splitCsvRowsIntoBatches,
} from "@/lib/dictionary/csvImport";
import { notifyDictionaryPulseUpdated } from "@/lib/dictionary/pulseClient";
import {
  sanitizeTextInput,
  validateDictionarySubmissionInput,
} from "@/lib/security/validation";
import type { UiLocale } from "@/lib/i18n/types";
import type {
  DictionarySubmission,
  SubmissionStatus,
  SubmissionType,
  WordEntry,
  WordMeaning,
} from "@/lib/types/domain";

const WORD_MAX_LENGTH = 64;
const MEANING_MAX_LENGTH = 500;
const MANAGE_DICT_PAGE_SIZE_KEY = "ca-manage-dictionary-page-size";
const MANAGE_DICT_PAGE_SIZE_OPTIONS = [5, 10, 20, 50];

interface SubmissionsApiResponse {
  ok?: boolean;
  error?: string;
  submissions?: DictionarySubmission[];
  monthlyUsed?: number;
  deletedAuthorIds?: string[];
  submitterNicknames?: string[];
  updatedCount?: number;
  deletedCount?: number;
}

interface WordsLookupApiResponse {
  ok?: boolean;
  error?: string;
  duplicate?: DuplicateWordMatch | null;
  words?: WordEntry[];
}

interface CsvImportApiResponse extends SubmissionsApiResponse {
  mode?: "approved" | "pending";
  importedWordsCount?: number;
  importedMeaningsCount?: number;
  importedSubmissionsCount?: number;
  skippedDuplicatesCount?: number;
}

interface CsvImportProgressState {
  fileName: string;
  approveNow: boolean;
  totalRows: number;
  processedRows: number;
  currentBatch: number;
  totalBatches: number;
  importedWordsCount: number;
  importedMeaningsCount: number;
  importedSubmissionsCount: number;
  skippedDuplicatesCount: number;
  estimatedRemainingMs: number | null;
  cancelling: boolean;
}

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
      : resolveLocaleSyncedDictionaryLanguage({
          activeLanguages,
          currentLanguageCode:
            user?.defaultLanguageCode || activeLanguages[0]?.code || "en",
          websiteLocale: locale,
        });
    return {
      word: sanitizeTextInput(searchParams.get("word") || "", {
        maxLength: WORD_MAX_LENGTH,
      }).toUpperCase(),
      lang: resolvedLang,
    };
  }, [searchParams, activeLanguages, user?.defaultLanguageCode, locale]);

  const [submissions, setSubmissions] = useState<DictionarySubmission[]>([]);
  const [monthlyUsed, setMonthlyUsed] = useState<number>(0);
  const [deletedAuthorIds, setDeletedAuthorIds] = useState<string[]>([]);
  const [submitterNicknames, setSubmitterNicknames] = useState<string[]>([]);
  const [hasLoaded, setHasLoaded] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
  const [lookupPage, setLookupPage] = useState<number>(1);
  const [pageSize, setStoredPageSize] = useStoredPageSize(
    MANAGE_DICT_PAGE_SIZE_KEY,
    MANAGE_DICT_PAGE_SIZE_OPTIONS,
    10
  );
  const lookupPageSize = pageSize;
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const addRequestKey = initialAddRequest
    ? `${initialAddRequest.lang}:${initialAddRequest.word}`
    : null;
  const [handledAddKey, setHandledAddKey] = useState<string | null>(
    addRequestKey
  );
  const [formMode, setFormMode] = useState<
    "closed" | "add" | "edit" | "lookup" | "stage_change" | "import" | "export"
  >(() => (initialAddRequest ? "add" : "closed"));
  const [editorMode, setEditorMode] = useState<boolean>(false);
  const [lookupQuery, setLookupQuery] = useState<string>("");
  const [lookupLang, setLookupLang] = useState<string>("all");
  const [lookupMinMeanings, setLookupMinMeanings] = useState<string>("");
  const [lookupMaxMeanings, setLookupMaxMeanings] = useState<string>("");
  const [submittedLookup, setSubmittedLookup] = useState<{
    query: string;
    lang: string;
    minMeanings: string;
    maxMeanings: string;
    requestNonce: number;
  } | null>(null);
  const [liveLookupState, setLiveLookupState] = useState<{
    key: string;
    words: WordEntry[];
  } | null>(null);
  const [duplicateState, setDuplicateState] = useState<{
    key: string;
    match: DuplicateWordMatch | null;
  } | null>(null);
  const [editingDuplicateMeaning, setEditingDuplicateMeaning] = useState<{
    existingWordId?: number;
    targetMeaningId?: number;
    word: string;
    languageCode: string;
    previousMeaning: string;
  } | null>(null);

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
      : resolveLocaleSyncedDictionaryLanguage({
          activeLanguages,
          currentLanguageCode: user?.defaultLanguageCode || "en",
          websiteLocale: locale,
        })
  );
  const [lastSyncedLocale, setLastSyncedLocale] = useState<UiLocale>(locale);
  const [formWord, setFormWord] = useState<string>(
    () => initialAddRequest?.word ?? ""
  );
  const [formMeaning, setFormMeaning] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fastAddMode, setFastAddMode] = useState<boolean>(false);
  const [fastAddSuccess, setFastAddSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [csvFileName, setCsvFileName] = useState<string>("");
  const [csvRawText, setCsvRawText] = useState<string>("");
  const [csvDefaultLang, setCsvDefaultLang] = useState<string>(() =>
    resolveLocaleSyncedDictionaryLanguage({
      activeLanguages,
      currentLanguageCode: user?.defaultLanguageCode || "en",
      websiteLocale: locale,
    })
  );
  const [csvApproveNow, setCsvApproveNow] = useState<boolean>(false);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [isCsvDragActive, setIsCsvDragActive] = useState<boolean>(false);
  const [isImportingCsv, setIsImportingCsv] = useState<boolean>(false);
  const [csvImportProgress, setCsvImportProgress] =
    useState<CsvImportProgressState | null>(null);
  const [mutatingRowId, setMutatingRowId] = useState<number | null>(null);

  const [isBulkProcessing, setIsBulkProcessing] = useState<boolean>(false);
  const [bulkProgress, setBulkProgress] = useState<number>(0);
  const [bulkRemainingMs, setBulkRemainingMs] = useState<number>(0);
  const [bulkCount, setBulkCount] = useState<number>(0);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] =
    useState<boolean>(false);
  const [bulkError, setBulkError] = useState<{
    message: string;
    action: "approved" | "declined" | "deleted";
  } | null>(null);
  const [isRefreshingList, setIsRefreshingList] = useState<boolean>(false);
  const bulkIntervalRef = useRef<number | null>(null);
  const csvImportCancelRef = useRef<boolean>(false);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);
  const wordInputRef = useRef<HTMLInputElement | null>(null);
  const meaningInputRef = useRef<HTMLTextAreaElement | null>(null);
  const defaultLangRef = useRef<string>(user?.defaultLanguageCode || "en");
  const localeRef = useRef<UiLocale>(locale);
  const activeLanguagesRef = useRef(activeLanguages);

  useEffect(() => {
    defaultLangRef.current = user?.defaultLanguageCode || "en";
  }, [user?.defaultLanguageCode]);

  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    activeLanguagesRef.current = activeLanguages;
  }, [activeLanguages]);

  const handlePageSizeChange = (nextSize: number) => {
    setStoredPageSize(nextSize);
    setPage(1);
  };

  const handleLookupPageSizeChange = (nextSize: number) => {
    setStoredPageSize(nextSize);
    setLookupPage(1);
  };

  const focusWordInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      wordInputRef.current?.focus();
    });
  }, []);

  const focusMeaningInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      const el = meaningInputRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }, []);

  useEffect(() => {
    if (formMode === "add") {
      focusWordInput();
    }
  }, [formMode, focusWordInput]);

  const canModerate = isDictionaryModerator(user);

  const mapSubmissionApiError = useCallback(
    (code?: string): string => {
      switch (code) {
        case "quota_reached":
          return t.dashboard.manageDictionary.quotaReached;
        case "permission_denied":
        case "moderator_required":
        case "unauthorized":
          return t.dashboard.manageDictionary.errPermissionDenied;
        case "invalid_language":
          return t.dashboard.manageDictionary.errInvalidLanguage;
        case "policy_required":
          return t.dashboard.manageDictionary.errPolicyRequired;
        case "too_long":
          return t.dashboard.manageDictionary.validationTooLong;
        case "unsafe_input":
          return t.dashboard.manageDictionary.validationUnsafeInput;
        case "required":
        case "invalid_input":
          return t.dashboard.manageDictionary.validationRequired;
        case "supabase_not_configured":
          return t.auth.validation.supabaseNotConfigured;
        default:
          return t.dashboard.manageDictionary.errDatabase;
      }
    },
    [t]
  );

  const applyRegistryPayload = useCallback(
    (data: SubmissionsApiResponse) => {
      if (Array.isArray(data.submissions)) {
        setSubmissions(data.submissions);
      }
      if (typeof data.monthlyUsed === "number") {
        setMonthlyUsed(data.monthlyUsed);
      }
      if (Array.isArray(data.deletedAuthorIds)) {
        setDeletedAuthorIds(data.deletedAuthorIds);
      }
      if (Array.isArray(data.submitterNicknames)) {
        setSubmitterNicknames(data.submitterNicknames);
      }
    },
    []
  );

  const fetchSubmissionsFromServer = useCallback(async () => {
    const res = await fetch("/api/dictionary/submissions", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return {
        ok: false as const,
        error: t.dashboard.manageDictionary.errDatabase,
      };
    }
    const data = (await res.json()) as SubmissionsApiResponse;
    if (!res.ok || !data.ok) {
      return {
        ok: false as const,
        error: mapSubmissionApiError(data.error),
      };
    }
    return { ok: true as const, data };
  }, [mapSubmissionApiError, t.dashboard.manageDictionary.errDatabase]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetchSubmissionsFromServer()
      .then((result) => {
        if (!active) return;
        if (!result.ok) {
          setLoadError(result.error);
          return;
        }
        setLoadError(null);
        applyRegistryPayload(result.data);
      })
      .catch(() => {
        if (!active) return;
        setLoadError(t.dashboard.manageDictionary.errDatabase);
      })
      .finally(() => {
        if (active) setHasLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [
    user,
    fetchSubmissionsFromServer,
    applyRegistryPayload,
    t.dashboard.manageDictionary.errDatabase,
  ]);

  // Reset filters, forms, Editor Mode, and transient notices when leaving Manage Dictionary
  // (including Next.js <Activity> hide) so returning starts fresh.
  useLayoutEffect(() => {
    return () => {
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
      setLookupPage(1);
      setSelectedIds([]);
      setHandledAddKey(null);
      setFormMode("closed");
      setEditorMode(false);
      setLookupQuery("");
      setLookupLang("all");
      setLookupMinMeanings("");
      setLookupMaxMeanings("");
      setSubmittedLookup(null);
      setLiveLookupState(null);
      setDuplicateState(null);
      setEditingDuplicateMeaning(null);
      setStagedChangeType("EDIT_WORD");
      setStagedTargetWord(null);
      setStagedTargetMeaning(null);
      setEditingId(null);
      setEditingType("WORD");
      setFormLang(
        resolveLocaleSyncedDictionaryLanguage({
          activeLanguages: activeLanguagesRef.current,
          currentLanguageCode: defaultLangRef.current,
          websiteLocale: localeRef.current,
        })
      );
      setLastSyncedLocale(localeRef.current);
      setCsvFileName("");
      setCsvRawText("");
      setCsvError(null);
      setIsCsvDragActive(false);
      setIsImportingCsv(false);
      setCsvImportProgress(null);
      csvImportCancelRef.current = false;
      setFormWord("");
      setFormMeaning("");
      setFormError(null);
      setNotice(null);
      setFastAddMode(false);
      setFastAddSuccess(null);
      setActionError(null);
      setIsSubmitting(false);
      setMutatingRowId(null);
      setIsBulkProcessing(false);
      setBulkProgress(0);
      setBulkRemainingMs(0);
      setBulkCount(0);
      setShowBulkDeleteConfirm(false);
      setBulkError(null);
      setIsRefreshingList(false);
    };
  }, [finishTask]);

  if (initialAddRequest && addRequestKey !== handledAddKey) {
    setHandledAddKey(addRequestKey);
    setFormMode("add");
    setFastAddMode(false);
    setFastAddSuccess(null);
    setEditingId(null);
    setEditingDuplicateMeaning(null);
    setFormLang(initialAddRequest.lang);
    setFormWord(initialAddRequest.word);
    setFormMeaning("");
    setFormError(null);
    setNotice(null);
  } else if (!initialAddRequest && handledAddKey !== null) {
    setHandledAddKey(null);
  }

  if (locale !== lastSyncedLocale) {
    setLastSyncedLocale(locale);
    if (formMode === "add" || formMode === "closed") {
      const nextLang = resolveLocaleSyncedDictionaryLanguage({
        activeLanguages,
        currentLanguageCode: formLang,
        websiteLocale: locale,
      });
      if (nextLang !== formLang) {
        setFormLang(nextLang);
        setEditingDuplicateMeaning(null);
      }
    }
  }

  const effectiveFormLang =
    formMode === "edit" && isEditorialChangeType(editingType)
      ? formLang
      : activeLanguages.some((l) => l.code === formLang)
      ? formLang
      : activeLanguages[0]?.code ?? formLang;

  useEffect(() => {
    if (searchParams.get("action") === "add") {
      router.replace(pathname, { scroll: false });
    }
  }, [searchParams, router, pathname]);

  // Live duplicate check against Supabase public.words while typing in "Add Submission"
  const duplicateRequestKey = useMemo(() => {
    if (formMode !== "add") return null;
    const cleanWord = formWord.trim();
    if (!cleanWord) return null;
    return `${effectiveFormLang}:${cleanWord.toLowerCase()}`;
  }, [formMode, formWord, effectiveFormLang]);

  useEffect(() => {
    if (!user || !duplicateRequestKey) return;
    const cleanWord = formWord.trim();
    const targetLang = effectiveFormLang;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          mode: "duplicate",
          word: cleanWord,
          lang: targetLang,
        });
        const res = await fetch(`/api/dictionary/words?${params.toString()}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        const contentType = res.headers.get("content-type") ?? "";
        if (!res.ok || !contentType.includes("application/json")) return;
        const data = (await res.json()) as WordsLookupApiResponse;
        if (!controller.signal.aborted && data.ok) {
          setDuplicateState({
            key: duplicateRequestKey,
            match: data.duplicate ?? null,
          });
        }
      } catch {
        // ignore aborted or transient duplicate lookup errors
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [user, duplicateRequestKey, formWord, effectiveFormLang]);

  const duplicateMatch = useMemo(() => {
    if (!duplicateRequestKey || !duplicateState) return null;
    return duplicateState.key === duplicateRequestKey
      ? duplicateState.match
      : null;
  }, [duplicateRequestKey, duplicateState]);

  const duplicateMeaningItems = useMemo(
    () => getDuplicateMeaningItems(duplicateMatch),
    [duplicateMatch]
  );

  // Live approved words lookup against Supabase public.words in Editor Mode
  const cleanLookupMin = lookupMinMeanings.trim();
  const cleanLookupMax = lookupMaxMeanings.trim();
  const isLookupRangeInvalid = useMemo(() => {
    if (!cleanLookupMin || !cleanLookupMax) return false;
    return Number(cleanLookupMin) > Number(cleanLookupMax);
  }, [cleanLookupMin, cleanLookupMax]);

  const hasLookupMeaningFilter =
    cleanLookupMin !== "" || cleanLookupMax !== "";
  const hasActiveLookupInput = Boolean(
    lookupQuery.trim() || hasLookupMeaningFilter
  );

  const lookupRequestKey = useMemo(() => {
    if (formMode !== "lookup" || !canModerate || !editorMode) return null;
    if (!submittedLookup) return null;
    return `${submittedLookup.lang}:${submittedLookup.query}:${submittedLookup.minMeanings}:${submittedLookup.maxMeanings}:${submittedLookup.requestNonce}`;
  }, [formMode, canModerate, editorMode, submittedLookup]);

  const handleLookupSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canModerate || !editorMode || isLookupRangeInvalid) return;
    const cleanQuery = lookupQuery.trim();
    setLookupPage(1);
    if (!cleanQuery && !cleanLookupMin && !cleanLookupMax) {
      setSubmittedLookup(null);
      setLiveLookupState(null);
      return;
    }
    setSubmittedLookup((prev) => ({
      query: cleanQuery,
      lang: lookupLang,
      minMeanings: cleanLookupMin,
      maxMeanings: cleanLookupMax,
      requestNonce: (prev?.requestNonce ?? 0) + 1,
    }));
  };

  useEffect(() => {
    if (!user || !lookupRequestKey || !submittedLookup) return;
    const controller = new AbortController();
    const runLookup = async () => {
      try {
        const params = new URLSearchParams({
          mode: "lookup",
          q: submittedLookup.query,
          lang: submittedLookup.lang,
        });
        if (submittedLookup.minMeanings) {
          params.set("minMeanings", submittedLookup.minMeanings);
        }
        if (submittedLookup.maxMeanings) {
          params.set("maxMeanings", submittedLookup.maxMeanings);
        }
        const res = await fetch(`/api/dictionary/words?${params.toString()}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        const contentType = res.headers.get("content-type") ?? "";
        if (!res.ok || !contentType.includes("application/json")) {
          if (!controller.signal.aborted) {
            setLiveLookupState({ key: lookupRequestKey, words: [] });
          }
          return;
        }
        const data = (await res.json()) as WordsLookupApiResponse;
        if (!controller.signal.aborted) {
          setLiveLookupState({
            key: lookupRequestKey,
            words: data.ok && Array.isArray(data.words) ? data.words : [],
          });
        }
      } catch {
        if (!controller.signal.aborted) {
          setLiveLookupState({ key: lookupRequestKey, words: [] });
        }
      }
    };

    void runLookup();

    return () => {
      controller.abort();
    };
  }, [user, lookupRequestKey, submittedLookup]);

  const liveLookupResults = useMemo(() => {
    if (!lookupRequestKey || !liveLookupState) return [];
    return liveLookupState.key === lookupRequestKey
      ? liveLookupState.words
      : [];
  }, [lookupRequestKey, liveLookupState]);

  const totalLookupResults = liveLookupResults.length;
  const totalLookupPages = Math.max(
    1,
    Math.ceil(totalLookupResults / lookupPageSize)
  );
  const safeLookupPage = Math.min(lookupPage, totalLookupPages);
  const pagedLookupResults = useMemo(() => {
    const start = (safeLookupPage - 1) * lookupPageSize;
    return liveLookupResults.slice(start, start + lookupPageSize);
  }, [liveLookupResults, safeLookupPage, lookupPageSize]);
  const lookupFromIdx =
    totalLookupResults === 0 ? 0 : (safeLookupPage - 1) * lookupPageSize + 1;
  const lookupToIdx = Math.min(
    safeLookupPage * lookupPageSize,
    totalLookupResults
  );

  const isSearchingLiveWords = Boolean(
    lookupRequestKey &&
      (!liveLookupState || liveLookupState.key !== lookupRequestKey)
  );

  const isPaid = user?.planTier === "paid";
  const monthlyRemaining = isPaid
    ? Infinity
    : Math.max(0, FREE_MONTHLY_SUBMISSION_LIMIT - monthlyUsed);

  const deletedAuthorIdSet = useMemo(
    () => new Set(deletedAuthorIds),
    [deletedAuthorIds]
  );

  const visibleSubmissions = useMemo(() => {
    if (!user) return [];
    return getVisibleSubmissions(submissions, user);
  }, [submissions, user]);

  const submitterSuggestions = useMemo(() => {
    const names = new Set<string>(submitterNicknames);
    for (const item of visibleSubmissions) {
      if (
        !deletedAuthorIdSet.has(item.submittedById) &&
        item.submittedBy.trim() &&
        item.submittedBy !== "Deleted user"
      ) {
        names.add(item.submittedBy.trim());
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [submitterNicknames, visibleSubmissions, deletedAuthorIdSet]);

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

  const selectableFilteredIds = useMemo(
    () =>
      canModerate ? filteredSubmissions.map((item) => item.id) : [],
    [canModerate, filteredSubmissions]
  );

  const activeSelectedIds = useMemo(() => {
    const visibleSelectable = new Set(selectableFilteredIds);
    return selectedIds.filter((id) => visibleSelectable.has(id));
  }, [selectedIds, selectableFilteredIds]);

  const activeSelectedIdSet = useMemo(
    () => new Set(activeSelectedIds),
    [activeSelectedIds]
  );

  const selectedPendingIds = useMemo(() => {
    if (!canModerate || activeSelectedIdSet.size === 0) return [];
    return filteredSubmissions
      .filter(
        (item) =>
          activeSelectedIdSet.has(item.id) && item.status === "pending"
      )
      .map((item) => item.id);
  }, [canModerate, filteredSubmissions, activeSelectedIdSet]);

  const showBulkStatusActions =
    statusFilter === "pending" && selectedPendingIds.length > 0;

  const allFilteredSelected =
    selectableFilteredIds.length > 0 &&
    selectableFilteredIds.every((id) => activeSelectedIdSet.has(id));

  const someFilteredSelected =
    activeSelectedIds.length > 0 && !allFilteredSelected;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const isLoadingList =
    Boolean(user) && (!hasLoaded || isRefreshingList);

  const handleToggleEditorMode = () => {
    if (!canModerate) return;
    if (editorMode || formMode === "lookup" || formMode === "stage_change") {
      setEditorMode(false);
      setFormMode("closed");
      setStagedTargetWord(null);
      setStagedTargetMeaning(null);
      setFormError(null);
      return;
    }
    openLookupPanel();
  };

  const openAddForm = () => {
    const fallbackCode = resolveLocaleSyncedDictionaryLanguage({
      activeLanguages,
      currentLanguageCode:
        user?.defaultLanguageCode || activeLanguages[0]?.code || "en",
      websiteLocale: locale,
    });
    setFormMode("add");
    setFastAddMode(false);
    setFastAddSuccess(null);
    setEditingId(null);
    setEditingDuplicateMeaning(null);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setDuplicateState(null);
    setFormLang(fallbackCode);
    setFormWord("");
    setFormMeaning("");
    setFormError(null);
    setNotice(null);
    setActionError(null);
  };

  const openLookupPanel = () => {
    if (!canModerate) return;
    setEditorMode(true);
    setFormMode("lookup");
    setFastAddMode(false);
    setFastAddSuccess(null);
    setEditingId(null);
    setEditingDuplicateMeaning(null);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setFormError(null);
    setNotice(null);
    setActionError(null);
  };

  const openImportPanel = () => {
    if (!canModerate) return;
    const fallbackCode = resolveLocaleSyncedDictionaryLanguage({
      activeLanguages,
      currentLanguageCode:
        user?.defaultLanguageCode || activeLanguages[0]?.code || "en",
      websiteLocale: locale,
    });
    setFormMode("import");
    setFastAddMode(false);
    setFastAddSuccess(null);
    setEditingId(null);
    setEditingDuplicateMeaning(null);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setCsvDefaultLang(fallbackCode);
    setCsvApproveNow(false);
    setCsvFileName("");
    setCsvRawText("");
    setCsvError(null);
    setIsCsvDragActive(false);
    if (csvFileInputRef.current) {
      csvFileInputRef.current.value = "";
    }
    setFormError(null);
    setNotice(null);
    setActionError(null);
  };

  const openExportPanel = () => {
    if (!canModerate) return;
    setFormMode("export");
    setFastAddMode(false);
    setFastAddSuccess(null);
    setEditingId(null);
    setEditingDuplicateMeaning(null);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setFormError(null);
    setNotice(null);
    setActionError(null);
  };

  const validLanguageCodeSet = useMemo(
    () => new Set(activeLanguages.map((l) => l.code.toLowerCase())),
    [activeLanguages]
  );

  const effectiveCsvDefaultLang = validLanguageCodeSet.has(csvDefaultLang)
    ? csvDefaultLang
    : activeLanguages[0]?.code || "en";

  const parsedCsv = useMemo<ParsedCsvImportResult | null>(() => {
    if (!csvRawText) return null;
    return parseDictionaryCsv(csvRawText, {
      defaultLanguageCode: effectiveCsvDefaultLang,
      validLanguageCodes: validLanguageCodeSet,
      defaultUserCreated: user?.nickname,
    });
  }, [csvRawText, effectiveCsvDefaultLang, validLanguageCodeSet, user?.nickname]);

  const csvRowErrorLabel = (reason: CsvImportRowErrorReason): string => {
    switch (reason) {
      case "missing_word":
        return t.dashboard.manageDictionary.importRowErrMissingWord;
      case "missing_meaning":
        return t.dashboard.manageDictionary.importRowErrMissingMeaning;
      case "invalid_language":
        return t.dashboard.manageDictionary.importRowErrInvalidLanguage;
      case "invalid_date":
        return t.dashboard.manageDictionary.importRowErrInvalidDate;
      case "too_long":
        return t.dashboard.manageDictionary.importRowErrTooLong;
      case "unsafe_input":
        return t.dashboard.manageDictionary.importRowErrUnsafeInput;
      case "wrong_column_count":
        return t.dashboard.manageDictionary.importRowErrColumns;
    }
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([CSV_SAMPLE_CONTENT], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "dictionary-import-template.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const processCsvFile = async (file: File | undefined) => {
    if (isImportingCsv) return;
    setCsvError(null);
    if (!file) {
      setCsvFileName("");
      setCsvRawText("");
      return;
    }
    const lowerName = file.name.toLowerCase();
    const isAllowedType =
      lowerName.endsWith(".csv") ||
      lowerName.endsWith(".txt") ||
      file.type === "text/csv" ||
      file.type === "text/plain" ||
      file.type === "application/vnd.ms-excel";
    if (!isAllowedType) {
      setCsvFileName("");
      setCsvRawText("");
      setCsvError(t.dashboard.manageDictionary.importErrInvalidFileType);
      if (csvFileInputRef.current) {
        csvFileInputRef.current.value = "";
      }
      return;
    }
    if (file.size > CSV_IMPORT_MAX_FILE_BYTES) {
      setCsvFileName("");
      setCsvRawText("");
      setCsvError(t.dashboard.manageDictionary.importErrTooLarge);
      if (csvFileInputRef.current) {
        csvFileInputRef.current.value = "";
      }
      return;
    }
    try {
      const content = await file.text();
      setCsvFileName(file.name);
      setCsvRawText(content);
    } catch {
      setCsvFileName("");
      setCsvRawText("");
      setCsvError(t.dashboard.manageDictionary.importErrEmpty);
    }
  };

  const handleCsvFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    await processCsvFile(e.target.files?.[0]);
  };

  const handleCsvDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isImportingCsv) return;
    if (!isCsvDragActive) {
      setIsCsvDragActive(true);
    }
  };

  const handleCsvDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsCsvDragActive(false);
    }
  };

  const handleCsvDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsCsvDragActive(false);
    if (isImportingCsv) return;
    const droppedFile = e.dataTransfer.files?.[0];
    await processCsvFile(droppedFile);
  };

  const handleClearCsvFile = () => {
    if (isImportingCsv) return;
    setCsvFileName("");
    setCsvRawText("");
    setCsvError(null);
    setIsCsvDragActive(false);
    if (csvFileInputRef.current) {
      csvFileInputRef.current.value = "";
    }
  };

  const handleStopCsvImport = () => {
    if (!isImportingCsv) return;
    csvImportCancelRef.current = true;
    setCsvImportProgress((prev) =>
      prev ? { ...prev, cancelling: true } : prev
    );
  };

  const handleConfirmCsvImport = async () => {
    if (
      !user ||
      !canModerate ||
      isImportingCsv ||
      !parsedCsv?.ok ||
      parsedCsv.validRows.length === 0
    ) {
      return;
    }

    const batches = splitCsvRowsIntoBatches(
      parsedCsv.validRows,
      CSV_IMPORT_BATCH_SIZE
    );
    if (batches.length === 0) return;

    const totalRows = parsedCsv.validRows.length;
    const totalBatches = batches.length;
    const startedAt = Date.now();
    csvImportCancelRef.current = false;

    setIsImportingCsv(true);
    setCsvError(null);
    setCsvImportProgress({
      fileName: csvFileName || "dictionary.csv",
      approveNow: csvApproveNow,
      totalRows,
      processedRows: 0,
      currentBatch: 1,
      totalBatches,
      importedWordsCount: 0,
      importedMeaningsCount: 0,
      importedSubmissionsCount: 0,
      skippedDuplicatesCount: parsedCsv.duplicateCount,
      estimatedRemainingMs: null,
      cancelling: false,
    });

    let processedRows = 0;
    let completedBatches = 0;
    let importedWordsCount = 0;
    let importedMeaningsCount = 0;
    let importedSubmissionsCount = 0;
    let skippedDuplicatesCount = parsedCsv.duplicateCount;
    let lastPayloadData: CsvImportApiResponse | null = null;
    let resolvedMode: "approved" | "pending" = csvApproveNow
      ? "approved"
      : "pending";

    const syncCommittedBatches = async () => {
      if (lastPayloadData && Array.isArray(lastPayloadData.submissions)) {
        applyRegistryPayload(lastPayloadData);
      } else {
        const refreshed = await fetchSubmissionsFromServer();
        if (refreshed.ok) {
          applyRegistryPayload(refreshed.data);
        }
      }
      setLiveLookupState(null);
      notifyDictionaryPulseUpdated();
    };

    try {
      for (let batchIdx = 0; batchIdx < batches.length; batchIdx += 1) {
        if (csvImportCancelRef.current) {
          break;
        }

        const batchRows = batches[batchIdx];
        const isLastBatch = batchIdx === batches.length - 1;
        setCsvImportProgress((prev) =>
          prev
            ? {
                ...prev,
                currentBatch: batchIdx + 1,
              }
            : prev
        );

        const res = await fetch("/api/dictionary/import", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
          body: JSON.stringify({
            approveNow: csvApproveNow,
            includeRegistryPayload: isLastBatch,
            items: batchRows.map((row) => ({
              word: row.word,
              languageCode: row.languageCode,
              meaning: row.meaning,
              ...(row.userCreated ? { userCreated: row.userCreated } : {}),
              ...(row.dateCreated ? { dateCreated: row.dateCreated } : {}),
            })),
          }),
        });

        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("application/json")) {
          const reason = t.dashboard.manageDictionary.errDatabase;
          if (completedBatches > 0) {
            await syncCommittedBatches();
            setCsvError(
              t.dashboard.manageDictionary.importBatchFailedPartial
                .replace("{failed}", String(batchIdx + 1))
                .replace("{total}", String(totalBatches))
                .replace("{reason}", reason)
                .replace("{saved}", String(processedRows))
            );
          } else {
            setCsvError(reason);
          }
          return;
        }

        const data = (await res.json()) as CsvImportApiResponse;
        if (!res.ok || !data.ok) {
          const reason =
            data.error === "too_many_rows"
              ? t.dashboard.manageDictionary.importErrTooManyRows
              : mapSubmissionApiError(data.error);
          if (completedBatches > 0) {
            await syncCommittedBatches();
            setCsvError(
              t.dashboard.manageDictionary.importBatchFailedPartial
                .replace("{failed}", String(batchIdx + 1))
                .replace("{total}", String(totalBatches))
                .replace("{reason}", reason)
                .replace("{saved}", String(processedRows))
            );
          } else {
            setCsvError(reason);
          }
          return;
        }

        completedBatches += 1;
        processedRows += batchRows.length;
        importedWordsCount += data.importedWordsCount ?? 0;
        importedMeaningsCount += data.importedMeaningsCount ?? 0;
        importedSubmissionsCount += data.importedSubmissionsCount ?? 0;
        skippedDuplicatesCount += data.skippedDuplicatesCount ?? 0;
        if (data.mode) {
          resolvedMode = data.mode;
        }
        if (Array.isArray(data.submissions)) {
          lastPayloadData = data;
        }

        const remainingBatches = totalBatches - completedBatches;
        const avgBatchMs = (Date.now() - startedAt) / completedBatches;
        const estimatedRemainingMs =
          remainingBatches > 0
            ? Math.max(1000, Math.round(avgBatchMs * remainingBatches))
            : 0;

        setCsvImportProgress((prev) =>
          prev
            ? {
                ...prev,
                processedRows,
                importedWordsCount,
                importedMeaningsCount,
                importedSubmissionsCount,
                skippedDuplicatesCount,
                estimatedRemainingMs,
              }
            : prev
        );
      }

      if (csvImportCancelRef.current) {
        if (completedBatches > 0) {
          await syncCommittedBatches();
          setNotice(
            t.dashboard.manageDictionary.importCancelledSummary
              .replace("{completed}", String(completedBatches))
              .replace("{total}", String(totalBatches))
              .replace("{saved}", String(processedRows))
              .replace("{skipped}", String(skippedDuplicatesCount))
          );
          setPage(1);
          setCsvFileName("");
          setCsvRawText("");
          setCsvError(null);
          if (csvFileInputRef.current) {
            csvFileInputRef.current.value = "";
          }
          setFormMode("closed");
        }
        return;
      }

      await syncCommittedBatches();

      if (resolvedMode === "approved") {
        setNotice(
          t.dashboard.manageDictionary.importSuccessApproved
            .replace("{words}", String(importedWordsCount))
            .replace("{meanings}", String(importedMeaningsCount))
            .replace("{skipped}", String(skippedDuplicatesCount))
        );
      } else {
        setNotice(
          t.dashboard.manageDictionary.importSuccessPending
            .replace("{count}", String(importedSubmissionsCount))
            .replace("{skipped}", String(skippedDuplicatesCount))
        );
      }

      setPage(1);
      setCsvFileName("");
      setCsvRawText("");
      setCsvError(null);
      setIsCsvDragActive(false);
      if (csvFileInputRef.current) {
        csvFileInputRef.current.value = "";
      }
      setFormMode("closed");
    } catch {
      const reason = t.dashboard.manageDictionary.errDatabase;
      if (completedBatches > 0) {
        await syncCommittedBatches();
        setCsvError(
          t.dashboard.manageDictionary.importBatchFailedPartial
            .replace("{failed}", String(completedBatches + 1))
            .replace("{total}", String(totalBatches))
            .replace("{reason}", reason)
            .replace("{saved}", String(processedRows))
        );
      } else {
        setCsvError(reason);
      }
    } finally {
      csvImportCancelRef.current = false;
      setIsImportingCsv(false);
      setCsvImportProgress(null);
    }
  };

  const openStagedChange = (
    changeType: "EDIT_WORD" | "DELETE_WORD" | "EDIT_MEANING" | "DELETE_MEANING",
    targetWord: WordEntry,
    targetMeaning?: WordMeaning
  ) => {
    if (!canModerate) return;
    setFormMode("stage_change");
    setFastAddMode(false);
    setFastAddSuccess(null);
    setEditingDuplicateMeaning(null);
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
    setActionError(null);
  };

  const openEditForm = (item: DictionarySubmission) => {
    setFormMode("edit");
    setFastAddMode(false);
    setFastAddSuccess(null);
    setEditingId(item.id);
    setEditingDuplicateMeaning(null);
    setEditingType(item.type);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setFormLang(item.languageCode);
    setFormWord(item.word);
    setFormMeaning(item.meaning);
    setFormError(null);
    setNotice(null);
    setActionError(null);
  };

  const closeForm = () => {
    if (isImportingCsv) return;
    setFormMode("closed");
    setEditorMode(false);
    setFastAddMode(false);
    setFastAddSuccess(null);
    setEditingId(null);
    setEditingDuplicateMeaning(null);
    setStagedTargetWord(null);
    setStagedTargetMeaning(null);
    setFormError(null);
  };

  const handleSelectDuplicateMeaningToEdit = (
    match: DuplicateWordMatch,
    item: DuplicateWordMeaningItem
  ) => {
    if (!canModerate) return;
    setEditingDuplicateMeaning({
      existingWordId: match.existingWordId,
      targetMeaningId: item.id,
      word: match.word,
      languageCode: match.languageCode,
      previousMeaning: item.meaning,
    });
    setFormMeaning(item.meaning);
    setFormError(null);
    setFastAddSuccess(null);
    focusMeaningInput();
  };

  const handleStageEditorialChange = async (
    targetStatus: "pending" | "approved"
  ) => {
    if (
      !user ||
      !canModerate ||
      !editorMode ||
      !stagedTargetWord ||
      isSubmitting
    ) {
      return;
    }

    let wordPayload = stagedTargetWord.word;
    let meaningPayload =
      stagedChangeType === "DELETE_MEANING"
        ? stagedTargetMeaning?.meaning ?? ""
        : stagedTargetWord.meanings[0]?.meaning ?? "";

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

      if (
        validation.value.word.length > WORD_MAX_LENGTH ||
        validation.value.meaning.length > MEANING_MAX_LENGTH
      ) {
        setFormError(t.dashboard.manageDictionary.validationTooLong);
        return;
      }

      if (stagedChangeType === "EDIT_WORD") {
        if (validation.value.word === stagedTargetWord.word.trim()) {
          setFormError(t.dashboard.manageDictionary.validationNoChange);
          return;
        }
        wordPayload = validation.value.word;
        meaningPayload = stagedTargetWord.meanings[0]?.meaning || "";
      } else {
        if (
          stagedTargetMeaning &&
          validation.value.meaning === stagedTargetMeaning.meaning.trim()
        ) {
          setFormError(t.dashboard.manageDictionary.validationNoChange);
          return;
        }
        wordPayload = stagedTargetWord.word;
        meaningPayload = validation.value.meaning;
      }
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/dictionary/submissions", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({
          type: stagedChangeType,
          word: wordPayload,
          languageCode: stagedTargetWord.languageCode,
          meaning: meaningPayload.slice(0, MEANING_MAX_LENGTH),
          status: targetStatus,
          existingWordId: stagedTargetWord.id,
          targetMeaningId:
            stagedChangeType === "EDIT_MEANING" ||
            stagedChangeType === "DELETE_MEANING"
              ? stagedTargetMeaning?.id
              : undefined,
          previousWord: stagedTargetWord.word,
          previousMeaning:
            stagedChangeType === "EDIT_MEANING" ||
            stagedChangeType === "DELETE_MEANING"
              ? stagedTargetMeaning?.meaning
              : undefined,
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setFormError(t.dashboard.manageDictionary.errDatabase);
        return;
      }
      const data = (await res.json()) as SubmissionsApiResponse;
      if (!res.ok || !data.ok) {
        setFormError(mapSubmissionApiError(data.error));
        return;
      }

      applyRegistryPayload(data);
      setLiveLookupState(null);
      notifyDictionaryPulseUpdated();
      setNotice(
        targetStatus === "approved"
          ? t.dashboard.manageDictionary.successApplied
          : t.dashboard.manageDictionary.successCreated
      );
      setPage(1);
      closeForm();
    } catch {
      setFormError(t.dashboard.manageDictionary.errDatabase);
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitNewEntry = async (continueLoop: boolean) => {
    if (!user || isSubmitting || formMode !== "add") return;

    const validation = validateDictionarySubmissionInput(
      {
        word: formWord,
        meaning: formMeaning,
        languageCode: effectiveFormLang,
      },
      "manage-dictionary"
    );
    if (!validation.ok) {
      if (validation.errorCode === "unsafe_input") {
        setFormError(t.dashboard.manageDictionary.validationUnsafeInput);
      } else if (validation.errorCode === "too_long") {
        setFormError(t.dashboard.manageDictionary.validationTooLong);
      } else if (validation.errorCode === "invalid_language") {
        setFormError(t.dashboard.manageDictionary.errInvalidLanguage);
      } else {
        setFormError(t.dashboard.manageDictionary.validationRequired);
      }
      return;
    }

    if (
      validation.value.word.length > WORD_MAX_LENGTH ||
      validation.value.meaning.length > MEANING_MAX_LENGTH
    ) {
      setFormError(t.dashboard.manageDictionary.validationTooLong);
      return;
    }

    const cleanWord = validation.value.word;
    const cleanMeaning = validation.value.meaning;
    const cleanLang = validation.value.languageCode;
    const activeDuplicateEdit =
      canModerate &&
      editingDuplicateMeaning &&
      editingDuplicateMeaning.languageCode === cleanLang &&
      editingDuplicateMeaning.word.trim().toLowerCase() ===
        cleanWord.trim().toLowerCase()
        ? editingDuplicateMeaning
        : null;

    if (activeDuplicateEdit) {
      if (
        cleanMeaning.trim() === activeDuplicateEdit.previousMeaning.trim()
      ) {
        setFormError(t.dashboard.manageDictionary.validationNoChange);
        return;
      }
    } else if (monthlyRemaining !== Infinity && monthlyRemaining <= 0) {
      setFormError(t.dashboard.manageDictionary.quotaReached);
      return;
    }

    const normalizedWord = cleanWord.toUpperCase();
    const submissionType: SubmissionType = activeDuplicateEdit
      ? "EDIT_MEANING"
      : duplicateMatch
      ? "MEANING"
      : "WORD";
    const submittedWord = activeDuplicateEdit
      ? activeDuplicateEdit.word
      : duplicateMatch
      ? duplicateMatch.word
      : normalizedWord;

    setIsSubmitting(true);
    setFormError(null);
    setFastAddSuccess(null);
    try {
      const res = await fetch("/api/dictionary/submissions", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({
          type: submissionType,
          word: submittedWord,
          languageCode: cleanLang,
          meaning: cleanMeaning,
          status: "pending",
          existingWordId:
            activeDuplicateEdit?.existingWordId ??
            duplicateMatch?.existingWordId,
          targetMeaningId: activeDuplicateEdit?.targetMeaningId,
          previousMeaning: activeDuplicateEdit?.previousMeaning,
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setFormError(t.dashboard.manageDictionary.errDatabase);
        return;
      }
      const data = (await res.json()) as SubmissionsApiResponse;
      if (!res.ok || !data.ok) {
        setFormError(mapSubmissionApiError(data.error));
        return;
      }

      applyRegistryPayload(data);
      notifyDictionaryPulseUpdated();
      setPage(1);

      if (continueLoop) {
        setFastAddMode(true);
        setFormWord("");
        setFormMeaning("");
        setDuplicateState(null);
        setEditingDuplicateMeaning(null);
        setFastAddSuccess(
          t.dashboard.manageDictionary.fastAddWordSuccess.replace(
            "{word}",
            submittedWord
          )
        );
        focusWordInput();
      } else {
        setNotice(t.dashboard.manageDictionary.successCreated);
        closeForm();
      }
    } catch {
      setFormError(t.dashboard.manageDictionary.errDatabase);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isSubmitting) return;

    if (formMode === "add") {
      await submitNewEntry(fastAddMode);
      return;
    }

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
        languageCode: effectiveFormLang,
      },
      "manage-dictionary"
    );
    if (!validation.ok) {
      if (validation.errorCode === "unsafe_input") {
        setFormError(t.dashboard.manageDictionary.validationUnsafeInput);
      } else if (validation.errorCode === "too_long") {
        setFormError(t.dashboard.manageDictionary.validationTooLong);
      } else if (validation.errorCode === "invalid_language") {
        setFormError(t.dashboard.manageDictionary.errInvalidLanguage);
      } else {
        setFormError(t.dashboard.manageDictionary.validationRequired);
      }
      return;
    }

    if (
      validation.value.word.length > WORD_MAX_LENGTH ||
      validation.value.meaning.length > MEANING_MAX_LENGTH
    ) {
      setFormError(t.dashboard.manageDictionary.validationTooLong);
      return;
    }

    const cleanWord = validation.value.word;
    const cleanMeaning = validation.value.meaning;
    const cleanLang = validation.value.languageCode;

    if (formMode === "edit" && editingId !== null && existingEditingItem) {
      setIsSubmitting(true);
      setFormError(null);
      try {
        const res = await fetch("/api/dictionary/submissions", {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
          body: JSON.stringify({
            id: editingId,
            languageCode: isEditorialChangeType(existingEditingItem.type)
              ? existingEditingItem.languageCode
              : cleanLang,
            word:
              existingEditingItem.type === "EDIT_MEANING"
                ? existingEditingItem.word
                : cleanWord,
            meaning:
              existingEditingItem.type === "EDIT_WORD"
                ? existingEditingItem.meaning
                : cleanMeaning,
          }),
        });

        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("application/json")) {
          setFormError(t.dashboard.manageDictionary.errDatabase);
          return;
        }
        const data = (await res.json()) as SubmissionsApiResponse;
        if (!res.ok || !data.ok) {
          setFormError(mapSubmissionApiError(data.error));
          return;
        }

        applyRegistryPayload(data);
        notifyDictionaryPulseUpdated();
        setNotice(t.dashboard.manageDictionary.successUpdated);
        closeForm();
      } catch {
        setFormError(t.dashboard.manageDictionary.errDatabase);
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleStatusChange = async (id: number, status: SubmissionStatus) => {
    if (!canModerate || mutatingRowId !== null) return;
    setMutatingRowId(id);
    setActionError(null);
    try {
      const res = await fetch("/api/dictionary/submissions", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({ id, status }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setActionError(t.dashboard.manageDictionary.errDatabase);
        return;
      }
      const data = (await res.json()) as SubmissionsApiResponse;
      if (!res.ok || !data.ok) {
        setActionError(mapSubmissionApiError(data.error));
        return;
      }

      applyRegistryPayload(data);
      setLiveLookupState(null);
      notifyDictionaryPulseUpdated();
      setSelectedIds((prev) => prev.filter((itemId) => itemId !== id));
    } catch {
      setActionError(t.dashboard.manageDictionary.errDatabase);
    } finally {
      setMutatingRowId(null);
    }
  };

  const handleToggleRowSelection = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableFilteredIds);
    }
  };

  const handleBulkStatus = async (nextStatus: "approved" | "declined") => {
    const targetIds = selectedPendingIds;
    if (!canModerate || targetIds.length === 0 || isBulkProcessing) {
      return;
    }
    const idBatches = splitCsvRowsIntoBatches(targetIds, 100);
    const estimatedMs =
      idBatches.length > 1
        ? idBatches.length * 1400
        : estimateBulkOperationMs(targetIds.length);
    const label = t.loading.processingBulk.replace(
      "{count}",
      String(targetIds.length)
    );

    setBulkError(null);
    setActionError(null);
    setBulkCount(targetIds.length);
    setIsBulkProcessing(true);
    setBulkProgress(12);
    setBulkRemainingMs(estimatedMs);
    startTask("manage-dict-bulk", label, estimatedMs);

    if (bulkIntervalRef.current !== null) {
      window.clearInterval(bulkIntervalRef.current);
      bulkIntervalRef.current = null;
    }

    if (idBatches.length === 1) {
      let elapsed = 0;
      bulkIntervalRef.current = window.setInterval(() => {
        elapsed += 60;
        const pct = computeProgressPercent(elapsed, estimatedMs);
        setBulkProgress(pct);
        setBulkRemainingMs(Math.max(0, estimatedMs - elapsed));
        updateTask("manage-dict-bulk", pct, label);
      }, 60);
    }

    let processedCount = 0;
    let totalUpdatedCount = 0;
    let lastData: SubmissionsApiResponse | null = null;
    const startedAt = Date.now();

    try {
      for (let i = 0; i < idBatches.length; i += 1) {
        const batchIds = idBatches[i];
        const isLastBatch = i === idBatches.length - 1;

        const res = await fetch("/api/dictionary/submissions", {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
          body: JSON.stringify({
            ids: batchIds,
            status: nextStatus,
            includeRegistryPayload: isLastBatch,
          }),
        });

        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("application/json")) {
          throw new Error(t.dashboard.manageDictionary.errDatabase);
        }
        const data = (await res.json()) as SubmissionsApiResponse;
        if (!res.ok || !data.ok) {
          throw new Error(mapSubmissionApiError(data.error));
        }

        processedCount += batchIds.length;
        totalUpdatedCount += data.updatedCount ?? batchIds.length;
        lastData = data;

        if (idBatches.length > 1) {
          const pct = Math.min(
            98,
            Math.max(12, Math.round((processedCount / targetIds.length) * 100))
          );
          const avgBatchMs = (Date.now() - startedAt) / (i + 1);
          const remainingMs = Math.max(
            0,
            Math.round(avgBatchMs * (idBatches.length - (i + 1)))
          );
          setBulkProgress(pct);
          setBulkRemainingMs(remainingMs);
          updateTask("manage-dict-bulk", pct, label);
        }
      }

      if (bulkIntervalRef.current !== null) {
        window.clearInterval(bulkIntervalRef.current);
        bulkIntervalRef.current = null;
      }

      setIsBulkProcessing(false);
      setBulkProgress(100);
      setBulkRemainingMs(0);
      finishTask("manage-dict-bulk");

      if (lastData && Array.isArray(lastData.submissions)) {
        applyRegistryPayload(lastData);
      } else {
        const refreshed = await fetchSubmissionsFromServer();
        if (refreshed.ok) {
          applyRegistryPayload(refreshed.data);
        }
      }
      setLiveLookupState(null);
      notifyDictionaryPulseUpdated();
      setSelectedIds([]);

      if (totalUpdatedCount > 0) {
        const template =
          nextStatus === "approved"
            ? t.dashboard.manageDictionary.bulkApprovedNotice
            : t.dashboard.manageDictionary.bulkDeclinedNotice;
        setNotice(template.replace("{count}", String(totalUpdatedCount)));
      }
    } catch (err) {
      if (bulkIntervalRef.current !== null) {
        window.clearInterval(bulkIntervalRef.current);
        bulkIntervalRef.current = null;
      }
      if (processedCount > 0) {
        const refreshed = await fetchSubmissionsFromServer();
        if (refreshed.ok) {
          applyRegistryPayload(refreshed.data);
        }
        notifyDictionaryPulseUpdated();
        setSelectedIds([]);
      }
      setIsBulkProcessing(false);
      setBulkProgress(0);
      setBulkRemainingMs(0);
      finishTask("manage-dict-bulk");
      setBulkError({
        message:
          err instanceof Error
            ? err.message
            : t.dashboard.manageDictionary.errDatabase,
        action: nextStatus,
      });
    }
  };

  const handleBulkDelete = async () => {
    if (!canModerate || activeSelectedIds.length === 0 || isBulkProcessing) {
      return;
    }

    const targetIds = [...activeSelectedIds];
    const idBatches = splitCsvRowsIntoBatches(targetIds, 100);
    const estimatedMs =
      idBatches.length > 1
        ? idBatches.length * 1400
        : estimateBulkOperationMs(targetIds.length);
    const label = t.loading.processingBulk.replace(
      "{count}",
      String(targetIds.length)
    );

    setShowBulkDeleteConfirm(false);
    setBulkError(null);
    setActionError(null);
    setBulkCount(targetIds.length);
    setIsBulkProcessing(true);
    setBulkProgress(12);
    setBulkRemainingMs(estimatedMs);
    startTask("manage-dict-bulk", label, estimatedMs);

    if (bulkIntervalRef.current !== null) {
      window.clearInterval(bulkIntervalRef.current);
      bulkIntervalRef.current = null;
    }

    if (idBatches.length === 1) {
      let elapsed = 0;
      bulkIntervalRef.current = window.setInterval(() => {
        elapsed += 60;
        const pct = computeProgressPercent(elapsed, estimatedMs);
        setBulkProgress(pct);
        setBulkRemainingMs(Math.max(0, estimatedMs - elapsed));
        updateTask("manage-dict-bulk", pct, label);
      }, 60);
    }

    let processedCount = 0;
    let totalDeletedCount = 0;
    let lastData: SubmissionsApiResponse | null = null;
    const startedAt = Date.now();

    try {
      for (let i = 0; i < idBatches.length; i += 1) {
        const batchIds = idBatches[i];
        const isLastBatch = i === idBatches.length - 1;

        const res = await fetch("/api/dictionary/submissions/bulk-delete", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
          body: JSON.stringify({
            ids: batchIds,
            includeRegistryPayload: isLastBatch,
          }),
        });

        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("application/json")) {
          throw new Error(t.dashboard.manageDictionary.errDatabase);
        }
        const data = (await res.json()) as SubmissionsApiResponse;
        if (!res.ok || !data.ok) {
          throw new Error(mapSubmissionApiError(data.error));
        }

        processedCount += batchIds.length;
        totalDeletedCount += data.deletedCount ?? batchIds.length;
        lastData = data;

        if (idBatches.length > 1) {
          const pct = Math.min(
            98,
            Math.max(12, Math.round((processedCount / targetIds.length) * 100))
          );
          const avgBatchMs = (Date.now() - startedAt) / (i + 1);
          const remainingMs = Math.max(
            0,
            Math.round(avgBatchMs * (idBatches.length - (i + 1)))
          );
          setBulkProgress(pct);
          setBulkRemainingMs(remainingMs);
          updateTask("manage-dict-bulk", pct, label);
        }
      }

      if (bulkIntervalRef.current !== null) {
        window.clearInterval(bulkIntervalRef.current);
        bulkIntervalRef.current = null;
      }

      setIsBulkProcessing(false);
      setBulkProgress(100);
      setBulkRemainingMs(0);
      finishTask("manage-dict-bulk");

      if (lastData && Array.isArray(lastData.submissions)) {
        applyRegistryPayload(lastData);
      } else {
        const refreshed = await fetchSubmissionsFromServer();
        if (refreshed.ok) {
          applyRegistryPayload(refreshed.data);
        }
      }
      setLiveLookupState(null);
      notifyDictionaryPulseUpdated();
      setSelectedIds([]);

      if (totalDeletedCount > 0) {
        setNotice(
          t.dashboard.manageDictionary.bulkDeletedNotice.replace(
            "{count}",
            String(totalDeletedCount)
          )
        );
      } else {
        throw new Error(t.dashboard.manageDictionary.errPolicyRequired);
      }
    } catch (err) {
      if (bulkIntervalRef.current !== null) {
        window.clearInterval(bulkIntervalRef.current);
        bulkIntervalRef.current = null;
      }
      if (processedCount > 0) {
        const refreshed = await fetchSubmissionsFromServer();
        if (refreshed.ok) {
          applyRegistryPayload(refreshed.data);
        }
        notifyDictionaryPulseUpdated();
        setSelectedIds([]);
      }
      setIsBulkProcessing(false);
      setBulkProgress(0);
      setBulkRemainingMs(0);
      finishTask("manage-dict-bulk");
      setBulkError({
        message:
          err instanceof Error
            ? err.message
            : t.dashboard.manageDictionary.errDatabase,
        action: "deleted",
      });
    }
  };

  const handleDelete = async (id: number) => {
    if (mutatingRowId !== null) return;
    setMutatingRowId(id);
    setActionError(null);
    try {
      const res = await fetch(`/api/dictionary/submissions?id=${id}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: {
          "X-Requested-With": "XMLHttpRequest",
        },
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setActionError(t.dashboard.manageDictionary.errDatabase);
        return;
      }
      const data = (await res.json()) as SubmissionsApiResponse;
      if (!res.ok || !data.ok) {
        setActionError(mapSubmissionApiError(data.error));
        return;
      }

      applyRegistryPayload(data);
      notifyDictionaryPulseUpdated();
      setSelectedIds((prev) => prev.filter((itemId) => itemId !== id));
    } catch {
      setActionError(t.dashboard.manageDictionary.errDatabase);
    } finally {
      setMutatingRowId(null);
    }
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
    setActionError(null);
    startTask("manage-dict-refresh", t.loading.refreshing, 350);
    try {
      const result = await fetchSubmissionsFromServer();
      if (!result.ok) {
        setLoadError(result.error);
        throw new Error(result.error);
      }
      setLoadError(null);
      applyRegistryPayload(result.data);
      setHasLoaded(true);
    } finally {
      setIsRefreshingList(false);
      finishTask("manage-dict-refresh");
    }
  };

  return (
    <>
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
                : formMode === "import"
                ? t.dashboard.manageDictionary.importTitle
                : formMode === "export"
                ? t.dashboard.manageDictionary.exportTitle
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
                : formMode === "import"
                ? t.dashboard.manageDictionary.importSubtitle
                : formMode === "export"
                ? t.dashboard.manageDictionary.exportSubtitle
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

            {canModerate &&
              formMode !== "add" &&
              formMode !== "edit" &&
              formMode !== "import" &&
              formMode !== "export" && (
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

            {canModerate && formMode === "closed" && (
              <button
                type="button"
                onClick={openImportPanel}
                className="inline-flex h-12 sm:h-11 items-center gap-2 rounded-xl border border-primary/35 bg-surface-light dark:bg-surface-dark hover:border-primary hover:bg-primary/10 px-4 text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Upload className="size-4 shrink-0 text-amber-700 dark:text-primary" />
                <span>{t.dashboard.manageDictionary.importCsvAction}</span>
              </button>
            )}

            {canModerate && formMode === "closed" && (
              <button
                type="button"
                onClick={openExportPanel}
                className="inline-flex h-12 sm:h-11 items-center gap-2 rounded-xl border border-primary/35 bg-surface-light dark:bg-surface-dark hover:border-primary hover:bg-primary/10 px-4 text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="size-4 shrink-0 text-amber-700 dark:text-primary" />
                <span>{t.dashboard.manageDictionary.exportAction}</span>
              </button>
            )}

            {formMode === "closed" && (
              <button
                type="button"
                onClick={openAddForm}
                disabled={
                  monthlyRemaining !== Infinity && monthlyRemaining <= 0
                }
                className="inline-flex h-12 sm:h-11 items-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="size-4" />
                <span>{t.dashboard.manageDictionary.addSubmission}</span>
              </button>
            )}
          </div>
        </div>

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

        {actionError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
              className="inline-flex size-12 sm:size-auto items-center justify-center opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {monthlyRemaining !== Infinity &&
          monthlyRemaining <= 0 &&
          formMode === "closed" && (
            <div className="rounded-xl border border-primary/40 bg-primary/12 px-4 py-3 text-xs sm:text-sm font-medium text-ink-light dark:text-ink-dark">
              {t.dashboard.manageDictionary.quotaReached}
            </div>
          )}

        {/* Lookup Existing Approved Dictionary Panel (Editor Mode) */}
        {formMode === "lookup" ? (
          <div className="space-y-4 max-w-4xl">
            <form
              onSubmit={handleLookupSearch}
              className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 sm:p-6 shadow-sm space-y-4"
            >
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
                  type="submit"
                  disabled={!hasActiveLookupInput || isLookupRangeInvalid}
                  className="inline-flex h-12 sm:h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-ink-light shadow-sm hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Search className="size-4" />
                  <span>{t.dashboard.manageDictionary.lookupSearchAction}</span>
                </button>

                <button
                  type="button"
                  onClick={closeForm}
                  className="inline-flex h-12 sm:h-11 items-center justify-center rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t.dashboard.manageDictionary.cancel}
                </button>
              </div>

              {/* Extensible Editor Lookup Filters */}
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/15 bg-bg-light/65 dark:bg-bg-dark/45 px-3.5 py-2.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink-light/60 dark:text-ink-dark/60">
                  <SlidersHorizontal className="size-3.5 text-amber-700 dark:text-primary" />
                  <span>{t.dashboard.manageDictionary.lookupFiltersLabel}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-ink-light/80 dark:text-ink-dark/80">
                    {t.dashboard.manageDictionary.meaningCountLabel}:
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-xs text-ink-light/70 dark:text-ink-dark/70">
                    <span>{t.dashboard.manageDictionary.meaningCountFrom}</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={`${t.dashboard.manageDictionary.meaningCountLabel} ${t.dashboard.manageDictionary.meaningCountFrom}`}
                      value={lookupMinMeanings}
                      onChange={(e) =>
                        setLookupMinMeanings(
                          e.target.value.replace(/[^\d]/g, "").slice(0, 4)
                        )
                      }
                      placeholder="0"
                      className="w-20 h-9 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-semibold tabular-nums text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-ink-light/70 dark:text-ink-dark/70">
                    <span>{t.dashboard.manageDictionary.meaningCountTo}</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={`${t.dashboard.manageDictionary.meaningCountLabel} ${t.dashboard.manageDictionary.meaningCountTo}`}
                      value={lookupMaxMeanings}
                      onChange={(e) =>
                        setLookupMaxMeanings(
                          e.target.value.replace(/[^\d]/g, "").slice(0, 4)
                        )
                      }
                      placeholder="10"
                      className="w-20 h-9 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-semibold tabular-nums text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                    />
                  </label>
                </div>

                {(hasActiveLookupInput ||
                  lookupLang !== "all" ||
                  submittedLookup !== null) && (
                  <button
                    type="button"
                    onClick={() => {
                      setLookupQuery("");
                      setLookupLang("all");
                      setLookupMinMeanings("");
                      setLookupMaxMeanings("");
                      setSubmittedLookup(null);
                      setLiveLookupState(null);
                      setLookupPage(1);
                    }}
                    className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-semibold text-ink-light/75 dark:text-ink-dark/75 hover:border-primary hover:text-ink-light dark:hover:text-ink-dark cursor-pointer whitespace-nowrap"
                  >
                    <X className="size-3.5" />
                    <span>{t.dashboard.manageDictionary.clearLookupFilters}</span>
                  </button>
                )}
              </div>

              {isLookupRangeInvalid ? (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-amber-800 dark:text-amber-300"
                >
                  {t.dashboard.manageDictionary.lookupInvalidRange}
                </div>
              ) : !lookupRequestKey ? (
                <div className="rounded-xl border border-dashed border-primary/25 px-4 py-8 text-center text-sm text-ink-light/65 dark:text-ink-dark/65">
                  {t.dashboard.manageDictionary.lookupPromptWithFilters}
                </div>
              ) : isSearchingLiveWords ? (
                <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-primary/25 px-4 py-8 text-sm text-ink-light/70 dark:text-ink-dark/70">
                  <Loader2 className="size-4 animate-spin text-primary" />
                  <span>{t.dashboard.manageDictionary.searchingLiveWords}</span>
                </div>
              ) : liveLookupResults.length === 0 ? (
                <div className="rounded-xl border border-dashed border-primary/25 px-4 py-8 text-center text-sm text-ink-light/65 dark:text-ink-dark/65">
                  {t.dashboard.manageDictionary.lookupEmpty}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-ink-light/65 dark:text-ink-dark/65 px-1 tabular-nums">
                    {t.dashboard.manageDictionary.lookupResultsCount.replace(
                      "{count}",
                      String(liveLookupResults.length)
                    )}
                  </div>
                  <div className="divide-y divide-primary/15 border border-primary/20 rounded-xl overflow-hidden bg-bg-light/40 dark:bg-bg-dark/40">
                  {pagedLookupResults.map((entry) => (
                    <div
                      key={`${entry.id}-${entry.languageCode}`}
                      className="p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5 text-sm min-w-0">
                          <span className="text-base font-bold text-ink-light dark:text-ink-dark">
                            {entry.word}
                          </span>
                          <span
                            aria-hidden="true"
                            className="text-ink-light/30 dark:text-ink-dark/30"
                          >
                            ·
                          </span>
                          <span className="font-mono text-xs uppercase text-ink-light/70 dark:text-ink-dark/70">
                            {entry.languageCode}
                          </span>
                          <span
                            aria-hidden="true"
                            className="text-ink-light/30 dark:text-ink-dark/30"
                          >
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
                            <span>
                              {t.dashboard.manageDictionary.renameWordAction}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openStagedChange("DELETE_WORD", entry)
                            }
                            className="inline-flex h-11 sm:h-8 items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/8 px-3 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-500/15 cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="size-3.5" />
                            <span>
                              {t.dashboard.manageDictionary.deleteWordAction}
                            </span>
                          </button>
                        </div>
                      </div>

                      {entry.meanings.length > 0 && (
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
                                    {
                                      t.dashboard.manageDictionary
                                        .modifyMeaningAction
                                    }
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
                                    {
                                      t.dashboard.manageDictionary
                                        .deleteMeaningAction
                                    }
                                  </span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  <PaginationFooter
                    currentPage={safeLookupPage}
                    totalPages={totalLookupPages}
                    pageSize={lookupPageSize}
                    totalResults={totalLookupResults}
                    fromIdx={lookupFromIdx}
                    toIdx={lookupToIdx}
                    showingLabel={t.searchPage.showingResults}
                    perPageLabel={t.searchPage.perPage}
                    previousLabel={t.searchPage.previous}
                    nextLabel={t.searchPage.next}
                    onPageChange={(nextPage) => setLookupPage(nextPage)}
                    onPageSizeChange={handleLookupPageSizeChange}
                  />
                  </div>
                </div>
              )}
            </form>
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
                    maxLength={WORD_MAX_LENGTH}
                    value={formWord}
                    onChange={(e) => {
                      setFormWord(e.target.value);
                      setFormError(null);
                    }}
                    placeholder={
                      t.dashboard.manageDictionary.fieldWordPlaceholder
                    }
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
                    maxLength={MEANING_MAX_LENGTH}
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
                  disabled={isSubmitting}
                  onClick={openLookupPanel}
                  className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {t.dashboard.manageDictionary.cancel}
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleStageEditorialChange("pending")}
                  className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-primary/40 bg-surface-light dark:bg-surface-dark hover:bg-primary/10 px-4 text-sm font-bold text-amber-800 dark:text-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <span>{t.dashboard.manageDictionary.queuePendingAction}</span>
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleStageEditorialChange("approved")}
                  className={`inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold shadow-sm disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                    stagedChangeType === "DELETE_WORD" ||
                    stagedChangeType === "DELETE_MEANING"
                      ? "bg-red-600 hover:bg-red-700 text-white"
                      : "bg-primary hover:bg-primary-hover text-primary-foreground"
                  }`}
                >
                  {isSubmitting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Check className="size-4" />
                  )}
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
        ) : formMode === "import" ? (
          <div className="space-y-4 max-w-4xl">
            {/* CSV File Structure Explanation Card */}
            <div className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-2 text-sm sm:text-base font-bold text-ink-light dark:text-ink-dark">
                  <Info className="size-4 text-amber-700 dark:text-primary shrink-0" />
                  <span>{t.dashboard.manageDictionary.importGuideTitle}</span>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadSampleCsv}
                  className="inline-flex h-10 sm:h-9 items-center gap-1.5 rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-3.5 text-xs font-bold text-amber-800 dark:text-primary hover:border-primary cursor-pointer whitespace-nowrap"
                >
                  <Download className="size-3.5" />
                  <span>{t.dashboard.manageDictionary.importDownloadSample}</span>
                </button>
              </div>

              <p className="text-xs sm:text-sm text-ink-light/80 dark:text-ink-dark/80 leading-relaxed">
                {t.dashboard.manageDictionary.importGuideIntro}
              </p>

              <div className="space-y-1.5">
                <p className="text-xs font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65">
                  {t.dashboard.manageDictionary.importGuideRequiredHeading}
                </p>
                <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-ink-light/80 dark:text-ink-dark/80">
                  <li>{t.dashboard.manageDictionary.importGuideColLanguage}</li>
                  <li>{t.dashboard.manageDictionary.importGuideColWord}</li>
                  <li>{t.dashboard.manageDictionary.importGuideColMeaning}</li>
                  <li>{t.dashboard.manageDictionary.importGuideColUserCreated}</li>
                  <li>{t.dashboard.manageDictionary.importGuideColDateCreated}</li>
                </ul>
              </div>

              <p className="text-xs sm:text-sm text-ink-light/75 dark:text-ink-dark/75">
                {t.dashboard.manageDictionary.importGuideMultiMeanings}
              </p>

              <div className="space-y-1.5">
                <p className="text-xs font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65">
                  {t.dashboard.manageDictionary.importGuideExampleHeading}
                </p>
                <pre className="overflow-x-auto rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark p-3.5 text-xs font-mono text-ink-light/85 dark:text-ink-dark/85 leading-relaxed">
                  {CSV_SAMPLE_CONTENT}
                </pre>
              </div>
            </div>

            {/* CSV Upload, Settings & Preview Card */}
            <div className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 sm:p-6 shadow-sm space-y-5">
              {(csvError ||
                (parsedCsv && !parsedCsv.ok && parsedCsv.headerError)) && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300"
                >
                  {csvError
                    ? csvError
                    : parsedCsv?.headerError === "missing_columns"
                    ? t.dashboard.manageDictionary.importErrMissingColumns
                    : parsedCsv?.headerError === "too_many_rows"
                    ? t.dashboard.manageDictionary.importErrTooManyRows
                    : t.dashboard.manageDictionary.importErrEmpty}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="csv-default-lang"
                    className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                  >
                    {t.dashboard.manageDictionary.importDefaultLangLabel}
                  </label>
                  <select
                    id="csv-default-lang"
                    disabled={isImportingCsv}
                    value={effectiveCsvDefaultLang}
                    onChange={(e) => setCsvDefaultLang(e.target.value)}
                    className="w-full h-11 rounded-xl border border-primary/35 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60 disabled:opacity-60"
                  >
                    {activeLanguages.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.name} ({lang.code.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <span className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark">
                    {t.dashboard.manageDictionary.importModeLabel}
                  </span>
                  <div className="grid grid-cols-1 gap-2">
                    <label
                      className={`inline-flex items-center gap-2 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 py-2 text-xs font-semibold text-ink-light dark:text-ink-dark ${
                        isImportingCsv ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
                      }`}
                    >
                      <input
                        type="radio"
                        name="csv-import-mode"
                        disabled={isImportingCsv}
                        checked={!csvApproveNow}
                        onChange={() => setCsvApproveNow(false)}
                        className="accent-primary"
                      />
                      <span>
                        {t.dashboard.manageDictionary.importModePending}
                      </span>
                    </label>
                    <label
                      className={`inline-flex items-center gap-2 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 py-2 text-xs font-semibold text-ink-light dark:text-ink-dark ${
                        isImportingCsv ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
                      }`}
                    >
                      <input
                        type="radio"
                        name="csv-import-mode"
                        disabled={isImportingCsv}
                        checked={csvApproveNow}
                        onChange={() => setCsvApproveNow(true)}
                        className="accent-primary"
                      />
                      <span>
                        {t.dashboard.manageDictionary.importModeApproved}
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="csv-upload-input"
                  className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.manageDictionary.importFileLabel}
                </label>
                <div
                  onDragEnter={handleCsvDragOver}
                  onDragOver={handleCsvDragOver}
                  onDragLeave={handleCsvDragLeave}
                  onDrop={handleCsvDrop}
                  className={`flex flex-wrap items-center gap-3 rounded-xl border-2 border-dashed p-5 transition-colors ${
                    isImportingCsv
                      ? "border-primary/20 bg-bg-light/50 dark:bg-bg-dark/40 opacity-60"
                      : isCsvDragActive
                      ? "border-primary bg-primary/12 ring-2 ring-primary/35"
                      : "border-primary/35 bg-bg-light/70 dark:bg-bg-dark/60 hover:border-primary/60"
                  }`}
                >
                  <FileSpreadsheet className="size-5 text-amber-700 dark:text-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <input
                      ref={csvFileInputRef}
                      id="csv-upload-input"
                      type="file"
                      disabled={isImportingCsv}
                      accept=".csv,text/csv,.txt"
                      onChange={handleCsvFileChange}
                      className="block w-full text-xs sm:text-sm text-ink-light dark:text-ink-dark file:mr-3 file:rounded-lg file:border file:border-primary/30 file:bg-surface-light dark:file:bg-surface-dark file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-ink-light dark:file:text-ink-dark hover:file:border-primary file:cursor-pointer cursor-pointer disabled:cursor-not-allowed"
                    />
                    <p className="mt-1.5 text-xs text-ink-light/70 dark:text-ink-dark/70 font-medium">
                      {isCsvDragActive
                        ? t.dashboard.manageDictionary.importDropActive
                        : csvFileName
                        ? t.dashboard.manageDictionary.importSelectedFile.replace(
                            "{name}",
                            csvFileName
                          )
                        : t.dashboard.manageDictionary.importFileHint}
                    </p>
                  </div>
                  {csvFileName && !isImportingCsv && (
                    <button
                      type="button"
                      onClick={handleClearCsvFile}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-3 text-xs font-semibold text-ink-light/80 dark:text-ink-dark/80 hover:border-primary cursor-pointer whitespace-nowrap"
                    >
                      <X className="size-3.5" />
                      <span>{t.dashboard.manageDictionary.importClearFile}</span>
                    </button>
                  )}
                </div>
              </div>

              {parsedCsv && parsedCsv.ok && (
                <div className="space-y-3 border-t border-primary/15 pt-4">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs font-bold">
                    <span className="text-ink-light dark:text-ink-dark">
                      {t.dashboard.manageDictionary.importPreviewHeading}:
                    </span>
                    <span className="inline-flex items-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-emerald-800 dark:text-emerald-300 tabular-nums">
                      {t.dashboard.manageDictionary.importValidCount.replace(
                        "{count}",
                        String(parsedCsv.validRows.length)
                      )}
                    </span>
                    {parsedCsv.duplicateCount > 0 && (
                      <span className="inline-flex items-center rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-amber-800 dark:text-primary tabular-nums">
                        {t.dashboard.manageDictionary.importSkippedDupesCount.replace(
                          "{count}",
                          String(parsedCsv.duplicateCount)
                        )}
                      </span>
                    )}
                    {parsedCsv.errors.length > 0 && (
                      <span className="inline-flex items-center rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1 text-red-700 dark:text-red-300 tabular-nums">
                        {t.dashboard.manageDictionary.importInvalidCount.replace(
                          "{count}",
                          String(parsedCsv.errors.length)
                        )}
                      </span>
                    )}
                  </div>

                  {parsedCsv.errors.length > 0 && (
                    <div className="max-h-40 overflow-y-auto rounded-xl border border-red-500/25 bg-red-500/5 p-3 space-y-1 text-xs text-red-700 dark:text-red-300">
                      {parsedCsv.errors.slice(0, 50).map((err) => (
                        <div key={`${err.rowNumber}-${err.reason}`}>
                          <span className="font-bold mr-1.5">
                            {t.dashboard.manageDictionary.importRowErrPrefix.replace(
                              "{row}",
                              String(err.rowNumber)
                            )}
                          </span>
                          {err.rawWord && (
                            <span className="font-mono mr-1.5">
                              [{err.rawWord}]
                            </span>
                          )}
                          <span>{csvRowErrorLabel(err.reason)}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {parsedCsv.validRows.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-light/65 dark:text-ink-dark/65">
                        <p>
                          {t.dashboard.manageDictionary.importPreviewNote
                            .replace(
                              "{shown}",
                              String(Math.min(10, parsedCsv.validRows.length))
                            )
                            .replace(
                              "{total}",
                              String(parsedCsv.validRows.length)
                            )}
                        </p>
                        {parsedCsv.validRows.length > CSV_IMPORT_BATCH_SIZE && (
                          <p className="font-semibold text-amber-800 dark:text-primary tabular-nums">
                            {t.dashboard.manageDictionary.importBatchPlanNote
                              .replace(
                                "{batches}",
                                String(
                                  Math.ceil(
                                    parsedCsv.validRows.length /
                                      CSV_IMPORT_BATCH_SIZE
                                  )
                                )
                              )
                              .replace(
                                "{size}",
                                String(CSV_IMPORT_BATCH_SIZE)
                              )}
                          </p>
                        )}
                      </div>
                      <div className="overflow-x-auto rounded-xl border border-primary/20">
                        <table className="w-full text-left border-collapse text-xs sm:text-sm">
                          <thead>
                            <tr className="bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider">
                              <th className="px-3.5 py-2.5 w-14">#</th>
                              <th className="px-3.5 py-2.5 w-20">
                                {t.dashboard.manageDictionary.colLang}
                              </th>
                              <th className="px-3.5 py-2.5">
                                {t.searchPage.tableWord}
                              </th>
                              <th className="px-3.5 py-2.5">
                                {t.searchPage.tableMeaning}
                              </th>
                              <th className="px-3.5 py-2.5 whitespace-nowrap">
                                {t.dashboard.manageDictionary.importColUserCreated}
                              </th>
                              <th className="px-3.5 py-2.5 whitespace-nowrap">
                                {t.dashboard.manageDictionary.importColDateCreated}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-primary/15">
                            {parsedCsv.validRows.slice(0, 10).map((row) => (
                              <tr
                                key={`${row.rowNumber}-${row.languageCode}-${row.word}`}
                              >
                                <td className="px-3.5 py-2 font-mono text-xs text-ink-light/55 dark:text-ink-dark/55 tabular-nums">
                                  {row.rowNumber}
                                </td>
                                <td className="px-3.5 py-2 font-mono text-xs uppercase text-ink-light/70 dark:text-ink-dark/70">
                                  {row.languageCode}
                                </td>
                                <td className="px-3.5 py-2 font-bold text-ink-light dark:text-ink-dark whitespace-nowrap">
                                  {row.word}
                                </td>
                                <td className="px-3.5 py-2 text-ink-light/85 dark:text-ink-dark/85">
                                  {row.meaning}
                                </td>
                                <td className="px-3.5 py-2 text-xs font-semibold text-ink-light/80 dark:text-ink-dark/80 whitespace-nowrap">
                                  {row.userCreated || user?.nickname || "—"}
                                </td>
                                <td className="px-3.5 py-2 font-mono text-xs text-ink-light/70 dark:text-ink-dark/70 whitespace-nowrap">
                                  {row.dateCreated
                                    ? row.dateCreated.slice(0, 10)
                                    : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {csvImportProgress &&
                (() => {
                  const rawPct =
                    csvImportProgress.totalRows > 0
                      ? Math.round(
                          (csvImportProgress.processedRows /
                            csvImportProgress.totalRows) *
                            100
                        )
                      : 0;
                  const displayPct =
                    csvImportProgress.processedRows === 0
                      ? 8
                      : Math.min(100, Math.max(8, rawPct));
                  const etaLabel =
                    csvImportProgress.estimatedRemainingMs === null
                      ? t.dashboard.manageDictionary.importProgressEstimating
                      : t.dashboard.manageDictionary.importProgressEta.replace(
                          "{seconds}",
                          String(
                            Math.max(
                              1,
                              Math.ceil(
                                csvImportProgress.estimatedRemainingMs / 1000
                              )
                            )
                          )
                        );
                  const savedLabel = csvImportProgress.approveNow
                    ? t.dashboard.manageDictionary.importProgressSavedApproved
                        .replace(
                          "{words}",
                          csvImportProgress.importedWordsCount.toLocaleString()
                        )
                        .replace(
                          "{meanings}",
                          csvImportProgress.importedMeaningsCount.toLocaleString()
                        )
                        .replace(
                          "{skipped}",
                          csvImportProgress.skippedDuplicatesCount.toLocaleString()
                        )
                    : t.dashboard.manageDictionary.importProgressSavedPending
                        .replace(
                          "{count}",
                          csvImportProgress.importedSubmissionsCount.toLocaleString()
                        )
                        .replace(
                          "{skipped}",
                          csvImportProgress.skippedDuplicatesCount.toLocaleString()
                        );

                  return (
                    <div
                      role="status"
                      aria-live="polite"
                      className="rounded-xl border border-primary/35 bg-primary/8 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark">
                          <Loader2 className="size-4 shrink-0 animate-spin text-amber-700 dark:text-primary" />
                          <span className="truncate">
                            {csvImportProgress.cancelling
                              ? t.dashboard.manageDictionary
                                  .importProgressCancelling
                              : t.dashboard.manageDictionary.importProgressTitle.replace(
                                  "{name}",
                                  csvImportProgress.fileName
                                )}
                          </span>
                        </div>
                        <span className="shrink-0 text-sm font-bold text-amber-800 dark:text-primary tabular-nums">
                          {rawPct}%
                        </span>
                      </div>

                      <div
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={rawPct}
                        aria-label={t.dashboard.manageDictionary.importProgressTitle.replace(
                          "{name}",
                          csvImportProgress.fileName
                        )}
                        className="h-3 w-full overflow-hidden rounded-full bg-primary/20"
                      >
                        <div
                          className={`h-full rounded-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none ${
                            csvImportProgress.processedRows === 0
                              ? "animate-pulse motion-reduce:animate-none"
                              : ""
                          }`}
                          style={{ width: `${displayPct}%` }}
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs font-medium text-ink-light/85 dark:text-ink-dark/85 tabular-nums">
                        <span>
                          {t.dashboard.manageDictionary.importProgressRows
                            .replace(
                              "{processed}",
                              csvImportProgress.processedRows.toLocaleString()
                            )
                            .replace(
                              "{total}",
                              csvImportProgress.totalRows.toLocaleString()
                            )}{" "}
                          <span aria-hidden="true" className="opacity-45 mx-1">
                            ·
                          </span>{" "}
                          {t.dashboard.manageDictionary.importProgressBatch
                            .replace(
                              "{current}",
                              String(csvImportProgress.currentBatch)
                            )
                            .replace(
                              "{total}",
                              String(csvImportProgress.totalBatches)
                            )}
                        </span>
                        <span className="text-ink-light/70 dark:text-ink-dark/70">
                          {etaLabel}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-light/75 dark:text-ink-dark/75 tabular-nums">
                        <span>{savedLabel}</span>
                        <span className="text-ink-light/60 dark:text-ink-dark/60">
                          {t.dashboard.manageDictionary.importProgressKeepOpen}
                        </span>
                      </div>
                    </div>
                  );
                })()}

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                {isImportingCsv ? (
                  <button
                    type="button"
                    disabled={csvImportProgress?.cancelling}
                    onClick={handleStopCsvImport}
                    className="inline-flex h-12 sm:h-11 items-center justify-center rounded-xl border border-red-500/35 bg-red-500/10 hover:bg-red-500/20 px-5 text-sm font-bold text-red-700 dark:text-red-300 disabled:opacity-50 cursor-pointer"
                  >
                    {csvImportProgress?.cancelling
                      ? t.dashboard.manageDictionary.importProgressCancelling
                      : t.dashboard.manageDictionary.importStopAction}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={closeForm}
                    className="inline-flex h-12 sm:h-11 items-center justify-center rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer"
                  >
                    {t.dashboard.manageDictionary.cancel}
                  </button>
                )}
                <button
                  type="button"
                  disabled={
                    !parsedCsv?.ok ||
                    parsedCsv.validRows.length === 0 ||
                    isImportingCsv
                  }
                  onClick={handleConfirmCsvImport}
                  className="inline-flex h-12 sm:h-11 items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isImportingCsv ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      <span>
                        {csvImportProgress
                          ? t.dashboard.manageDictionary.importProgressBatch
                              .replace(
                                "{current}",
                                String(csvImportProgress.currentBatch)
                              )
                              .replace(
                                "{total}",
                                String(csvImportProgress.totalBatches)
                              )
                          : t.dashboard.manageDictionary.importImporting}
                      </span>
                    </>
                  ) : (
                    <>
                      <Upload className="size-4" />
                      <span>
                        {t.dashboard.manageDictionary.importConfirmAction.replace(
                          "{count}",
                          String(parsedCsv?.validRows.length ?? 0)
                        )}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        ) : formMode === "export" ? (
          <DictionaryExportPanel
            activeLanguages={activeLanguages}
            availableUsers={submitterSuggestions}
            onClose={closeForm}
            onExportComplete={(fileName) => {
              setNotice(
                t.dashboard.manageDictionary.exportSuccessNotice.replace(
                  "{file}",
                  fileName
                )
              );
              closeForm();
            }}
          />
        ) : formMode === "add" || formMode === "edit" ? (
          <div className="space-y-4 max-w-3xl">
            <form
              onSubmit={handleFormSubmit}
              className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm space-y-4"
            >
              {formMode === "add" && fastAddMode && (
                <div className="flex items-center gap-2.5 rounded-xl border border-primary/30 bg-primary/8 px-3.5 py-2.5 text-xs font-medium text-ink-light/85 dark:text-ink-dark/85">
                  <Zap className="size-4 shrink-0 text-amber-700 dark:text-primary" />
                  <span>{t.dashboard.manageDictionary.fastAddLoopHint}</span>
                </div>
              )}

              {formMode === "add" && fastAddSuccess && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                >
                  <span className="inline-flex items-center gap-2">
                    <Check className="size-4 shrink-0" />
                    <span>{fastAddSuccess}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setFastAddSuccess(null)}
                    aria-label="Dismiss confirmation"
                    className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              )}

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
                  value={effectiveFormLang}
                  disabled={
                    formMode === "edit" && isEditorialChangeType(editingType)
                  }
                  onChange={(e) => {
                    setFormLang(e.target.value);
                    setEditingDuplicateMeaning(null);
                  }}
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
                    ref={wordInputRef}
                    id="sub-word"
                    type="text"
                    autoFocus={formMode === "add"}
                    maxLength={WORD_MAX_LENGTH}
                    value={formWord}
                    onChange={(e) => {
                      const el = e.target;
                      const nextVal =
                        formMode === "add"
                          ? el.value.toUpperCase()
                          : el.value;
                      const start = el.selectionStart;
                      const end = el.selectionEnd;
                      setFormWord(nextVal);
                      if (
                        editingDuplicateMeaning &&
                        nextVal.trim().toLowerCase() !==
                          editingDuplicateMeaning.word.trim().toLowerCase()
                      ) {
                        setEditingDuplicateMeaning(null);
                      }
                      if (
                        formMode === "add" &&
                        start !== null &&
                        end !== null
                      ) {
                        window.requestAnimationFrame(() => {
                          if (document.activeElement === el) {
                            el.setSelectionRange(start, end);
                          }
                        });
                      }
                    }}
                    placeholder={
                      t.dashboard.manageDictionary.fieldWordPlaceholder
                    }
                    className={`w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60 ${
                      formMode === "add" ? "uppercase" : ""
                    }`}
                  />
                </div>
              )}

              {!(formMode === "edit" && editingType === "EDIT_WORD") && (
                <div className="space-y-2">
                  {formMode === "add" && editingDuplicateMeaning && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-900 dark:text-sky-200">
                      <span className="font-medium">
                        {
                          t.dashboard.manageDictionary
                            .editingExistingMeaningHint
                        }
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDuplicateMeaning(null);
                          setFormMeaning("");
                          setFormError(null);
                          focusMeaningInput();
                        }}
                        className="inline-flex h-8 items-center rounded-lg border border-sky-500/35 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-bold text-sky-800 dark:text-sky-200 hover:border-sky-500 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {t.dashboard.manageDictionary.switchToNewMeaning}
                      </button>
                    </div>
                  )}

                  <label
                    htmlFor="sub-meaning"
                    className="block text-xs font-bold text-ink-light dark:text-ink-dark"
                  >
                    {t.dashboard.manageDictionary.fieldMeaning}
                  </label>
                  <textarea
                    ref={meaningInputRef}
                    id="sub-meaning"
                    rows={4}
                    maxLength={MEANING_MAX_LENGTH}
                    value={formMeaning}
                    onChange={(e) => {
                      setFormMeaning(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder={
                      t.dashboard.manageDictionary.fieldMeaningPlaceholder
                    }
                    className="w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-3 pt-2">
                {formMode === "add" ? (
                  <>
                    <button
                      type={fastAddMode ? "submit" : "button"}
                      disabled={
                        isSubmitting ||
                        (!editingDuplicateMeaning &&
                          monthlyRemaining !== Infinity &&
                          monthlyRemaining <= 0)
                      }
                      onClick={
                        fastAddMode ? undefined : () => void submitNewEntry(true)
                      }
                      className={
                        fastAddMode
                          ? "inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                          : "inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-primary/40 bg-surface-light dark:bg-surface-dark hover:border-primary hover:bg-primary/10 px-5 text-sm font-bold text-amber-800 dark:text-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      }
                    >
                      {isSubmitting ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Zap className="size-4" />
                      )}
                      <span>{t.dashboard.manageDictionary.fastAddSubmitNext}</span>
                    </button>
                    <button
                      type={fastAddMode ? "button" : "submit"}
                      disabled={
                        isSubmitting ||
                        (!editingDuplicateMeaning &&
                          monthlyRemaining !== Infinity &&
                          monthlyRemaining <= 0)
                      }
                      onClick={
                        fastAddMode ? () => void submitNewEntry(false) : undefined
                      }
                      className={
                        fastAddMode
                          ? "inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-primary/40 bg-surface-light dark:bg-surface-dark hover:border-primary hover:bg-primary/10 px-5 text-sm font-bold text-amber-800 dark:text-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                          : "inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      }
                    >
                      {isSubmitting ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Check className="size-4" />
                      )}
                      <span>
                        {editingDuplicateMeaning
                          ? t.dashboard.manageDictionary.submitEditedMeaning
                          : duplicateMatch
                          ? t.dashboard.manageDictionary.submitMeaningOnly
                          : t.dashboard.manageDictionary.fastAddDone}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={closeForm}
                      className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary disabled:opacity-50 cursor-pointer"
                    >
                      {t.dashboard.manageDictionary.cancel}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isSubmitting ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Check className="size-4" />
                      )}
                      <span>{t.dashboard.manageDictionary.saveChanges}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={closeForm}
                      className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary disabled:opacity-50 cursor-pointer"
                    >
                      {t.dashboard.manageDictionary.cancel}
                    </button>
                  </>
                )}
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
                          <th className="px-5 py-3 w-1/4">
                            {t.searchPage.tableWord}
                          </th>
                          <th className="px-4 py-3 w-24">
                            {t.searchPage.tableFreq}
                          </th>
                          <th className="px-5 py-3">
                            {t.searchPage.tableMeaning}
                          </th>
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
                            {duplicateMeaningItems.map((item, idx) => {
                              const isSelectedMeaning =
                                editingDuplicateMeaning !== null &&
                                ((item.id !== undefined &&
                                  editingDuplicateMeaning.targetMeaningId ===
                                    item.id) ||
                                  editingDuplicateMeaning.previousMeaning ===
                                    item.meaning);
                              return (
                                <div
                                  key={`${item.id ?? "m"}-${idx}`}
                                  className={`flex items-start justify-between gap-3 ${
                                    idx > 0
                                      ? "pt-2 border-t border-primary/15"
                                      : ""
                                  }`}
                                >
                                  <p className="text-sm text-ink-light/85 dark:text-ink-dark/85 leading-relaxed min-w-0">
                                    {item.meaning}
                                  </p>
                                  {canModerate && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSelectDuplicateMeaningToEdit(
                                          duplicateMatch,
                                          item
                                        )
                                      }
                                      aria-label={`${t.dashboard.manageDictionary.edit}: ${item.meaning}`}
                                      className={`inline-flex h-10 sm:h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                        isSelectedMeaning
                                          ? "border-primary bg-primary/15 text-amber-900 dark:text-primary"
                                          : "border-primary/25 bg-bg-light dark:bg-bg-dark text-ink-light/85 dark:text-ink-dark/85 hover:border-primary hover:text-amber-800 dark:hover:text-primary"
                                      }`}
                                    >
                                      <Pencil className="size-3.5 shrink-0" />
                                      <span>
                                        {t.dashboard.manageDictionary.edit}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              );
                            })}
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
                    placeholder={
                      t.dashboard.manageDictionary.filterUserPlaceholder
                    }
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

            {/* Table / Loading / Error */}
            {loadError && (
              <ErrorRetryPanel
                message={loadError}
                onRetry={() => {
                  setHasLoaded(false);
                  setLoadError(null);
                  void fetchSubmissionsFromServer()
                    .then((result) => {
                      if (!result.ok) {
                        setLoadError(result.error);
                        return;
                      }
                      setLoadError(null);
                      applyRegistryPayload(result.data);
                    })
                    .catch(() => {
                      setLoadError(t.dashboard.manageDictionary.errDatabase);
                    })
                    .finally(() => {
                      setHasLoaded(true);
                    });
                }}
                onDismiss={() => setLoadError(null)}
              />
            )}

            {isLoadingList ? (
              <TableResultsSkeleton
                rows={Math.min(6, pageSize)}
                statusText={
                  isRefreshingList
                    ? t.loading.refreshing
                    : t.dashboard.manageDictionary.loadingSubmissions
                }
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
                    onRetry={() =>
                      bulkError.action === "deleted"
                        ? handleBulkDelete()
                        : handleBulkStatus(bulkError.action)
                    }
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

                {canModerate &&
                  activeSelectedIds.length > 0 &&
                  !isBulkProcessing && (
                    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 rounded-2xl border border-primary/35 bg-primary/10 px-4 py-3 sm:py-2.5">
                      <span className="text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark tabular-nums">
                        {selectableFilteredIds.length > pagedSubmissions.length
                          ? t.dashboard.manageDictionary.bulkSelectedScopeCount
                              .replace("{count}", activeSelectedIds.length.toLocaleString())
                              .replace("{total}", selectableFilteredIds.length.toLocaleString())
                          : t.dashboard.manageDictionary.bulkSelectedCount.replace(
                              "{count}",
                              activeSelectedIds.length.toLocaleString()
                            )}
                      </span>

                      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                        {showBulkStatusActions && (
                          <>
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
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowBulkDeleteConfirm(true)}
                          className="inline-flex h-12 sm:h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 px-3.5 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="size-3.5" />
                          <span>{t.dashboard.manageDictionary.bulkDelete}</span>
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
                                ref={selectAllCheckboxRef}
                                type="checkbox"
                                checked={allFilteredSelected}
                                disabled={selectableFilteredIds.length === 0}
                                onChange={handleToggleSelectAllFiltered}
                                aria-label={t.dashboard.manageDictionary.bulkSelectAllPage.replace(
                                  "{count}",
                                  selectableFilteredIds.length.toLocaleString()
                                )}
                                title={t.dashboard.manageDictionary.bulkSelectAllPage.replace(
                                  "{count}",
                                  selectableFilteredIds.length.toLocaleString()
                                )}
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
                          const isOwner = item.submittedById === user.id;
                          const canEditRow =
                            (canModerate &&
                              (editorMode || item.status === "pending") &&
                              item.type !== "DELETE_WORD" &&
                              item.type !== "DELETE_MEANING") ||
                            (isOwner &&
                              item.status === "pending" &&
                              !isEditorialChangeType(item.type));
                          const canDeleteRow =
                            canModerate ||
                            (isOwner && item.status === "pending");
                          const isRowSelected = activeSelectedIdSet.has(item.id);
                          const isRowMutating = mutatingRowId === item.id;

                          const formattedSubmissionDate =
                            formatSubmissionDateTooltip(item.createdAt, locale);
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
                                    onChange={() =>
                                      handleToggleRowSelection(item.id)
                                    }
                                    aria-label={`${t.dashboard.manageDictionary.bulkSelectRow}: ${item.word}`}
                                    className="size-4 rounded border-primary/40 text-primary focus:ring-primary cursor-pointer"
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
                                {item.type === "EDIT_WORD" &&
                                item.previousWord ? (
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
                                    {
                                      t.dashboard.manageDictionary
                                        .deleteTargetAllMeanings
                                    }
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
                                  {deletedAuthorIdSet.has(
                                    item.submittedById
                                  ) && (
                                    <DeletedUserBadge
                                      label={t.dashboard.users.deletedBadge}
                                    />
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  {canModerate && item.status === "pending" && (
                                    <button
                                      type="button"
                                      disabled={isRowMutating}
                                      onClick={() =>
                                        handleStatusChange(item.id, "approved")
                                      }
                                      title={t.dashboard.manageDictionary.approve}
                                      aria-label={
                                        t.dashboard.manageDictionary.approve
                                      }
                                      className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 disabled:opacity-40 cursor-pointer"
                                    >
                                      <Check className="size-4" />
                                    </button>
                                  )}
                                  {canModerate && item.status === "pending" && (
                                    <button
                                      type="button"
                                      disabled={isRowMutating}
                                      onClick={() =>
                                        handleStatusChange(item.id, "declined")
                                      }
                                      title={t.dashboard.manageDictionary.decline}
                                      aria-label={
                                        t.dashboard.manageDictionary.decline
                                      }
                                      className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-red-700 dark:text-red-300 hover:bg-red-500/15 disabled:opacity-40 cursor-pointer"
                                    >
                                      <X className="size-4" />
                                    </button>
                                  )}
                                  {canEditRow && (
                                    <button
                                      type="button"
                                      disabled={isRowMutating}
                                      onClick={() => openEditForm(item)}
                                      title={t.dashboard.manageDictionary.edit}
                                      aria-label={
                                        t.dashboard.manageDictionary.edit
                                      }
                                      className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-amber-700 dark:text-primary hover:bg-primary/15 disabled:opacity-40 cursor-pointer"
                                    >
                                      <Pencil className="size-4" />
                                    </button>
                                  )}
                                  {canDeleteRow && (
                                    <button
                                      type="button"
                                      disabled={isRowMutating}
                                      onClick={() => handleDelete(item.id)}
                                      title={t.dashboard.manageDictionary.delete}
                                      aria-label={
                                        t.dashboard.manageDictionary.delete
                                      }
                                      className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-ink-light/65 dark:text-ink-dark/65 hover:text-red-600 hover:bg-red-500/15 disabled:opacity-40 cursor-pointer"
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
                    onPageChange={(nextPage) => {
                      setPage(nextPage);
                    }}
                    onPageSizeChange={handlePageSizeChange}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      </PullToRefresh>

      <ResponsiveDialog
        open={showBulkDeleteConfirm && activeSelectedIds.length > 0}
        onClose={() => setShowBulkDeleteConfirm(false)}
        ariaLabelledBy="bulk-delete-confirm-title"
        maxWidthClassName="sm:max-w-md"
        surfaceClassName="border-red-500/35"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-500/15 text-red-600 dark:text-red-400">
              <Trash2 className="size-5" />
            </span>
            <h2
              id="bulk-delete-confirm-title"
              className="text-lg font-bold text-ink-light dark:text-ink-dark"
            >
              {t.dashboard.manageDictionary.bulkDeleteConfirmTitle.replace(
                "{count}",
                activeSelectedIds.length.toLocaleString()
              )}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setShowBulkDeleteConfirm(false)}
            aria-label={t.dashboard.manageDictionary.cancel}
            className="inline-flex size-11 sm:size-9 shrink-0 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <X className="size-4" />
          </button>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-ink-light/75 dark:text-ink-dark/75">
          {t.dashboard.manageDictionary.bulkDeleteConfirmDesc}
        </p>

        <div className="mt-5 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            onClick={() => setShowBulkDeleteConfirm(false)}
            className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap"
          >
            {t.dashboard.manageDictionary.cancel}
          </button>
          <button
            type="button"
            onClick={handleBulkDelete}
            className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 px-5 text-sm font-bold text-white shadow-sm cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="size-4" />
            <span>{t.dashboard.manageDictionary.bulkDelete}</span>
          </button>
        </div>
      </ResponsiveDialog>
    </>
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
