"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  MAX_ROLLING_WINDOW_DAYS,
  MIN_ROLLING_WINDOW_DAYS,
  applyLanguagePageDraftsInConfig,
  deleteLanguageInConfig,
  getActiveLanguages,
  getInitialDictionaryConfig,
  saveDictionaryConfig,
  upsertLanguageInConfig,
} from "@/lib/config/dictionaryConfig";
import { useDictionaryConfig } from "@/lib/config/useDictionaryConfig";
import {
  buildMergedSearchWords,
  loadSubmissions,
  purgeSubmissionsForLanguage,
  saveSubmissions,
} from "@/lib/dashboard/store";
import { MOCK_WORDS } from "@/lib/mocks/data";
import { MAX_LANG_NAME_LENGTH } from "@/lib/security/validation";
import type { Language } from "@/lib/types/domain";

function LanguagesAdminContent() {
  const { user, updateMockRoles } = useAuth();
  const { t } = useI18n();
  const config = useDictionaryConfig();

  const [draftResetToDefaults, setDraftResetToDefaults] = useState<boolean>(false);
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
  const [fieldIsActive, setFieldIsActive] = useState<boolean>(true);
  const [modalError, setModalError] = useState<string | null>(null);

  // Two-step language deletion state
  const [deleteTarget, setDeleteTarget] = useState<Language | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [finalConfirmAnswer, setFinalConfirmAnswer] = useState<"no" | "yes">("no");
  const [deleteCounts, setDeleteCounts] = useState<{
    wordCount: number;
    submissionCount: number;
  }>({ wordCount: 0, submissionCount: 0 });

  if (!user) return null;

  if (user.dictionaryRole !== "admin") {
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

  const baseConfig = draftResetToDefaults
    ? getInitialDictionaryConfig()
    : config;
  const displayedLanguages = baseConfig.languages.map((lang) =>
    Object.prototype.hasOwnProperty.call(draftActiveById, lang.id)
      ? { ...lang, isActive: draftActiveById[lang.id] }
      : lang
  );
  const windowInputValue =
    draftWindowDays !== null ? draftWindowDays : String(baseConfig.rollingWindowDays);

  const hasActiveOverrides = Object.entries(draftActiveById).some(
    ([idStr, val]) => {
      const orig = baseConfig.languages.find((l) => l.id === Number(idStr));
      return orig ? orig.isActive !== val : false;
    }
  );
  const hasWindowChange =
    draftWindowDays !== null &&
    draftWindowDays.trim() !== String(baseConfig.rollingWindowDays);
  const hasUnsavedChanges =
    draftResetToDefaults || hasActiveOverrides || hasWindowChange;

  const handleSavePageChanges = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedWindow = windowInputValue.trim();
    if (!/^\d+$/.test(trimmedWindow)) {
      setError(t.dashboard.languages.errInvalidWindow);
      return;
    }

    const res = applyLanguagePageDraftsInConfig(baseConfig, {
      rollingWindowDays: Number(trimmedWindow),
      activeOverrides: draftActiveById,
    });

    if (res.error === "invalid_window") {
      setError(t.dashboard.languages.errInvalidWindow);
      return;
    }
    if (res.error === "last_active") {
      setError(t.dashboard.languages.errLastActive);
      return;
    }

    saveDictionaryConfig(res.config);
    setDraftResetToDefaults(false);
    setDraftWindowDays(null);
    setDraftActiveById({});
    setNotice(t.dashboard.languages.savedAll);
  };

  const handleDiscardPageChanges = () => {
    setDraftResetToDefaults(false);
    setDraftWindowDays(null);
    setDraftActiveById({});
    setError(null);
    setNotice(null);
  };

  const handleResetDefaults = () => {
    setDraftResetToDefaults(true);
    setDraftWindowDays(null);
    setDraftActiveById({});
    setError(null);
    setNotice(t.dashboard.languages.stagedResetNotice);
  };

  const handleToggleActive = (langId: number) => {
    setError(null);
    setNotice(null);
    const current = displayedLanguages.find((l) => l.id === langId);
    if (!current) return;
    const nextVal = !current.isActive;
    const origVal = baseConfig.languages.find((l) => l.id === langId)?.isActive;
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
    setFieldIsActive(true);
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
    setFieldIsActive(lang.isActive);
    setModalError(null);
    setModalOpen(true);
  };

  const handleSaveLanguage = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const res = upsertLanguageInConfig(config, {
      id: editingId,
      code: fieldCode,
      name: fieldName,
      nativeName: fieldNativeName,
      isActive: fieldIsActive,
      freqMedThreshold: Number(fieldMedThreshold),
      freqHighThreshold: Number(fieldHighThreshold),
    });

    if (res.error) {
      switch (res.error) {
        case "invalid_code":
          setModalError(t.dashboard.languages.errInvalidCode);
          return;
        case "duplicate_code":
          setModalError(t.dashboard.languages.errDuplicateCode);
          return;
        case "invalid_fields":
          setModalError(t.dashboard.languages.errInvalidFields);
          return;
        case "too_long":
          setModalError(t.dashboard.languages.errTooLong);
          return;
        case "unsafe_input":
          setModalError(t.dashboard.languages.errUnsafeInput);
          return;
        case "invalid_thresholds":
          setModalError(t.dashboard.languages.errInvalidThresholds);
          return;
        case "last_active":
          setModalError(t.dashboard.languages.errLastActive);
          return;
      }
    }

    saveDictionaryConfig(res.config);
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

    const codeLower = lang.code.trim().toLowerCase();
    const loadedSubmissions = loadSubmissions();
    const wordCount = buildMergedSearchWords(
      MOCK_WORDS,
      loadedSubmissions
    ).filter((w) => w.languageCode.toLowerCase() === codeLower).length;
    const submissionCount = loadedSubmissions.filter(
      (s) => s.languageCode.toLowerCase() === codeLower
    ).length;

    setDeleteCounts({ wordCount, submissionCount });
    setDeleteTarget(lang);
    setDeleteStep(1);
    setFinalConfirmAnswer("no");
  };

  const closeDeleteFlow = () => {
    setDeleteTarget(null);
    setDeleteStep(1);
    setFinalConfirmAnswer("no");
  };

  const proceedToFinalWarning = () => {
    setFinalConfirmAnswer("no");
    setDeleteStep(2);
  };

  const handleConfirmDeleteFinal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget || finalConfirmAnswer !== "yes") return;

    const res = deleteLanguageInConfig(config, deleteTarget.id);
    if (res.error) {
      closeDeleteFlow();
      if (res.error === "last_language") {
        setError(t.dashboard.languages.errLastLanguage);
      } else if (res.error === "last_active") {
        setError(t.dashboard.languages.errLastActive);
      }
      return;
    }

    saveDictionaryConfig(res.config);
    setDraftActiveById((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, deleteTarget.id)) {
        return prev;
      }
      const next = { ...prev };
      delete next[deleteTarget.id];
      return next;
    });

    if (res.deletedCode) {
      const remainingSubs = purgeSubmissionsForLanguage(
        loadSubmissions(),
        res.deletedCode
      );
      saveSubmissions(remainingSubs);

      if (
        user.defaultLanguageCode.toLowerCase() === res.deletedCode.toLowerCase()
      ) {
        const fallback = getActiveLanguages(res.config)[0]?.code || "en";
        updateMockRoles({ defaultLanguageCode: fallback });
      }
    }

    const deletedName = deleteTarget.name;
    closeDeleteFlow();
    setError(null);
    setNotice(
      t.dashboard.languages.deletedLanguageSuccess.replace("{language}", deletedName)
    );
  };

  const formatDeleteCopy = (template: string, lang: Language) =>
    template
      .replace(/\{language\}/g, lang.name)
      .replace(/\{code\}/g, lang.code.toUpperCase())
      .replace(/\{wordCount\}/g, String(deleteCounts.wordCount))
      .replace(/\{submissionCount\}/g, String(deleteCounts.submissionCount));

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
            onClick={handleResetDefaults}
            className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-primary/25 bg-surface-light dark:bg-surface-dark px-4 text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="size-4" />
            <span>{t.dashboard.languages.resetDefaults}</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm transition-all cursor-pointer whitespace-nowrap"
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
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">
                    {t.dashboard.languages.colMedThreshold}
                  </th>
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">
                    {t.dashboard.languages.colHighThreshold}
                  </th>
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.languages.colTiersPreview}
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
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {lang.freqMedThreshold}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {lang.freqHighThreshold}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-ink-light/70 dark:text-ink-dark/70 tabular-nums whitespace-nowrap">
                        {t.dashboard.languages.tierRuleSummary
                          .replace(/\{med\}/g, String(lang.freqMedThreshold))
                          .replace("{highMinus}", String(highMinus))
                          .replace("{high}", String(lang.freqHighThreshold))}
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
            className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 bg-surface-light dark:bg-surface-dark px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap"
          >
            {t.dashboard.languages.cancel}
          </button>
          <button
            type="submit"
            className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-6 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer whitespace-nowrap"
          >
            <Check className="size-4" />
            <span>{t.dashboard.languages.saveChanges}</span>
          </button>
        </div>
      </form>

      {/* Add / Edit Language Modal */}
      <ResponsiveDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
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
                onChange={(e) => setFieldCode(e.target.value)}
                disabled={editingId !== undefined}
                placeholder={t.dashboard.languages.fieldCodePlaceholder}
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-mono lowercase disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-primary/60"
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
                onChange={(e) => setFieldName(e.target.value)}
                placeholder={t.dashboard.languages.fieldNamePlaceholder}
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
          </div>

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
                min={0}
                value={fieldMedThreshold}
                onChange={(e) => setFieldMedThreshold(e.target.value)}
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
                min={1}
                value={fieldHighThreshold}
                onChange={(e) => setFieldHighThreshold(e.target.value)}
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
          </div>

          <label className="flex h-12 sm:h-11 items-center gap-2.5 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={fieldIsActive}
              onChange={(e) => setFieldIsActive(e.target.checked)}
              className="size-5 sm:size-4 rounded border-primary/40 text-primary focus:ring-primary"
            />
            <span>{t.dashboard.languages.fieldIsActive}</span>
          </label>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-4 text-sm font-bold cursor-pointer whitespace-nowrap"
            >
              {t.dashboard.languages.cancel}
            </button>
            <button
              type="submit"
              className="h-12 sm:h-11 w-full sm:w-auto rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer whitespace-nowrap"
            >
              {t.dashboard.languages.saveLanguage}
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
                aria-label="Close"
                className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <X className="size-4" />
              </button>
            </div>

            {deleteStep === 1 ? (
              <div className="space-y-5">
                <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm leading-relaxed text-red-800 dark:text-red-200 tabular-nums">
                  {formatDeleteCopy(
                    t.dashboard.languages.deleteStep1Warning,
                    deleteTarget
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
                  {formatDeleteCopy(
                    t.dashboard.languages.deleteStep2Warning,
                    deleteTarget
                  )}
                </div>

                <fieldset className="space-y-2.5">
                  <legend className="text-sm font-bold text-ink-light dark:text-ink-dark">
                    {formatDeleteCopy(
                      t.dashboard.languages.deleteStep2Prompt,
                      deleteTarget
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
                    className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-4 text-sm font-bold text-ink-light dark:text-ink-dark cursor-pointer whitespace-nowrap"
                  >
                    {t.dashboard.languages.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={finalConfirmAnswer !== "yes"}
                    className="h-12 sm:h-11 w-full sm:w-auto rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed px-5 text-sm font-bold text-white shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    {t.dashboard.languages.confirmDeleteFinal}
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
