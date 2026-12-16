"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Eraser,
  Loader2,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { TableResultsSkeleton } from "@/app/components/common/Skeletons";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  DEFAULT_FUZZY_THRESHOLD,
  DEFAULT_ROLLING_WINDOW_DAYS,
  MAX_FUZZY_THRESHOLD,
  MAX_ROLLING_WINDOW_DAYS,
  MIN_FUZZY_THRESHOLD,
  MIN_ROLLING_WINDOW_DAYS,
  getActiveLanguages,
  saveDictionaryConfig,
} from "@/lib/config/dictionaryConfig";
import { lookupInternationalLanguage } from "@/lib/config/languageRegistry";
import { notifyDictionaryPulseUpdated } from "@/lib/dictionary/pulseClient";
import { loadSubmissions, purgeSubmissionsForLanguage, saveSubmissions } from "@/lib/dashboard/store";
import { MAX_LANG_NAME_LENGTH } from "@/lib/security/validation";
import type { Language } from "@/lib/types/domain";

interface LanguageCounts {
  wordCount: number;
  submissionCount: number;
  wotdCount: number;
}

interface RegistryState {
  languages: Language[];
  rollingWindowDays: number;
  countsByCode: Record<string, LanguageCounts>;
}

interface AdminLanguagesApiResponse {
  ok?: boolean;
  error?: string;
  deletedCode?: string;
  fallbackLanguageCode?: string;
  clearedCode?: string;
  clearedWordCount?: number;
  clearedWotdCount?: number;
  registry?: RegistryState;
}

