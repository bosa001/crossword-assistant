"use client";

import React, { useMemo, useState } from "react";
import {
  Download,
  FileSpreadsheet,
  Loader2,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { ManualDateInput } from "@/app/components/dashboard/ManualDateInput";
import { SubmissionUserFilter } from "@/app/components/dashboard/SubmissionUserFilter";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import type {
  ExportColumnsMode,
  ExportFormat,
  ExportFrequencyFilter,
  ExportSource,
} from "@/lib/dictionary/exportUtils";
import type {
  Language,
  SubmissionStatus,
  SubmissionType,
} from "@/lib/types/domain";

interface ExportPreviewPayload {
  ok?: boolean;
  error?: string;
  source?: ExportSource;
  totalWords?: number;
  totalRows?: number;
  previewRows?: Array<Record<string, unknown>>;
}

interface DictionaryExportPanelProps {
  activeLanguages: Language[];
  availableUsers?: string[];
  onClose: () => void;
  onExportComplete: (fileName: string) => void;
}

export function DictionaryExportPanel({
  activeLanguages,
  availableUsers = [],
  onClose,
  onExportComplete,
}: DictionaryExportPanelProps) {
  const { locale, t } = useI18n();

  const [source, setSource] = useState<ExportSource>("approved");
  const [format, setFormat] = useState<ExportFormat>("csv_semicolon");
  const [columns, setColumns] = useState<ExportColumnsMode>("standard");
  const [lang, setLang] = useState<string>("all");
  const [query, setQuery] = useState<string>("");
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [userCreatedQuery, setUserCreatedQuery] = useState<string>("");
  const [minLen, setMinLen] = useState<string>("");
  const [maxLen, setMaxLen] = useState<string>("");
  const [minMeanings, setMinMeanings] = useState<string>("");
  const [maxMeanings, setMaxMeanings] = useState<string>("");
  const [freq, setFreq] = useState<ExportFrequencyFilter>("all");
  const [subStatus, setSubStatus] = useState<"all" | SubmissionStatus>("all");
  const [subType, setSubType] = useState<"all" | SubmissionType>("all");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");

  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    source: ExportSource;
    totalWords: number;
    totalRows: number;
    previewRows: Array<Record<string, unknown>>;
  } | null>(null);

  const isLengthRangeInvalid = useMemo(() => {
    if (source !== "approved") return false;
    const minVal = minLen.trim() ? Number(minLen.trim()) : undefined;
    const maxVal = maxLen.trim() ? Number(maxLen.trim()) : undefined;
    if (minVal !== undefined && (minVal < 1 || minVal > 64)) return true;
    if (maxVal !== undefined && (maxVal < 1 || maxVal > 64)) return true;
    if (minVal !== undefined && maxVal !== undefined && minVal > maxVal) {
      return true;
    }
    return false;
  }, [source, minLen, maxLen]);

  const isMeaningRangeInvalid = useMemo(() => {
    if (source !== "approved") return false;
    const minVal = minMeanings.trim() ? Number(minMeanings.trim()) : undefined;
    const maxVal = maxMeanings.trim() ? Number(maxMeanings.trim()) : undefined;
    if (minVal !== undefined && maxVal !== undefined && minVal > maxVal) {
      return true;
    }
    return false;
  }, [source, minMeanings, maxMeanings]);

  const isDateRangeInvalid = useMemo(() => {
    if (source !== "submissions") return false;
    return Boolean(dateFrom && dateTo && dateFrom > dateTo);
  }, [source, dateFrom, dateTo]);

  const hasInvalidFilters =
    isLengthRangeInvalid || isMeaningRangeInvalid || isDateRangeInvalid;

  const invalidatePreview = () => {
    setPreviewData(null);
    setExportError(null);
  };

  const buildParams = (preview: boolean) => {
    const params = new URLSearchParams({
      source,
      format,
      columns,
      lang,
    });
    if (query.trim()) params.set("q", query.trim());
    if (selectedUsers.length > 0) {
      params.set("users", selectedUsers.join(","));
    }
    if (userCreatedQuery.trim()) {
      params.set("userQuery", userCreatedQuery.trim());
    }
    if (source === "approved") {
      if (minLen.trim()) params.set("minLen", minLen.trim());
      if (maxLen.trim()) params.set("maxLen", maxLen.trim());
      if (minMeanings.trim()) params.set("minMeanings", minMeanings.trim());
      if (maxMeanings.trim()) params.set("maxMeanings", maxMeanings.trim());
      if (freq !== "all") params.set("freq", freq);
    } else {
      if (subStatus !== "all") params.set("status", subStatus);
      if (subType !== "all") params.set("type", subType);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
    }
    if (preview) params.set("preview", "1");
    return params;
  };

  const mapExportError = (code?: string): string => {
    switch (code) {
      case "unsafe_input":
        return t.dashboard.manageDictionary.validationUnsafeInput;
      case "invalid_length_range":
        return t.dashboard.manageDictionary.exportInvalidLengthRange;
      case "invalid_meaning_range":
        return t.dashboard.manageDictionary.lookupInvalidRange;
      case "moderator_required":
      case "unauthorized":
        return t.dashboard.manageDictionary.errPermissionDenied;
      default:
        return t.dashboard.manageDictionary.errDatabase;
    }
  };

  const handlePreview = async () => {
    if (hasInvalidFilters || isPreviewing || isDownloading) return;
    setIsPreviewing(true);
    setExportError(null);
    try {
      const params = buildParams(true);
      const res = await fetch(`/api/dictionary/export?${params.toString()}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setExportError(t.dashboard.manageDictionary.errDatabase);
        return;
      }
      const data = (await res.json()) as ExportPreviewPayload;
      if (!res.ok || !data.ok) {
        setExportError(mapExportError(data.error));
        return;
      }
      setPreviewData({
        source: data.source ?? source,
        totalWords: data.totalWords ?? 0,
        totalRows: data.totalRows ?? 0,
        previewRows: Array.isArray(data.previewRows) ? data.previewRows : [],
      });
    } catch {
      setExportError(t.dashboard.manageDictionary.errDatabase);
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleDownload = async () => {
    if (hasInvalidFilters || isDownloading || isPreviewing) return;
    setIsDownloading(true);
    setExportError(null);
    try {
      const params = buildParams(false);
      const res = await fetch(`/api/dictionary/export?${params.toString()}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!res.ok) {
        if (contentType.includes("application/json")) {
          const data = (await res.json()) as ExportPreviewPayload;
          setExportError(mapExportError(data.error));
        } else {
          setExportError(t.dashboard.manageDictionary.errDatabase);
        }
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") ?? "";
      const fileMatch = disposition.match(/filename="([^"]+)"/i);
      const fallbackExt = format === "json" ? "json" : "csv";
      const fileName =
        fileMatch?.[1] ||
        `crossword-${source === "submissions" ? "submissions" : "dictionary"}-${lang}.${fallbackExt}`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      onExportComplete(fileName);
    } catch {
      setExportError(t.dashboard.manageDictionary.errDatabase);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleResetFilters = () => {
    setLang("all");
    setQuery("");
    setSelectedUsers([]);
    setUserCreatedQuery("");
    setMinLen("");
    setMaxLen("");
    setMinMeanings("");
    setMaxMeanings("");
    setFreq("all");
    setSubStatus("all");
    setSubType("all");
    setDateFrom("");
    setDateTo("");
    invalidatePreview();
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-5 sm:p-6 shadow-sm space-y-5">
        {exportError && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300"
          >
            {exportError}
          </div>
        )}

        {/* Export Source Selection */}
        <div className="space-y-2">
          <span className="block text-xs font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65">
            {t.dashboard.manageDictionary.exportSourceLabel}
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label
              className={`flex items-start gap-2.5 rounded-xl border p-3.5 cursor-pointer transition-colors ${
                source === "approved"
                  ? "border-primary bg-primary/10"
                  : "border-primary/25 bg-bg-light dark:bg-bg-dark hover:border-primary/60"
              }`}
            >
              <input
                type="radio"
                name="export-source"
                checked={source === "approved"}
                onChange={() => {
                  setSource("approved");
                  invalidatePreview();
                }}
                className="mt-0.5 accent-primary"
              />
              <div>
                <p className="text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark">
                  {t.dashboard.manageDictionary.exportSourceApproved}
                </p>
                <p className="mt-0.5 text-xs text-ink-light/70 dark:text-ink-dark/70">
                  {t.dashboard.manageDictionary.exportSourceApprovedDesc}
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-2.5 rounded-xl border p-3.5 cursor-pointer transition-colors ${
                source === "submissions"
                  ? "border-primary bg-primary/10"
                  : "border-primary/25 bg-bg-light dark:bg-bg-dark hover:border-primary/60"
              }`}
            >
              <input
                type="radio"
                name="export-source"
                checked={source === "submissions"}
                onChange={() => {
                  setSource("submissions");
                  invalidatePreview();
                }}
                className="mt-0.5 accent-primary"
              />
              <div>
                <p className="text-xs sm:text-sm font-bold text-ink-light dark:text-ink-dark">
                  {t.dashboard.manageDictionary.exportSourceSubmissions}
                </p>
                <p className="mt-0.5 text-xs text-ink-light/70 dark:text-ink-dark/70">
                  {t.dashboard.manageDictionary.exportSourceSubmissionsDesc}
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Filters */}
        <div className="rounded-xl border border-primary/20 bg-bg-light/65 dark:bg-bg-dark/45 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65">
              <SlidersHorizontal className="size-3.5 text-amber-700 dark:text-primary" />
              <span>{t.dashboard.manageDictionary.exportFiltersHeading}</span>
            </div>

            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-semibold text-ink-light/75 dark:text-ink-dark/75 hover:border-primary cursor-pointer"
            >
              <X className="size-3.5" />
              <span>{t.dashboard.manageDictionary.clearLookupFilters}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="export-lang"
                className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
              >
                {t.dashboard.manageDictionary.filterLangLabel}
              </label>
              <select
                id="export-lang"
                value={lang}
                onChange={(e) => {
                  setLang(e.target.value);
                  invalidatePreview();
                }}
                className="w-full h-11 rounded-xl border border-primary/25 bg-surface-light dark:bg-surface-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
              >
                <option value="all">
                  {t.dashboard.manageDictionary.filterLangAll}
                </option>
                {activeLanguages.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name} ({item.code.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="export-query"
                className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
              >
                {t.dashboard.manageDictionary.exportQueryLabel}
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-light/45 dark:text-ink-dark/45" />
                <input
                  id="export-query"
                  type="text"
                  maxLength={100}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    invalidatePreview();
                  }}
                  placeholder={t.dashboard.manageDictionary.exportQueryPlaceholder}
                  className="w-full h-11 rounded-xl border border-primary/25 bg-surface-light dark:bg-surface-dark pl-9 pr-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>
            </div>
          </div>

          <SubmissionUserFilter
            id="export-filter-user"
            label={t.dashboard.manageDictionary.exportUserCreatedLabel}
            placeholder={t.dashboard.manageDictionary.filterUserPlaceholder}
            emptyLabel={t.dashboard.manageDictionary.filterUserEmpty}
            listLabel={t.forum.mentionListLabel}
            clearLabel={t.dashboard.manageDictionary.clearLookupFilters}
            availableNicknames={availableUsers}
            selectedNicknames={selectedUsers}
            query={userCreatedQuery}
            onChangeSelected={(next) => {
              setSelectedUsers(next);
              invalidatePreview();
            }}
            onChangeQuery={(next) => {
              setUserCreatedQuery(next);
              invalidatePreview();
            }}
          />

          {source === "approved" ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <span className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark">
                  {t.dashboard.manageDictionary.exportWordLengthLabel}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`${t.dashboard.manageDictionary.exportWordLengthLabel} ${t.dashboard.manageDictionary.meaningCountFrom}`}
                    value={minLen}
                    onChange={(e) => {
                      setMinLen(e.target.value.replace(/[^\d]/g, "").slice(0, 2));
                      invalidatePreview();
                    }}
                    placeholder="1"
                    className="w-full h-10 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                  <span className="text-xs text-ink-light/60 dark:text-ink-dark/60">
                    –
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`${t.dashboard.manageDictionary.exportWordLengthLabel} ${t.dashboard.manageDictionary.meaningCountTo}`}
                    value={maxLen}
                    onChange={(e) => {
                      setMaxLen(e.target.value.replace(/[^\d]/g, "").slice(0, 2));
                      invalidatePreview();
                    }}
                    placeholder="64"
                    className="w-full h-10 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark">
                  {t.dashboard.manageDictionary.meaningCountLabel}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`${t.dashboard.manageDictionary.meaningCountLabel} ${t.dashboard.manageDictionary.meaningCountFrom}`}
                    value={minMeanings}
                    onChange={(e) => {
                      setMinMeanings(
                        e.target.value.replace(/[^\d]/g, "").slice(0, 3)
                      );
                      invalidatePreview();
                    }}
                    placeholder="1"
                    className="w-full h-10 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                  <span className="text-xs text-ink-light/60 dark:text-ink-dark/60">
                    –
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`${t.dashboard.manageDictionary.meaningCountLabel} ${t.dashboard.manageDictionary.meaningCountTo}`}
                    value={maxMeanings}
                    onChange={(e) => {
                      setMaxMeanings(
                        e.target.value.replace(/[^\d]/g, "").slice(0, 3)
                      );
                      invalidatePreview();
                    }}
                    placeholder="20"
                    className="w-full h-10 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="export-freq"
                  className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.manageDictionary.exportFrequencyLabel}
                </label>
                <select
                  id="export-freq"
                  value={freq}
                  onChange={(e) => {
                    setFreq(e.target.value as ExportFrequencyFilter);
                    invalidatePreview();
                  }}
                  className="w-full h-10 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-3 text-xs font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                >
                  <option value="all">
                    {t.dashboard.manageDictionary.exportFrequencyAll}
                  </option>
                  <option value="high">{t.freqBadge.high}</option>
                  <option value="med">{t.freqBadge.med}</option>
                  <option value="low">{t.freqBadge.low}</option>
                </select>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label
                  htmlFor="export-sub-status"
                  className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.manageDictionary.colStatus}
                </label>
                <select
                  id="export-sub-status"
                  value={subStatus}
                  onChange={(e) => {
                    setSubStatus(e.target.value as "all" | SubmissionStatus);
                    invalidatePreview();
                  }}
                  className="w-full h-10 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-3 text-xs font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
                >
                  <option value="all">
                    {t.dashboard.manageDictionary.filterStatusAll}
                  </option>
                  <option value="pending">
                    {t.dashboard.manageDictionary.statusPending}
                  </option>
                  <option value="approved">
                    {t.dashboard.manageDictionary.statusApproved}
                  </option>
                  <option value="declined">
                    {t.dashboard.manageDictionary.statusDeclined}
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="export-sub-type"
                  className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.manageDictionary.filterTypeLabel}
                </label>
                <select
                  id="export-sub-type"
                  value={subType}
                  onChange={(e) => {
                    setSubType(e.target.value as "all" | SubmissionType);
                    invalidatePreview();
                  }}
                  className="w-full h-10 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-3 text-xs font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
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
                  <option value="EDIT_MEANING">
                    {t.dashboard.manageDictionary.typeEditMeaning}
                  </option>
                  <option value="DELETE_WORD">
                    {t.dashboard.manageDictionary.typeDeleteWord}
                  </option>
                  <option value="DELETE_MEANING">
                    {t.dashboard.manageDictionary.typeDeleteMeaning}
                  </option>
                </select>
              </div>

              <div>
                <ManualDateInput
                  id="export-date-from"
                  label={t.dashboard.manageDictionary.filterDateFromLabel}
                  value={dateFrom}
                  onChange={(next) => {
                    setDateFrom(next);
                    invalidatePreview();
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

              <div>
                <ManualDateInput
                  id="export-date-to"
                  label={t.dashboard.manageDictionary.filterDateToLabel}
                  value={dateTo}
                  onChange={(next) => {
                    setDateTo(next);
                    invalidatePreview();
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
          )}

          {isLengthRangeInvalid && (
            <div
              role="alert"
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300"
            >
              {t.dashboard.manageDictionary.exportInvalidLengthRange}
            </div>
          )}
          {isMeaningRangeInvalid && (
            <div
              role="alert"
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300"
            >
              {t.dashboard.manageDictionary.lookupInvalidRange}
            </div>
          )}
        </div>

        {/* Format & Columns */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="export-format"
              className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
            >
              {t.dashboard.manageDictionary.exportFormatLabel}
            </label>
            <select
              id="export-format"
              value={format}
              onChange={(e) => setFormat(e.target.value as ExportFormat)}
              className="w-full h-11 rounded-xl border border-primary/35 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
            >
              <option value="csv_semicolon">
                {t.dashboard.manageDictionary.exportFormatCsvSemicolon}
              </option>
              <option value="csv_comma">
                {t.dashboard.manageDictionary.exportFormatCsvComma}
              </option>
              <option value="json">
                {t.dashboard.manageDictionary.exportFormatJson}
              </option>
            </select>
          </div>

          {source === "approved" && (
            <div>
              <label
                htmlFor="export-columns"
                className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
              >
                {t.dashboard.manageDictionary.exportColumnsLabel}
              </label>
              <select
                id="export-columns"
                value={columns}
                onChange={(e) =>
                  setColumns(e.target.value as ExportColumnsMode)
                }
                className="w-full h-11 rounded-xl border border-primary/35 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
              >
                <option value="standard">
                  {t.dashboard.manageDictionary.exportColumnsStandard}
                </option>
                <option value="extended">
                  {t.dashboard.manageDictionary.exportColumnsExtended}
                </option>
              </select>
            </div>
          )}
        </div>

        {/* Preview Results */}
        {previewData && (
          <div className="space-y-3 border-t border-primary/15 pt-4">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <FileSpreadsheet className="size-4 text-amber-700 dark:text-primary shrink-0" />
              <span className="text-ink-light dark:text-ink-dark tabular-nums">
                {previewData.totalRows === 0
                  ? t.dashboard.manageDictionary.exportPreviewEmpty
                  : t.dashboard.manageDictionary.exportPreviewSummary
                      .replace("{rows}", String(previewData.totalRows))
                      .replace("{words}", String(previewData.totalWords))}
              </span>
            </div>

            {previewData.previewRows.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
                  {t.dashboard.manageDictionary.exportPreviewNote
                    .replace("{shown}", String(previewData.previewRows.length))
                    .replace("{total}", String(previewData.totalRows))}
                </p>
                <div className="overflow-x-auto rounded-xl border border-primary/20">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider">
                        <th className="px-3.5 py-2.5 w-20">
                          {t.dashboard.manageDictionary.colLang}
                        </th>
                        <th className="px-3.5 py-2.5">
                          {t.searchPage.tableWord}
                        </th>
                        <th className="px-3.5 py-2.5">
                          {t.searchPage.tableMeaning}
                        </th>
                        {previewData.source === "approved" &&
                          columns === "extended" && (
                            <>
                              <th className="px-3.5 py-2.5 whitespace-nowrap">
                                {t.dashboard.manageDictionary.importColUserCreated}
                              </th>
                              <th className="px-3.5 py-2.5 whitespace-nowrap">
                                {t.dashboard.manageDictionary.importColDateCreated}
                              </th>
                            </>
                          )}
                        {previewData.source === "submissions" && (
                          <th className="px-3.5 py-2.5 whitespace-nowrap">
                            {t.dashboard.manageDictionary.colStatus}
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-primary/15">
                      {previewData.previewRows.map((row, idx) => (
                        <tr
                          key={`${String(row.languageCode ?? "")}-${String(row.word ?? "")}-${idx}`}
                        >
                          <td className="px-3.5 py-2 font-mono text-xs uppercase text-ink-light/70 dark:text-ink-dark/70">
                            {String(row.languageCode ?? "")}
                          </td>
                          <td className="px-3.5 py-2 font-bold text-ink-light dark:text-ink-dark whitespace-nowrap">
                            {String(row.word ?? "")}
                          </td>
                          <td className="px-3.5 py-2 text-ink-light/85 dark:text-ink-dark/85">
                            {String(row.meaning ?? "")}
                          </td>
                          {previewData.source === "approved" &&
                            columns === "extended" && (
                              <>
                                <td className="px-3.5 py-2 text-xs font-semibold text-ink-light/80 dark:text-ink-dark/80 whitespace-nowrap">
                                  {String(row.userCreated || "—")}
                                </td>
                                <td className="px-3.5 py-2 font-mono text-xs text-ink-light/70 dark:text-ink-dark/70 whitespace-nowrap">
                                  {row.dateCreated
                                    ? String(row.dateCreated).slice(0, 10)
                                    : "—"}
                                </td>
                              </>
                            )}
                          {previewData.source === "submissions" && (
                            <td className="px-3.5 py-2 text-xs font-semibold uppercase text-ink-light/75 dark:text-ink-dark/75 whitespace-nowrap">
                              {String(row.status ?? "")}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-12 sm:h-11 items-center justify-center rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer"
          >
            {t.dashboard.manageDictionary.cancel}
          </button>

          <button
            type="button"
            disabled={hasInvalidFilters || isPreviewing || isDownloading}
            onClick={handlePreview}
            className="inline-flex h-12 sm:h-11 items-center justify-center gap-2 rounded-xl border border-primary/40 bg-surface-light dark:bg-surface-dark hover:border-primary hover:bg-primary/10 px-4 text-sm font-bold text-amber-800 dark:text-primary disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isPreviewing ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>{t.dashboard.manageDictionary.exportPreviewing}</span>
              </>
            ) : (
              <>
                <Search className="size-4" />
                <span>{t.dashboard.manageDictionary.exportPreviewAction}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={hasInvalidFilters || isDownloading || isPreviewing}
            onClick={handleDownload}
            className="inline-flex h-12 sm:h-11 items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isDownloading ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>{t.dashboard.manageDictionary.exportDownloading}</span>
              </>
            ) : (
              <>
                <Download className="size-4" />
                <span>{t.dashboard.manageDictionary.exportDownloadAction}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
