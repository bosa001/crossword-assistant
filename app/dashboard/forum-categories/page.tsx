"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Loader2,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { TableResultsSkeleton } from "@/app/components/common/Skeletons";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useDictionaryConfig } from "@/lib/config/useDictionaryConfig";
import {
  loadForumState,
  saveForumState,
  slugifyCategory,
  syncForumCategoriesInState,
} from "@/lib/forum/store";
import {
  MAX_CATEGORY_DESC_LENGTH,
  MAX_CATEGORY_NAME_LENGTH,
  MAX_CATEGORY_SLUG_LENGTH,
  validateCategoryInput,
} from "@/lib/security/validation";
import type { UiLocale } from "@/lib/i18n/types";
import type { ForumCategory, Language } from "@/lib/types/domain";

interface ForumCategoriesRegistryState {
  categories: ForumCategory[];
  topicCountByCategoryId: Record<string, number>;
  languages: Language[];
}

interface AdminForumCategoriesApiResponse {
  ok?: boolean;
  error?: string;
  deletedId?: number;
  category?: ForumCategory;
  registry?: ForumCategoriesRegistryState;
}

function ForumCategoriesAdminContent() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const dictConfig = useDictionaryConfig();

  const [registry, setRegistry] = useState<ForumCategoriesRegistryState>({
    categories: [],
    topicCountByCategoryId: {},
    languages: [],
  });
  const [hasLoaded, setHasLoaded] = useState<boolean>(false);
  const [isSavingModal, setIsSavingModal] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const isLoading = Boolean(user?.isSuperadmin) && !hasLoaded;

  const [languageFilter, setLanguageFilter] = useState<string>(() => locale);
  const [lastSyncedLocale, setLastSyncedLocale] = useState<UiLocale>(locale);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<number | undefined>(undefined);
  const [fieldLanguageCode, setFieldLanguageCode] = useState<string>("en");
  const [fieldSortOrder, setFieldSortOrder] = useState<string>("1");
  const [fieldSlug, setFieldSlug] = useState<string>("");
  const [slugTouched, setSlugTouched] = useState<boolean>(false);
  const [fieldNameEn, setFieldNameEn] = useState<string>("");
  const [fieldDescEn, setFieldDescEn] = useState<string>("");
  const [fieldNameSl, setFieldNameSl] = useState<string>("");
  const [fieldDescSl, setFieldDescSl] = useState<string>("");
  const [modalError, setModalError] = useState<string | null>(null);

  const syncCategoriesToForumStore = useCallback(
    (categories: ForumCategory[]) => {
      if (!Array.isArray(categories) || categories.length === 0) return;
      const current = loadForumState();
      const next = syncForumCategoriesInState(current, categories);
      if (next !== current) {
        saveForumState(next);
      }
    },
    []
  );

  const mapApiErrorMessage = useCallback(
    (code?: string): string => {
      switch (code) {
        case "invalid_fields":
          return t.dashboard.forumCategories.errInvalidFields;
        case "invalid_slug":
          return t.dashboard.forumCategories.errInvalidSlug;
        case "invalid_language":
          return t.dashboard.forumCategories.errInvalidLanguage;
        case "duplicate_slug":
          return t.dashboard.forumCategories.errDuplicateSlug;
        case "in_use":
          return t.dashboard.forumCategories.errInUse;
        case "last_category":
          return t.dashboard.forumCategories.errLastCategory;
        case "too_long":
          return t.dashboard.forumCategories.errTooLong;
        case "unsafe_input":
          return t.dashboard.forumCategories.errUnsafeInput;
        case "superadmin_required":
        case "unauthorized":
          return t.dashboard.forumCategories.accessDeniedDesc;
        case "supabase_not_configured":
          return t.auth.validation.supabaseNotConfigured;
        default:
          return t.dashboard.forumCategories.errDatabase;
      }
    },
    [t]
  );

  const fetchRegistryPayload = useCallback(async () => {
    const res = await fetch("/api/admin/forum-categories", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return { ok: false as const, error: t.dashboard.forumCategories.errDatabase };
    }
    const data = (await res.json()) as AdminForumCategoriesApiResponse;
    if (!res.ok || !data.ok || !data.registry) {
      return { ok: false as const, error: mapApiErrorMessage(data.error) };
    }
    return { ok: true as const, registry: data.registry };
  }, [mapApiErrorMessage, t.dashboard.forumCategories.errDatabase]);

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
        syncCategoriesToForumStore(result.registry.categories);
      })
      .catch(() => {
        if (!active) return;
        setError(t.dashboard.forumCategories.errDatabase);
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
    syncCategoriesToForumStore,
    t.dashboard.forumCategories.errDatabase,
  ]);

  const availableLanguages = useMemo(() => {
    const base =
      registry.languages.length > 0 ? registry.languages : dictConfig.languages;
    const byCode = new Map<string, { code: string; label: string }>();
    for (const lang of base) {
      const code = lang.code.trim().toLowerCase();
      if (!code) continue;
      byCode.set(code, {
        code,
        label: `${lang.name} (${code.toUpperCase()})`,
      });
    }
    for (const cat of registry.categories) {
      const code = (cat.languageCode || "en").trim().toLowerCase();
      if (!byCode.has(code)) {
        byCode.set(code, { code, label: code.toUpperCase() });
      }
    }
    return Array.from(byCode.values());
  }, [registry.languages, registry.categories, dictConfig.languages]);

  if (locale !== lastSyncedLocale) {
    setLastSyncedLocale(locale);
    if (availableLanguages.some((l) => l.code === locale)) {
      setLanguageFilter(locale);
    }
  }

  const effectiveLanguageFilter =
    languageFilter === "all" ||
    availableLanguages.some((l) => l.code === languageFilter)
      ? languageFilter
      : "all";

  const languageLabelByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of availableLanguages) {
      map.set(item.code, item.label);
    }
    return map;
  }, [availableLanguages]);

  const filteredCategories = useMemo(() => {
    if (effectiveLanguageFilter === "all") return registry.categories;
    return registry.categories.filter(
      (cat) => (cat.languageCode || "en").toLowerCase() === effectiveLanguageFilter
    );
  }, [registry.categories, effectiveLanguageFilter]);

  if (!user) return null;

  if (!user.isSuperadmin) {
    return (
      <div className="max-w-lg rounded-2xl border border-red-500/30 bg-surface-light dark:bg-surface-dark p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
          <ShieldAlert className="size-6" />
        </div>
        <h1 className="text-xl font-bold text-ink-light dark:text-ink-dark">
          {t.dashboard.forumCategories.accessDeniedTitle}
        </h1>
        <p className="mt-2 text-sm text-ink-light/70 dark:text-ink-dark/70">
          {t.dashboard.forumCategories.accessDeniedDesc}
        </p>
      </div>
    );
  }

  const defaultLangForNew =
    effectiveLanguageFilter !== "all"
      ? effectiveLanguageFilter
      : availableLanguages.find((l) => l.code === locale)?.code ??
        availableLanguages[0]?.code ??
        "en";

  const openAddModal = () => {
    const nextOrder =
      registry.categories.reduce(
        (max, c) => Math.max(max, c.sortOrder ?? 0),
        0
      ) + 1;
    setEditingId(undefined);
    setFieldLanguageCode(defaultLangForNew);
    setFieldSortOrder(String(nextOrder));
    setFieldSlug("");
    setSlugTouched(false);
    setFieldNameEn("");
    setFieldDescEn("");
    setFieldNameSl("");
    setFieldDescSl("");
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (cat: ForumCategory) => {
    setEditingId(cat.id);
    setFieldLanguageCode((cat.languageCode || "en").toLowerCase());
    setFieldSortOrder(String(cat.sortOrder ?? 0));
    setFieldSlug(cat.slug);
    setSlugTouched(true);
    setFieldNameEn(cat.nameEn);
    setFieldDescEn(cat.descriptionEn);
    setFieldNameSl(cat.nameSl);
    setFieldDescSl(cat.descriptionSl);
    setModalError(null);
    setModalOpen(true);
  };

  const handleNameEnChange = (val: string) => {
    setFieldNameEn(val);
    if (!slugTouched && editingId === undefined) {
      setFieldSlug(slugifyCategory(val));
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingModal) return;
    setModalError(null);

    const check = validateCategoryInput(
      {
        slug: fieldSlug,
        languageCode: fieldLanguageCode,
        nameEn: fieldNameEn,
        nameSl: fieldNameSl,
        descriptionEn: fieldDescEn,
        descriptionSl: fieldDescSl,
      },
      "dashboard-forum-categories"
    );

    if (!check.ok) {
      if (check.errorCode === "unsafe_input") {
        setModalError(t.dashboard.forumCategories.errUnsafeInput);
      } else if (check.errorCode === "too_long") {
        setModalError(t.dashboard.forumCategories.errTooLong);
      } else if (check.errorCode === "invalid_language") {
        setModalError(t.dashboard.forumCategories.errInvalidLanguage);
      } else {
        setModalError(t.dashboard.forumCategories.errInvalidFields);
      }
      return;
    }

    const cleanSlug = slugifyCategory(check.value.slug || check.value.nameEn);
    if (!cleanSlug) {
      setModalError(t.dashboard.forumCategories.errInvalidSlug);
      return;
    }

    const parsedOrder = fieldSortOrder.trim()
      ? Number(fieldSortOrder.trim())
      : undefined;
    if (
      parsedOrder !== undefined &&
      (!Number.isFinite(parsedOrder) || parsedOrder < 0 || parsedOrder > 10_000)
    ) {
      setModalError(t.dashboard.forumCategories.errInvalidFields);
      return;
    }

    const isEditing = editingId !== undefined;
    setIsSavingModal(true);
    try {
      const endpoint = isEditing
        ? `/api/admin/forum-categories/${editingId}`
        : "/api/admin/forum-categories";
      const method = isEditing ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          slug: cleanSlug,
          languageCode: check.value.languageCode,
          nameEn: check.value.nameEn,
          nameSl: check.value.nameSl,
          descriptionEn: check.value.descriptionEn,
          descriptionSl: check.value.descriptionSl,
          sortOrder: parsedOrder !== undefined ? Math.round(parsedOrder) : undefined,
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setModalError(t.dashboard.forumCategories.errDatabase);
        return;
      }

      const data = (await res.json()) as AdminForumCategoriesApiResponse;
      if (!res.ok || !data.ok || !data.registry) {
        setModalError(mapApiErrorMessage(data.error));
        return;
      }

      setRegistry(data.registry);
      syncCategoriesToForumStore(data.registry.categories);
      setModalOpen(false);
      setError(null);
      setNotice(t.dashboard.forumCategories.savedCategory);
    } catch {
      setModalError(t.dashboard.forumCategories.errDatabase);
    } finally {
      setIsSavingModal(false);
    }
  };

  const handleDeleteCategory = async (catId: number) => {
    if (deletingId !== null) return;
    setError(null);
    setNotice(null);
    setDeletingId(catId);
    try {
      const res = await fetch(`/api/admin/forum-categories/${catId}`, {
        method: "DELETE",
        headers: {
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        setError(t.dashboard.forumCategories.errDatabase);
        return;
      }
      const data = (await res.json()) as AdminForumCategoriesApiResponse;
      if (!res.ok || !data.ok || !data.registry) {
        setError(mapApiErrorMessage(data.error));
        return;
      }
      setRegistry(data.registry);
      syncCategoriesToForumStore(data.registry.categories);
      setNotice(t.dashboard.forumCategories.deletedCategory);
    } catch {
      setError(t.dashboard.forumCategories.errDatabase);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {t.dashboard.forumCategories.title}
          </h1>
          <p className="mt-1 text-sm text-ink-light/70 dark:text-ink-dark/70 max-w-2xl">
            {t.dashboard.forumCategories.subtitle}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={openAddModal}
            disabled={isLoading}
            className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 px-5 text-sm font-bold text-primary-foreground shadow-sm transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="size-4" />
            <span>{t.dashboard.forumCategories.addCategory}</span>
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

      {/* Language Filter Dropdown */}
      {!isLoading && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <label
              htmlFor="forum-categories-language-filter"
              className="text-xs font-bold uppercase tracking-wider text-ink-light/70 dark:text-ink-dark/70 whitespace-nowrap"
            >
              {t.dashboard.forumCategories.colLanguage}
            </label>
            <select
              id="forum-categories-language-filter"
              aria-label={t.dashboard.forumCategories.colLanguage}
              value={effectiveLanguageFilter}
              onChange={(e) => setLanguageFilter(e.target.value)}
              className="h-12 w-full sm:w-48 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60 cursor-pointer"
            >
              <option value="all">
                {t.dashboard.forumCategories.filterLangAll}
              </option>
              {availableLanguages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Categories Table */}
      {isLoading ? (
        <TableResultsSkeleton
          rows={5}
          statusText={t.loading.loadingDashboard}
        />
      ) : filteredCategories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-primary/30 bg-surface-light dark:bg-surface-dark p-10 text-center text-sm text-ink-light/70 dark:text-ink-dark/70">
          {t.dashboard.forumCategories.emptyState}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider">
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.forumCategories.colLanguage}
                  </th>
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.forumCategories.colSlug}
                  </th>
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.forumCategories.colEnglish}
                  </th>
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.forumCategories.colSlovenian}
                  </th>
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">
                    {t.dashboard.forumCategories.colTopicsCount}
                  </th>
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">
                    {t.dashboard.forumCategories.colActions}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-primary/15 text-sm">
                {filteredCategories.map((cat) => {
                  const langCode = (cat.languageCode || "en").toLowerCase();
                  const langLabel =
                    languageLabelByCode.get(langCode) ?? langCode.toUpperCase();
                  const topicCount =
                    registry.topicCountByCategoryId[String(cat.id)] ?? 0;
                  const canDelete =
                    topicCount === 0 &&
                    registry.categories.length > 1 &&
                    deletingId === null;
                  const primaryName = locale === "sl" ? cat.nameSl : cat.nameEn;

                  return (
                    <tr
                      key={cat.id}
                      className="hover:bg-primary/5 transition-colors"
                    >
                      <td className="px-4 py-4 align-top whitespace-nowrap">
                        <span className="inline-flex items-center rounded-lg border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold uppercase text-amber-800 dark:text-primary">
                          {langCode}
                        </span>
                        <p className="mt-1 text-[11px] text-ink-light/65 dark:text-ink-dark/65">
                          {langLabel}
                        </p>
                      </td>
                      <td className="px-4 py-4 align-top font-mono text-xs font-semibold text-amber-700 dark:text-primary whitespace-nowrap">
                        {cat.slug}
                      </td>
                      <td className="px-4 py-4 align-top max-w-xs">
                        <p className="font-bold text-ink-light dark:text-ink-dark">
                          {cat.nameEn}
                        </p>
                        {cat.descriptionEn && (
                          <p className="mt-1 text-xs leading-relaxed text-ink-light/70 dark:text-ink-dark/70">
                            {cat.descriptionEn}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-4 align-top max-w-xs">
                        <p className="font-bold text-ink-light dark:text-ink-dark">
                          {cat.nameSl}
                        </p>
                        {cat.descriptionSl && (
                          <p className="mt-1 text-xs leading-relaxed text-ink-light/70 dark:text-ink-dark/70">
                            {cat.descriptionSl}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-4 align-top text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {topicCount}
                      </td>
                      <td className="px-4 py-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(cat)}
                            aria-label={`Edit ${primaryName}`}
                            title={t.dashboard.forumCategories.editCategory}
                            className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-amber-700 dark:text-primary hover:bg-primary/15 cursor-pointer"
                          >
                            <Pencil className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCategory(cat.id)}
                            disabled={!canDelete}
                            aria-label={`Delete ${primaryName}`}
                            title={
                              topicCount > 0
                                ? t.dashboard.forumCategories.deleteInUseTooltip
                                : t.dashboard.forumCategories.deleteCategory
                            }
                            className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-ink-light/65 dark:text-ink-dark/65 hover:text-red-600 hover:bg-red-500/15 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                          >
                            {deletingId === cat.id ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : (
                              <Trash2 className="size-4" />
                            )}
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

      {/* Create / Edit & Translate Modal */}
      <ResponsiveDialog
        open={modalOpen}
        onClose={() => {
          if (!isSavingModal) setModalOpen(false);
        }}
        ariaLabelledBy="forum-category-modal-title"
        maxWidthClassName="sm:max-w-2xl"
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2
            id="forum-category-modal-title"
            className="text-lg font-bold text-ink-light dark:text-ink-dark"
          >
            {editingId !== undefined
              ? t.dashboard.forumCategories.editCategory
              : t.dashboard.forumCategories.addCategory}
          </h2>
          <button
            type="button"
            onClick={() => {
              if (!isSavingModal) setModalOpen(false);
            }}
            aria-label="Close"
            className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSaveCategory(e)} className="space-y-5">
          {modalError && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {modalError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="cat-language"
                className="block text-xs font-bold mb-1.5"
              >
                {t.dashboard.forumCategories.fieldLanguage}
              </label>
              <select
                id="cat-language"
                value={fieldLanguageCode}
                onChange={(e) => {
                  setFieldLanguageCode(e.target.value);
                  setModalError(null);
                }}
                className="w-full h-12 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
              >
                {availableLanguages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="cat-slug"
                className="block text-xs font-bold mb-1.5"
              >
                {t.dashboard.forumCategories.fieldSlug}
              </label>
              <input
                id="cat-slug"
                type="text"
                maxLength={MAX_CATEGORY_SLUG_LENGTH + 16}
                value={fieldSlug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setFieldSlug(e.target.value);
                }}
                placeholder={t.dashboard.forumCategories.fieldSlugPlaceholder}
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>

            <div>
              <label
                htmlFor="cat-sort-order"
                className="block text-xs font-bold mb-1.5"
              >
                {t.dashboard.forumCategories.fieldSortOrder}
              </label>
              <input
                id="cat-sort-order"
                type="number"
                min={0}
                max={10000}
                value={fieldSortOrder}
                onChange={(e) => setFieldSortOrder(e.target.value)}
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
          </div>

          {/* Side-by-side EN / SL Translation Inputs */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-primary/15">
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-primary">
                {t.dashboard.forumCategories.englishSection}
              </p>
              <div>
                <label
                  htmlFor="cat-name-en"
                  className="block text-xs font-bold mb-1"
                >
                  {t.dashboard.forumCategories.fieldNameEn}
                </label>
                <input
                  id="cat-name-en"
                  type="text"
                  maxLength={MAX_CATEGORY_NAME_LENGTH + 20}
                  value={fieldNameEn}
                  onChange={(e) => handleNameEnChange(e.target.value)}
                  placeholder={
                    t.dashboard.forumCategories.fieldNameEnPlaceholder
                  }
                  className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>
              <div>
                <label
                  htmlFor="cat-desc-en"
                  className="block text-xs font-bold mb-1"
                >
                  {t.dashboard.forumCategories.fieldDescEn}
                </label>
                <textarea
                  id="cat-desc-en"
                  rows={3}
                  maxLength={MAX_CATEGORY_DESC_LENGTH + 20}
                  value={fieldDescEn}
                  onChange={(e) => setFieldDescEn(e.target.value)}
                  placeholder={
                    t.dashboard.forumCategories.fieldDescEnPlaceholder
                  }
                  className="w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-primary">
                {t.dashboard.forumCategories.slovenianSection}
              </p>
              <div>
                <label
                  htmlFor="cat-name-sl"
                  className="block text-xs font-bold mb-1"
                >
                  {t.dashboard.forumCategories.fieldNameSl}
                </label>
                <input
                  id="cat-name-sl"
                  type="text"
                  maxLength={MAX_CATEGORY_NAME_LENGTH + 20}
                  value={fieldNameSl}
                  onChange={(e) => setFieldNameSl(e.target.value)}
                  placeholder={
                    t.dashboard.forumCategories.fieldNameSlPlaceholder
                  }
                  className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>
              <div>
                <label
                  htmlFor="cat-desc-sl"
                  className="block text-xs font-bold mb-1"
                >
                  {t.dashboard.forumCategories.fieldDescSl}
                </label>
                <textarea
                  id="cat-desc-sl"
                  rows={3}
                  maxLength={MAX_CATEGORY_DESC_LENGTH + 20}
                  value={fieldDescSl}
                  onChange={(e) => setFieldDescSl(e.target.value)}
                  placeholder={
                    t.dashboard.forumCategories.fieldDescSlPlaceholder
                  }
                  className="w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-2 border-t border-primary/15">
            <button
              type="button"
              disabled={isSavingModal}
              onClick={() => setModalOpen(false)}
              className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-4 text-sm font-bold disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {t.dashboard.forumCategories.cancel}
            </button>
            <button
              type="submit"
              disabled={isSavingModal}
              className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer whitespace-nowrap"
            >
              {isSavingModal && <Loader2 className="size-4 animate-spin" />}
              <span>{t.dashboard.forumCategories.saveCategory}</span>
            </button>
          </div>
        </form>
      </ResponsiveDialog>
    </div>
  );
}

export default function ForumCategoriesAdminPage() {
  return (
    <DashboardShell>
      <ForumCategoriesAdminContent />
    </DashboardShell>
  );
}