function LanguagesAdminContent() {
  const { user, updateMockRoles } = useAuth();
  const { t } = useI18n();

  const [registry, setRegistry] = useState<RegistryState>({
    languages: [],
    rollingWindowDays: DEFAULT_ROLLING_WINDOW_DAYS,
    countsByCode: {},
  });
  const [hasLoaded, setHasLoaded] = useState<boolean>(false);
  const [isSavingPage, setIsSavingPage] = useState<boolean>(false);
  const [isSavingModal, setIsSavingModal] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isClearingDictionary, setIsClearingDictionary] = useState<boolean>(false);
  const isLoading = Boolean(user?.isSuperadmin) && !hasLoaded;

  const [draftWindowDays, setDraftWindowDays] = useState<string | null>(null);
  const [draftActiveById, setDraftActiveById] = useState<Record<number, boolean>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<number | undefined>(undefined);
  const [fieldCode, setFieldCode] = useState<string>("");
  const [fieldName, setFieldName] = useState<string>("");
  const [fieldNativeName, setFieldNativeName] = useState<string>("");
  const [fieldMedThreshold, setFieldMedThreshold] = useState<string>("45");
  const [fieldHighThreshold, setFieldHighThreshold] = useState<string>("120");
  const [fieldFuzzyThreshold, setFieldFuzzyThreshold] = useState<string>(
    String(DEFAULT_FUZZY_THRESHOLD)
  );
  const [fieldIsActive, setFieldIsActive] = useState<boolean>(true);
  const [autoPopulatedName, setAutoPopulatedName] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Two-step language deletion state
  const [deleteTarget, setDeleteTarget] = useState<Language | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [finalConfirmAnswer, setFinalConfirmAnswer] = useState<"no" | "yes">("no");
  const [deleteCounts, setDeleteCounts] = useState<LanguageCounts>({
    wordCount: 0,
    submissionCount: 0,
    wotdCount: 0,
  });

  // Two-step clear dictionary (words, meanings & WOTD) state
  const [clearTarget, setClearTarget] = useState<Language | null>(null);
  const [clearStep, setClearStep] = useState<1 | 2>(1);
  const [clearFinalAnswer, setClearFinalAnswer] = useState<"no" | "yes">("no");
  const [clearCounts, setClearCounts] = useState<LanguageCounts>({
    wordCount: 0,
    submissionCount: 0,
    wotdCount: 0,
  });

  const syncToClientConfig = useCallback((nextRegistry: RegistryState) => {
    saveDictionaryConfig({
      languages: nextRegistry.languages,
      rollingWindowDays: nextRegistry.rollingWindowDays,
      deletedLanguageCodes: [],
    });
  }, []);

  const mapApiErrorMessage = useCallback(
    (code?: string): string => {
      switch (code) {
        case "invalid_code":
          return t.dashboard.languages.errInvalidCode;
        case "unrecognized_code":
          return t.dashboard.languages.errUnrecognizedCode;
        case "duplicate_code":
          return t.dashboard.languages.errDuplicateCode;
        case "invalid_fields":
          return t.dashboard.languages.errInvalidFields;
        case "too_long":
          return t.dashboard.languages.errTooLong;
        case "unsafe_input":
          return t.dashboard.languages.errUnsafeInput;
        case "invalid_thresholds":
          return t.dashboard.languages.errInvalidThresholds;
        case "invalid_fuzzy_threshold":
          return t.dashboard.languages.errInvalidFuzzyThreshold;
        case "invalid_window":
          return t.dashboard.languages.errInvalidWindow;
        case "last_active":
          return t.dashboard.languages.errLastActive;
        case "last_language":
          return t.dashboard.languages.errLastLanguage;
        case "superadmin_required":
        case "unauthorized":
          return t.dashboard.languages.accessDeniedDesc;
        case "supabase_not_configured":
          return t.auth.validation.supabaseNotConfigured;
        case "schema_mismatch":
          return t.dashboard.languages.errSchemaMismatch;
        default:
          return t.dashboard.languages.errDatabase;
      }
    },
    [t]
  );

  const fetchRegistryPayload = useCallback(async () => {
    const res = await fetch("/api/admin/languages", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return { ok: false as const, error: t.dashboard.languages.errDatabase };
    }
    const data = (await res.json()) as AdminLanguagesApiResponse;
    if (!res.ok || !data.ok || !data.registry) {
      return { ok: false as const, error: mapApiErrorMessage(data.error) };
    }
    return { ok: true as const, registry: data.registry };
  }, [mapApiErrorMessage, t.dashboard.languages.errDatabase]);

  useEffect(() => {
    if (!user?.isSuperadmin) return;
    let active = true;
    fetchRegistryPayload()
      .then((result) => {
        if (!active) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setRegistry(result.registry);
        syncToClientConfig(result.registry);
      })
      .catch(() => {
        if (!active) return;
        setError(t.dashboard.languages.errDatabase);
      })
      .finally(() => {
        if (active) setHasLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [
    user?.isSuperadmin,
    fetchRegistryPayload,
    syncToClientConfig,
    t.dashboard.languages.errDatabase,
  ]);

  if (!user) return null;

  if (!user.isSuperadmin) {
    return (
      <div className="max-w-lg rounded-2xl border border-red-500/30 bg-surface-light dark:bg-surface-dark p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
          <ShieldAlert className="size-6" />
        </div>
        <h1 className="text-xl font-bold text-ink-light dark:text-ink-dark">
          {t.dashboard.languages.accessDeniedTitle}
        </h1>
        <p className="mt-2 text-sm text-ink-light/70 dark:text-ink-dark/70">
          {t.dashboard.languages.accessDeniedDesc}
        </p>
      </div>
    );
  }

  const baseLanguages = registry.languages;
  const baseWindowDays = registry.rollingWindowDays;

  const displayedLanguages = baseLanguages.map((lang) =>
    Object.prototype.hasOwnProperty.call(draftActiveById, lang.id)
      ? { ...lang, isActive: draftActiveById[lang.id] }
      : lang
  );
  const windowInputValue =
    draftWindowDays !== null ? draftWindowDays : String(baseWindowDays);

  const hasActiveOverrides = Object.entries(draftActiveById).some(
    ([idStr, val]) => {
      const orig = baseLanguages.find((l) => l.id === Number(idStr));
      return orig ? orig.isActive !== val : false;
    }
  );
  const hasWindowChange =
    draftWindowDays !== null &&
    draftWindowDays.trim() !== String(baseWindowDays);
  const hasUnsavedChanges = hasActiveOverrides || hasWindowChange;

  const handleSavePageChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPage) return;
    setError(null);
    setNotice(null);

    const trimmedWindow = windowInputValue.trim();
    if (!/^\d+$/.test(trimmedWindow)) {
      setError(t.dashboard.languages.errInvalidWindow);
      return;
    }
    const parsedWindow = Number(trimmedWindow);
    if (
      parsedWindow < MIN_ROLLING_WINDOW_DAYS ||
      parsedWindow > MAX_ROLLING_WINDOW_DAYS
    ) {
      setError(t.dashboard.languages.errInvalidWindow);
      return;
    }

    if (
      displayedLanguages.length > 0 &&
      !displayedLanguages.some((l) => l.isActive)
    ) {
      setError(t.dashboard.languages.errLastActive);
      return;
    }

    setIsSavingPage(true);
    try {
      const res = await fetch("/api/admin/languages", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          rollingWindowDays: parsedWindow,
          activeOverrides: draftActiveById,
        }),
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setError(t.dashboard.languages.errDatabase);
        return;
      }
      const data = (await res.json()) as AdminLanguagesApiResponse;
      if (!res.ok || !data.ok || !data.registry) {
        setError(mapApiErrorMessage(data.error));
        return;
      }
      setRegistry(data.registry);
      syncToClientConfig(data.registry);
      notifyDictionaryPulseUpdated();
      setDraftWindowDays(null);
      setDraftActiveById({});
      setNotice(t.dashboard.languages.savedAll);
    } catch {
      setError(t.dashboard.languages.errDatabase);
    } finally {
      setIsSavingPage(false);
    }
  };

  const handleDiscardPageChanges = () => {
    setDraftWindowDays(null);
    setDraftActiveById({});
    setError(null);
    setNotice(null);
  };

  const handleToggleActive = (langId: number) => {
    setError(null);
    setNotice(null);
    const current = displayedLanguages.find((l) => l.id === langId);
    if (!current) return;
    const nextVal = !current.isActive;
    const origVal = baseLanguages.find((l) => l.id === langId)?.isActive;
    setDraftActiveById((prev) => {
      const next = { ...prev };
      if (origVal === nextVal) {
        delete next[langId];
      } else {
        next[langId] = nextVal;
      }
      return next;
    });
  };

  const openAddModal = () => {
    setEditingId(undefined);
    setFieldCode("");
    setFieldName("");
    setFieldNativeName("");
    setFieldMedThreshold("45");
    setFieldHighThreshold("120");
    setFieldFuzzyThreshold(String(DEFAULT_FUZZY_THRESHOLD));
    setFieldIsActive(true);
    setAutoPopulatedName(null);
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (lang: Language) => {
    setEditingId(lang.id);
    setFieldCode(lang.code);
    setFieldName(lang.name);
    setFieldNativeName(lang.nativeName);
    setFieldMedThreshold(String(lang.freqMedThreshold));
    setFieldHighThreshold(String(lang.freqHighThreshold));
    setFieldFuzzyThreshold(
      String(lang.fuzzyThreshold ?? DEFAULT_FUZZY_THRESHOLD)
    );
    setFieldIsActive(lang.isActive);
    setAutoPopulatedName(null);
    setModalError(null);
    setModalOpen(true);
  };

  const isAddingNew = modalOpen && editingId === undefined;
  const trimmedCode = fieldCode.trim().toLowerCase();
  const codeLookup = isAddingNew
    ? lookupInternationalLanguage(trimmedCode)
    : null;
  const isDuplicateAddCode =
    isAddingNew &&
    trimmedCode.length > 0 &&
    registry.languages.some((l) => l.code.toLowerCase() === trimmedCode);
  const isAddCodeAccepted =
    isAddingNew && Boolean(codeLookup?.ok) && !isDuplicateAddCode;

  const handleModalCodeChange = (nextRawCode: string) => {
    setFieldCode(nextRawCode);
    setModalError(null);
    if (editingId !== undefined) return;

    const lookup = lookupInternationalLanguage(nextRawCode);
    if (lookup.ok) {
      setFieldName(lookup.name);
      setFieldNativeName(lookup.nativeName);
      setAutoPopulatedName(lookup.name);
    } else if (autoPopulatedName !== null) {
      if (fieldName === autoPopulatedName) {
        setFieldName("");
        setFieldNativeName("");
      }
      setAutoPopulatedName(null);
    }
  };

  const handleSaveLanguage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingModal) return;
    setModalError(null);

    const isEditing = editingId !== undefined;
    if (!isEditing) {
      const check = lookupInternationalLanguage(fieldCode);
      if (!check.ok) {
        setModalError(
          check.reason === "invalid_format"
            ? t.dashboard.languages.errInvalidCode
            : t.dashboard.languages.errUnrecognizedCode
        );
        return;
      }
      if (
        registry.languages.some(
          (l) => l.code.toLowerCase() === check.code.toLowerCase()
        )
      ) {
        setModalError(t.dashboard.languages.errDuplicateCode);
        return;
      }
    }

    const med = Number(fieldMedThreshold);
    const high = Number(fieldHighThreshold);
    if (!Number.isFinite(med) || !Number.isFinite(high) || med < 1 || high <= med) {
      setModalError(t.dashboard.languages.errInvalidThresholds);
      return;
    }

    const fuzzyTrimmed = fieldFuzzyThreshold.trim();
    const fuzzy = /^\d+$/.test(fuzzyTrimmed) ? Number(fuzzyTrimmed) : NaN;
    if (
      !Number.isFinite(fuzzy) ||
      fuzzy < MIN_FUZZY_THRESHOLD ||
      fuzzy > MAX_FUZZY_THRESHOLD
    ) {
      setModalError(t.dashboard.languages.errInvalidFuzzyThreshold);
      return;
    }

    setIsSavingModal(true);
    try {
      const endpoint = isEditing
        ? `/api/admin/languages/${editingId}`
        : "/api/admin/languages";
      const res = await fetch(endpoint, {
        method: isEditing ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          code: fieldCode,
          name: fieldName,
          nativeName: fieldNativeName,
          isActive: fieldIsActive,
          freqMedThreshold: med,
          freqHighThreshold: high,
          fuzzyThreshold: fuzzy,
        }),
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setModalError(t.dashboard.languages.errDatabase);
        return;
      }
      const data = (await res.json()) as AdminLanguagesApiResponse;
      if (!res.ok || !data.ok || !data.registry) {
        setModalError(mapApiErrorMessage(data.error));
        return;
      }

      setRegistry(data.registry);
      syncToClientConfig(data.registry);
      notifyDictionaryPulseUpdated();
      if (editingId !== undefined) {
        setDraftActiveById((prev) => {
          if (!Object.prototype.hasOwnProperty.call(prev, editingId)) return prev;
          const next = { ...prev };
          delete next[editingId];
          return next;
        });
      }
      setModalOpen(false);
      setError(null);
      setNotice(t.dashboard.languages.savedLanguage);
    } catch {
      setModalError(t.dashboard.languages.errDatabase);
    } finally {
      setIsSavingModal(false);
    }
  };

  const openDeleteFlow = (lang: Language) => {
    setError(null);
    setNotice(null);

    if (displayedLanguages.length <= 1) {
      setError(t.dashboard.languages.errLastLanguage);
      return;
    }
    const otherActive = displayedLanguages.filter(
      (l) => l.id !== lang.id && l.isActive
    ).length;
    if (lang.isActive && otherActive === 0) {
      setError(t.dashboard.languages.errLastActive);
      return;
    }

    const dbCounts = registry.countsByCode[lang.code] ?? {
      wordCount: 0,
      submissionCount: 0,
      wotdCount: 0,
    };

    setDeleteCounts(dbCounts);
    setDeleteTarget(lang);
    setDeleteStep(1);
    setFinalConfirmAnswer("no");
  };

  const closeDeleteFlow = () => {
    if (isDeleting) return;
    setDeleteTarget(null);
    setDeleteStep(1);
    setFinalConfirmAnswer("no");
  };

  const proceedToFinalWarning = () => {
    setFinalConfirmAnswer("no");
    setDeleteStep(2);
  };

  const handleConfirmDeleteFinal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget || finalConfirmAnswer !== "yes" || isDeleting) return;

    setIsDeleting(true);
    const targetId = deleteTarget.id;
    const deletedName = deleteTarget.name;
    try {
      const res = await fetch(`/api/admin/languages/${targetId}`, {
        method: "DELETE",
        headers: {
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setIsDeleting(false);
        closeDeleteFlow();
        setError(t.dashboard.languages.errDatabase);
        return;
      }
      const data = (await res.json()) as AdminLanguagesApiResponse;
      if (!res.ok || !data.ok || !data.registry) {
        setIsDeleting(false);
        closeDeleteFlow();
        setError(mapApiErrorMessage(data.error));
        return;
      }

      setRegistry(data.registry);
      syncToClientConfig(data.registry);
      notifyDictionaryPulseUpdated();
      setDraftActiveById((prev) => {
        if (!Object.prototype.hasOwnProperty.call(prev, targetId)) {
          return prev;
        }
        const next = { ...prev };
        delete next[targetId];
        return next;
      });

      if (data.deletedCode) {
        const remainingSubs = purgeSubmissionsForLanguage(
          loadSubmissions(),
          data.deletedCode
        );
        saveSubmissions(remainingSubs);

        if (
          user.defaultLanguageCode.toLowerCase() ===
          data.deletedCode.toLowerCase()
        ) {
          const fallback =
            data.fallbackLanguageCode ||
            getActiveLanguages({
              languages: data.registry.languages,
              rollingWindowDays: data.registry.rollingWindowDays,
            })[0]?.code ||
            "en";
          updateMockRoles({ defaultLanguageCode: fallback });
        }
      }

      setIsDeleting(false);
      setDeleteTarget(null);
      setDeleteStep(1);
      setFinalConfirmAnswer("no");
      setError(null);
      setNotice(
        t.dashboard.languages.deletedLanguageSuccess.replace(
          "{language}",
          deletedName
        )
      );
    } catch {
      setIsDeleting(false);
      closeDeleteFlow();
      setError(t.dashboard.languages.errDatabase);
    }
  };

  const openClearFlow = (lang: Language) => {
    setError(null);
    setNotice(null);

    const dbCounts = registry.countsByCode[lang.code] ?? {
      wordCount: 0,
      submissionCount: 0,
      wotdCount: 0,
    };
    if (dbCounts.wordCount === 0 && dbCounts.wotdCount === 0) {
      return;
    }

    setClearCounts(dbCounts);
    setClearTarget(lang);
    setClearStep(1);
    setClearFinalAnswer("no");
  };

  const closeClearFlow = () => {
    if (isClearingDictionary) return;
    setClearTarget(null);
    setClearStep(1);
    setClearFinalAnswer("no");
  };

  const proceedToClearFinalWarning = () => {
    setClearFinalAnswer("no");
    setClearStep(2);
  };

  const handleConfirmClearFinal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clearTarget || clearFinalAnswer !== "yes" || isClearingDictionary) {
      return;
    }

    setIsClearingDictionary(true);
    const targetId = clearTarget.id;
    const clearedName = clearTarget.name;
    try {
      const res = await fetch(`/api/admin/languages/${targetId}/dictionary`, {
        method: "DELETE",
        headers: {
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setIsClearingDictionary(false);
        closeClearFlow();
        setError(t.dashboard.languages.errDatabase);
        return;
      }
      const data = (await res.json()) as AdminLanguagesApiResponse;
      if (!res.ok || !data.ok || !data.registry) {
        setIsClearingDictionary(false);
        closeClearFlow();
        setError(mapApiErrorMessage(data.error));
        return;
      }

      setRegistry(data.registry);
      syncToClientConfig(data.registry);
      notifyDictionaryPulseUpdated();

      const deletedWords = data.clearedWordCount ?? clearCounts.wordCount;
      const deletedWotd = data.clearedWotdCount ?? clearCounts.wotdCount;

      setIsClearingDictionary(false);
      setClearTarget(null);
      setClearStep(1);
      setClearFinalAnswer("no");
      setError(null);
      setNotice(
        t.dashboard.languages.clearedDictionarySuccess
          .replace(/\{language\}/g, clearedName)
          .replace(/\{wordCount\}/g, deletedWords.toLocaleString())
          .replace(/\{wotdCount\}/g, deletedWotd.toLocaleString())
      );
    } catch {
      setIsClearingDictionary(false);
      closeClearFlow();
      setError(t.dashboard.languages.errDatabase);
    }
  };

  const formatLanguageCountCopy = (
    template: string,
    lang: Language,
    counts: LanguageCounts
  ) =>
    template
      .replace(/\{language\}/g, lang.name)
      .replace(/\{code\}/g, lang.code.toUpperCase())
      .replace(/\{wordCount\}/g, counts.wordCount.toLocaleString())
      .replace(/\{submissionCount\}/g, counts.submissionCount.toLocaleString())
      .replace(/\{wotdCount\}/g, counts.wotdCount.toLocaleString());

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {t.dashboard.languages.title}
          </h1>
          <p className="mt-1 text-sm text-ink-light/70 dark:text-ink-dark/70 max-w-2xl">
            {t.dashboard.languages.subtitle}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={openAddModal}
            disabled={isLoading || isSavingPage}
            className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 px-5 text-sm font-bold text-primary-foreground shadow-sm transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="size-4" />
            <span>{t.dashboard.languages.addLanguage}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="inline-flex size-12 sm:size-auto items-center justify-center opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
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

      {isLoading ? (
        <TableResultsSkeleton
          rows={4}
          statusText={t.loading.loadingDashboard}
        />
      ) : (
        <form onSubmit={handleSavePageChanges} className="space-y-6">
          {/* Rolling Window Parameter Card */}
          <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2">
                  <Clock className="size-4 text-primary" />
                  <h2 className="text-base font-bold text-ink-light dark:text-ink-dark">
                    {t.dashboard.languages.windowCardTitle}
                  </h2>
                </div>
                <p className="text-xs sm:text-sm leading-relaxed text-ink-light/70 dark:text-ink-dark/70">
                  {t.dashboard.languages.windowCardDesc}
                </p>
              </div>

              <div className="shrink-0">
                <label
                  htmlFor="rolling-window-days"
                  className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.languages.windowDaysLabel}
                </label>
                <input
                  id="rolling-window-days"
                  type="number"
                  min={MIN_ROLLING_WINDOW_DAYS}
                  max={MAX_ROLLING_WINDOW_DAYS}
                  value={windowInputValue}
                  onChange={(e) => {
                    setError(null);
                    setNotice(null);
                    setDraftWindowDays(e.target.value);
                  }}
                  className="w-full sm:w-36 h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
                <p className="mt-1 text-[11px] text-ink-light/55 dark:text-ink-dark/55 tabular-nums">
                  {t.dashboard.languages.windowDaysHint}
                </p>
              </div>
            </div>
          </section>

          {/* Languages & Thresholds Table */}
          {displayedLanguages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-primary/30 bg-surface-light dark:bg-surface-dark p-10 text-center text-sm text-ink-light/70 dark:text-ink-dark/70 space-y-3">
              <p>{t.dashboard.languages.emptyState}</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider">
                      <th className="px-4 py-3.5 whitespace-nowrap">
                        {t.dashboard.languages.colCode}
                      </th>
                      <th className="px-4 py-3.5 whitespace-nowrap">
                        {t.dashboard.languages.colName}
                      </th>
                      <th className="px-4 py-3.5 whitespace-nowrap">
                        {t.dashboard.languages.colNativeName}
                      </th>
                      <th className="px-4 py-3.5 whitespace-nowrap">
                        {t.dashboard.languages.colStatus}
                      </th>
                      <th className="px-4 py-3.5 whitespace-nowrap">
                        {t.dashboard.languages.colTiersPreview}
                      </th>
                      <th className="px-4 py-3.5 text-right whitespace-nowrap">
                        {t.dashboard.languages.colFuzzyThreshold}
                      </th>
                      <th className="px-4 py-3.5 text-right whitespace-nowrap">
                        {t.dashboard.languages.colWords}
                      </th>
                      <th className="px-4 py-3.5 text-right whitespace-nowrap">
                        {t.dashboard.languages.colActions}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-primary/15 text-sm">
                    {displayedLanguages.map((lang) => {
                      const highMinus = Math.max(
                        lang.freqMedThreshold,
                        lang.freqHighThreshold - 1
                      );
                      const langCounts = registry.countsByCode[lang.code] ?? {
                        wordCount: 0,
                        submissionCount: 0,
                        wotdCount: 0,
                      };
                      const clearDisabled =
                        langCounts.wordCount === 0 && langCounts.wotdCount === 0;
                      const clearTitle = clearDisabled
                        ? t.dashboard.languages.clearDictionaryEmptyHint
                        : t.dashboard.languages.clearDictionary;
                      const isLastLanguage = displayedLanguages.length <= 1;
                      const isLastActive =
                        lang.isActive &&
                        displayedLanguages.filter(
                          (l) => l.id !== lang.id && l.isActive
                        ).length === 0;
                      const deleteDisabled = isLastLanguage || isLastActive;
                      const deleteTitle = isLastLanguage
                        ? t.dashboard.languages.errLastLanguage
                        : isLastActive
                          ? t.dashboard.languages.errLastActive
                          : t.dashboard.languages.deleteLanguage;
                      const isStatusPending = Object.prototype.hasOwnProperty.call(
                        draftActiveById,
                        lang.id
                      );

                      return (
                        <tr
                          key={lang.id}
                          className="hover:bg-primary/5 transition-colors"
                        >
                          <td className="px-4 py-3.5 font-mono text-xs font-bold uppercase text-amber-700 dark:text-primary whitespace-nowrap">
                            {lang.code}
                          </td>
                          <td className="px-4 py-3.5 font-bold text-ink-light dark:text-ink-dark whitespace-nowrap">
                            {lang.name}
                          </td>
                          <td className="px-4 py-3.5 text-ink-light/80 dark:text-ink-dark/80 whitespace-nowrap">
                            {lang.nativeName}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleToggleActive(lang.id)}
                              aria-label={`${t.dashboard.languages.toggleActive} (${lang.code})`}
                              className={`inline-flex items-center gap-1.5 rounded-md border min-h-12 sm:min-h-0 px-3 py-2 sm:px-2.5 sm:py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                lang.isActive
                                  ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                                  : "border-zinc-400/30 bg-zinc-500/10 text-ink-light/65 dark:text-ink-dark/65 hover:border-primary/40"
                              } ${isStatusPending ? "ring-2 ring-amber-500/50" : ""}`}
                            >
                              <span>
                                {lang.isActive
                                  ? t.dashboard.languages.statusActive
                                  : t.dashboard.languages.statusInactive}
                              </span>
                            </button>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-ink-light/70 dark:text-ink-dark/70 tabular-nums whitespace-nowrap">
                            {t.dashboard.languages.tierRuleSummary
                              .replace(/\{med\}/g, String(lang.freqMedThreshold))
                              .replace("{highMinus}", String(highMinus))
                              .replace("{high}", String(lang.freqHighThreshold))}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                            {lang.fuzzyThreshold ?? DEFAULT_FUZZY_THRESHOLD}%
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                            {langCounts.wordCount.toLocaleString()}
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(lang)}
                                aria-label={`Edit ${lang.name}`}
                                title={t.dashboard.languages.editLanguage}
                                className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-amber-700 dark:text-primary hover:bg-primary/15 cursor-pointer"
                              >
                                <Pencil className="size-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openClearFlow(lang)}
                                disabled={clearDisabled}
                                aria-label={`${t.dashboard.languages.clearDictionary}: ${lang.name}`}
                                title={clearTitle}
                                className={`inline-flex size-12 sm:size-8 items-center justify-center rounded-lg transition-colors ${
                                  clearDisabled
                                    ? "opacity-35 cursor-not-allowed text-ink-light/40 dark:text-ink-dark/40"
                                    : "text-amber-700 dark:text-amber-400 hover:bg-amber-500/15 cursor-pointer"
                                }`}
                              >
                                <Eraser className="size-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openDeleteFlow(lang)}
                                disabled={deleteDisabled}
                                aria-label={`${t.dashboard.languages.deleteLanguage}: ${lang.name}`}
                                title={deleteTitle}
                                className={`inline-flex size-12 sm:size-8 items-center justify-center rounded-lg transition-colors ${
                                  deleteDisabled
                                    ? "opacity-35 cursor-not-allowed text-ink-light/40 dark:text-ink-dark/40"
                                    : "text-red-600 dark:text-red-400 hover:bg-red-500/15 cursor-pointer"
                                }`}
                              >
                                <Trash2 className="size-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {hasUnsavedChanges && (
            <div
              role="status"
              className="rounded-xl border border-amber-500/35 bg-amber-500/12 px-4 py-3 text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200"
            >
              {t.dashboard.languages.unsavedChanges}
            </div>
          )}

          {/* Page Save / Cancel Bar */}
          <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-3">
            <button
              type="button"
              onClick={handleDiscardPageChanges}
              disabled={isSavingPage}
              className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 bg-surface-light dark:bg-surface-dark px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {t.dashboard.languages.cancel}
            </button>
            <button
              type="submit"
              disabled={isSavingPage}
              className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 px-6 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer whitespace-nowrap"
            >
              {isSavingPage ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              <span>{t.dashboard.languages.saveChanges}</span>
            </button>
          </div>
        </form>
      )}

      {/* Add / Edit Language Modal */}
      <ResponsiveDialog
        open={modalOpen}
        onClose={() => {
          if (!isSavingModal) setModalOpen(false);
        }}
        ariaLabelledBy="language-modal-title"
        maxWidthClassName="sm:max-w-lg"
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2
            id="language-modal-title"
            className="text-lg font-bold text-ink-light dark:text-ink-dark"
          >
            {editingId !== undefined
              ? t.dashboard.languages.editLanguage
              : t.dashboard.languages.addLanguage}
          </h2>
          <button
            type="button"
            onClick={() => setModalOpen(false)}
            disabled={isSavingModal}
            aria-label="Close"
            className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSaveLanguage} className="space-y-4">
          {modalError && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {modalError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="lang-code"
                className="block text-xs font-bold mb-1"
              >
                {t.dashboard.languages.fieldCode}
              </label>
              <input
                id="lang-code"
                type="text"
                maxLength={8}
                value={fieldCode}
                onChange={(e) => handleModalCodeChange(e.target.value)}
                disabled={editingId !== undefined || isSavingModal}
                placeholder={t.dashboard.languages.fieldCodePlaceholder}
                className={`w-full h-12 sm:h-11 rounded-xl border bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-mono lowercase disabled:opacity-60 focus:outline-none focus:ring-2 ${
                  isAddingNew && isAddCodeAccepted
                    ? "border-emerald-500/60 focus:ring-emerald-500/50"
                    : isAddingNew &&
                        trimmedCode.length >= 2 &&
                        (!codeLookup?.ok || isDuplicateAddCode)
                      ? "border-red-500/60 focus:ring-red-500/50"
                      : "border-primary/25 focus:ring-primary/60"
                }`}
              />
            </div>

            <div>
              <label
                htmlFor="lang-name"
                className="block text-xs font-bold mb-1"
              >
                {t.dashboard.languages.fieldName}
              </label>
              <input
                id="lang-name"
                type="text"
                maxLength={MAX_LANG_NAME_LENGTH + 16}
                value={fieldName}
                onChange={(e) => {
                  setFieldName(e.target.value);
                  setAutoPopulatedName(null);
                }}
                disabled={isSavingModal}
                placeholder={t.dashboard.languages.fieldNamePlaceholder}
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
          </div>

          {isAddingNew && (
            <div className="min-h-[1.25rem]">
              {trimmedCode.length === 0 ? (
                <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                  {t.dashboard.languages.codeRegistryHint}
                </p>
              ) : codeLookup?.ok ? (
                isDuplicateAddCode ? (
                  <p
                    role="status"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-300"
                  >
                    <XCircle className="size-3.5 shrink-0" />
                    <span>{t.dashboard.languages.errDuplicateCode}</span>
                  </p>
                ) : (
                  <p
                    role="status"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                  >
                    <CheckCircle2 className="size-3.5 shrink-0" />
                    <span>
                      {t.dashboard.languages.codeAccepted
                        .replace("{name}", codeLookup.name)
                        .replace("{code}", codeLookup.code)}
                    </span>
                  </p>
                )
              ) : trimmedCode.length >= 2 ? (
                <div
                  role="status"
                  className="flex flex-wrap items-center gap-2 text-xs font-medium text-red-700 dark:text-red-300"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <XCircle className="size-3.5 shrink-0" />
                    <span>
                      {codeLookup?.reason === "non_canonical" &&
                      codeLookup.suggestedCode &&
                      codeLookup.suggestedName
                        ? t.dashboard.languages.codeNonCanonical
                            .replace("{suggested}", codeLookup.suggestedCode)
                            .replace("{name}", codeLookup.suggestedName)
                        : t.dashboard.languages.codeDeclined.replace(
                            "{code}",
                            trimmedCode
                          )}
                    </span>
                  </span>
                  {codeLookup?.reason === "non_canonical" &&
                    codeLookup.suggestedCode && (
                      <button
                        type="button"
                        onClick={() =>
                          handleModalCodeChange(codeLookup.suggestedCode!)
                        }
                        className="inline-flex items-center rounded-md border border-primary/40 bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-ink-light dark:text-ink-dark hover:bg-primary/25 cursor-pointer"
                      >
                        {t.dashboard.languages.useSuggestedCode.replace(
                          "{suggested}",
                          codeLookup.suggestedCode
                        )}
                      </button>
                    )}
                </div>
              ) : (
                <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                  {t.dashboard.languages.codeRegistryHint}
                </p>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="lang-native"
              className="block text-xs font-bold mb-1"
            >
              {t.dashboard.languages.fieldNativeName}
            </label>
            <input
              id="lang-native"
              type="text"
              maxLength={MAX_LANG_NAME_LENGTH + 16}
              value={fieldNativeName}
              onChange={(e) => setFieldNativeName(e.target.value)}
              disabled={isSavingModal}
              placeholder={t.dashboard.languages.fieldNativeNamePlaceholder}
              className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="lang-med-threshold"
                className="block text-xs font-bold mb-1"
              >
                {t.dashboard.languages.fieldMedThreshold}
              </label>
              <input
                id="lang-med-threshold"
                type="number"
                min={1}
                value={fieldMedThreshold}
                onChange={(e) => setFieldMedThreshold(e.target.value)}
                disabled={isSavingModal}
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>

            <div>
              <label
                htmlFor="lang-high-threshold"
                className="block text-xs font-bold mb-1"
              >
                {t.dashboard.languages.fieldHighThreshold}
              </label>
              <input
                id="lang-high-threshold"
                type="number"
                min={2}
                value={fieldHighThreshold}
                onChange={(e) => setFieldHighThreshold(e.target.value)}
                disabled={isSavingModal}
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="lang-fuzzy-threshold"
              className="block text-xs font-bold mb-1"
            >
              {t.dashboard.languages.fieldFuzzyThreshold}
            </label>
            <input
              id="lang-fuzzy-threshold"
              type="number"
              min={MIN_FUZZY_THRESHOLD}
              max={MAX_FUZZY_THRESHOLD}
              value={fieldFuzzyThreshold}
              onChange={(e) => setFieldFuzzyThreshold(e.target.value)}
              disabled={isSavingModal}
              className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
            <p className="mt-1 text-[11px] text-ink-light/65 dark:text-ink-dark/65">
              {t.dashboard.languages.fieldFuzzyThresholdHint}
            </p>
          </div>

          <label className="flex h-12 sm:h-11 items-center gap-2.5 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={fieldIsActive}
              onChange={(e) => setFieldIsActive(e.target.checked)}
              disabled={isSavingModal}
              className="size-5 sm:size-4 rounded border-primary/40 text-primary focus:ring-primary"
            />
            <span>{t.dashboard.languages.fieldIsActive}</span>
          </label>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={isSavingModal}
              className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-4 text-sm font-bold cursor-pointer whitespace-nowrap"
            >
              {t.dashboard.languages.cancel}
            </button>
            <button
              type="submit"
              disabled={isSavingModal || (isAddingNew && !isAddCodeAccepted)}
              className="inline-flex items-center justify-center gap-2 h-12 sm:h-11 w-full sm:w-auto rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isSavingModal && <Loader2 className="size-4 animate-spin" />}
              <span>{t.dashboard.languages.saveLanguage}</span>
            </button>
          </div>
        </form>
      </ResponsiveDialog>

      {/* Two-Step Language Deletion Confirmation Modal */}
      <ResponsiveDialog
        open={Boolean(deleteTarget)}
        onClose={closeDeleteFlow}
        ariaLabelledBy="delete-language-dialog-title"
        maxWidthClassName="sm:max-w-lg"
        surfaceClassName="border-red-500/35"
      >
        {deleteTarget && (
          <>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
                  <AlertTriangle className="size-5" />
                </div>
                <h2
                  id="delete-language-dialog-title"
                  className="text-lg font-bold text-ink-light dark:text-ink-dark"
                >
                  {deleteStep === 1
                    ? t.dashboard.languages.deleteStep1Title
                    : t.dashboard.languages.deleteStep2Title}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeDeleteFlow}
                disabled={isDeleting}
                aria-label="Close"
                className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <X className="size-4" />
              </button>
            </div>

            {deleteStep === 1 ? (
              <div className="space-y-5">
                <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm leading-relaxed text-red-800 dark:text-red-200 tabular-nums">
                  {formatLanguageCountCopy(
                    t.dashboard.languages.deleteStep1Warning,
                    deleteTarget,
                    deleteCounts
                  )}
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-1">
                  <button
                    type="button"
                    onClick={closeDeleteFlow}
                    className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap"
                  >
                    {t.dashboard.languages.deleteStep1No}
                  </button>
                  <button
                    type="button"
                    onClick={proceedToFinalWarning}
                    className="h-12 sm:h-11 w-full sm:w-auto rounded-xl bg-red-600 hover:bg-red-700 px-5 text-sm font-bold text-white shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    {t.dashboard.languages.deleteStep1Yes}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConfirmDeleteFinal} className="space-y-4">
                <div className="rounded-xl border border-red-500/35 bg-red-500/12 p-4 text-sm leading-relaxed text-red-800 dark:text-red-200 tabular-nums">
                  {formatLanguageCountCopy(
                    t.dashboard.languages.deleteStep2Warning,
                    deleteTarget,
                    deleteCounts
                  )}
                </div>

                <fieldset className="space-y-2.5">
                  <legend className="text-sm font-bold text-ink-light dark:text-ink-dark">
                    {formatLanguageCountCopy(
                      t.dashboard.languages.deleteStep2Prompt,
                      deleteTarget,
                      deleteCounts
                    )}
                  </legend>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <label
                      className={`flex h-12 sm:h-11 items-center gap-2.5 rounded-xl border px-3.5 text-sm font-bold cursor-pointer transition-colors ${
                        finalConfirmAnswer === "no"
                          ? "border-primary bg-primary/10 text-ink-light dark:text-ink-dark"
                          : "border-primary/20 bg-bg-light dark:bg-bg-dark text-ink-light/75 dark:text-ink-dark/75"
                      }`}
                    >
                      <input
                        type="radio"
                        name="final-delete-confirm"
                        value="no"
                        checked={finalConfirmAnswer === "no"}
                        onChange={() => setFinalConfirmAnswer("no")}
                        disabled={isDeleting}
                        className="size-5 sm:size-4 text-primary focus:ring-primary"
                      />
                      <span>{t.dashboard.languages.answerNo}</span>
                    </label>

                    <label
                      className={`flex h-12 sm:h-11 items-center gap-2.5 rounded-xl border px-3.5 text-sm font-bold cursor-pointer transition-colors ${
                        finalConfirmAnswer === "yes"
                          ? "border-red-500 bg-red-500/12 text-red-700 dark:text-red-300"
                          : "border-primary/20 bg-bg-light dark:bg-bg-dark text-ink-light/75 dark:text-ink-dark/75"
                      }`}
                    >
                      <input
                        type="radio"
                        name="final-delete-confirm"
                        value="yes"
                        checked={finalConfirmAnswer === "yes"}
                        onChange={() => setFinalConfirmAnswer("yes")}
                        disabled={isDeleting}
                        className="size-5 sm:size-4 text-red-600 focus:ring-red-500"
                      />
                      <span>{t.dashboard.languages.answerYes}</span>
                    </label>
                  </div>

                  <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                    {t.dashboard.languages.deleteStep2MustSelectYes}
                  </p>
                </fieldset>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={closeDeleteFlow}
                    disabled={isDeleting}
                    className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-4 text-sm font-bold text-ink-light dark:text-ink-dark cursor-pointer whitespace-nowrap"
                  >
                    {t.dashboard.languages.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={finalConfirmAnswer !== "yes" || isDeleting}
                    className="inline-flex items-center justify-center gap-2 h-12 sm:h-11 w-full sm:w-auto rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed px-5 text-sm font-bold text-white shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    {isDeleting && <Loader2 className="size-4 animate-spin" />}
                    <span>{t.dashboard.languages.confirmDeleteFinal}</span>
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </ResponsiveDialog>

      {/* Two-Step Clear Dictionary (Live Words, Meanings & WOTD) Confirmation Modal */}
      <ResponsiveDialog
        open={Boolean(clearTarget)}
        onClose={closeClearFlow}
        ariaLabelledBy="clear-dictionary-dialog-title"
        maxWidthClassName="sm:max-w-lg"
        surfaceClassName="border-amber-500/40"
      >
        {clearTarget && (
          <>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
                  <AlertTriangle className="size-5" />
                </div>
                <h2
                  id="clear-dictionary-dialog-title"
                  className="text-lg font-bold text-ink-light dark:text-ink-dark"
                >
                  {clearStep === 1
                    ? t.dashboard.languages.clearStep1Title
                    : t.dashboard.languages.clearStep2Title}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeClearFlow}
                disabled={isClearingDictionary}
                aria-label="Close"
                className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <X className="size-4" />
              </button>
            </div>

            {clearStep === 1 ? (
              <div className="space-y-5">
                <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm leading-relaxed text-red-800 dark:text-red-200 tabular-nums">
                  {formatLanguageCountCopy(
                    t.dashboard.languages.clearStep1Warning,
                    clearTarget,
                    clearCounts
                  )}
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-1">
                  <button
                    type="button"
                    onClick={closeClearFlow}
                    className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap"
                  >
                    {t.dashboard.languages.deleteStep1No}
                  </button>
                  <button
                    type="button"
                    onClick={proceedToClearFinalWarning}
                    className="h-12 sm:h-11 w-full sm:w-auto rounded-xl bg-red-600 hover:bg-red-700 px-5 text-sm font-bold text-white shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    {t.dashboard.languages.deleteStep1Yes}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConfirmClearFinal} className="space-y-4">
                <div className="rounded-xl border border-red-500/35 bg-red-500/12 p-4 text-sm leading-relaxed text-red-800 dark:text-red-200 tabular-nums">
                  {formatLanguageCountCopy(
                    t.dashboard.languages.clearStep2Warning,
                    clearTarget,
                    clearCounts
                  )}
                </div>

                <fieldset className="space-y-2.5">
                  <legend className="text-sm font-bold text-ink-light dark:text-ink-dark">
                    {formatLanguageCountCopy(
                      t.dashboard.languages.clearStep2Prompt,
                      clearTarget,
                      clearCounts
                    )}
                  </legend>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <label
                      className={`flex h-12 sm:h-11 items-center gap-2.5 rounded-xl border px-3.5 text-sm font-bold cursor-pointer transition-colors ${
                        clearFinalAnswer === "no"
                          ? "border-primary bg-primary/10 text-ink-light dark:text-ink-dark"
                          : "border-primary/20 bg-bg-light dark:bg-bg-dark text-ink-light/75 dark:text-ink-dark/75"
                      }`}
                    >
                      <input
                        type="radio"
                        name="final-clear-confirm"
                        value="no"
                        checked={clearFinalAnswer === "no"}
                        onChange={() => setClearFinalAnswer("no")}
                        disabled={isClearingDictionary}
                        className="size-5 sm:size-4 text-primary focus:ring-primary"
                      />
                      <span>{t.dashboard.languages.answerNo}</span>
                    </label>

                    <label
                      className={`flex h-12 sm:h-11 items-center gap-2.5 rounded-xl border px-3.5 text-sm font-bold cursor-pointer transition-colors ${
                        clearFinalAnswer === "yes"
                          ? "border-red-500 bg-red-500/12 text-red-700 dark:text-red-300"
                          : "border-primary/20 bg-bg-light dark:bg-bg-dark text-ink-light/75 dark:text-ink-dark/75"
                      }`}
                    >
                      <input
                        type="radio"
                        name="final-clear-confirm"
                        value="yes"
                        checked={clearFinalAnswer === "yes"}
                        onChange={() => setClearFinalAnswer("yes")}
                        disabled={isClearingDictionary}
                        className="size-5 sm:size-4 text-red-600 focus:ring-red-500"
                      />
                      <span>{t.dashboard.languages.answerYes}</span>
                    </label>
                  </div>

                  <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                    {t.dashboard.languages.deleteStep2MustSelectYes}
                  </p>
                </fieldset>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={closeClearFlow}
                    disabled={isClearingDictionary}
                    className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-4 text-sm font-bold text-ink-light dark:text-ink-dark cursor-pointer whitespace-nowrap"
                  >
                    {t.dashboard.languages.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={clearFinalAnswer !== "yes" || isClearingDictionary}
                    className="inline-flex items-center justify-center gap-2 h-12 sm:h-11 w-full sm:w-auto rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed px-5 text-sm font-bold text-white shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    {isClearingDictionary && (
                      <Loader2 className="size-4 animate-spin" />
                    )}
                    <span>{t.dashboard.languages.confirmClearFinal}</span>
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </ResponsiveDialog>
    </div>
  );
}

export default function LanguagesAdminPage() {
  return (
    <DashboardShell>
      <LanguagesAdminContent />
    </DashboardShell>
  );
}
