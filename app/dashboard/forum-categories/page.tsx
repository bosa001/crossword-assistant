"use client";

import React, { useMemo, useState } from "react";
import { Pencil, Plus, ShieldAlert, Trash2, X } from "lucide-react";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  deleteForumCategoryInState,
  saveForumState,
  slugifyCategory,
  upsertForumCategoryInState,
} from "@/lib/forum/store";
import { useForumStore } from "@/lib/forum/useForumStore";
import {
  MAX_CATEGORY_DESC_LENGTH,
  MAX_CATEGORY_NAME_LENGTH,
  MAX_CATEGORY_SLUG_LENGTH,
} from "@/lib/security/validation";
import type { ForumCategory } from "@/lib/types/domain";

function ForumCategoriesAdminContent() {
  const { user } = useAuth();
  const { t } = useI18n();
  const forumState = useForumStore();

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<number | undefined>(undefined);
  const [fieldSlug, setFieldSlug] = useState<string>("");
  const [slugTouched, setSlugTouched] = useState<boolean>(false);
  const [fieldNameEn, setFieldNameEn] = useState<string>("");
  const [fieldDescEn, setFieldDescEn] = useState<string>("");
  const [fieldNameSl, setFieldNameSl] = useState<string>("");
  const [fieldDescSl, setFieldDescSl] = useState<string>("");
  const [modalError, setModalError] = useState<string | null>(null);

  const topicCountByCategory = useMemo(() => {
    const counts = new Map<number, number>();
    for (const topic of forumState.topics) {
      if (topic.deletedAt) continue;
      counts.set(topic.categoryId, (counts.get(topic.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [forumState.topics]);

  if (!user) return null;

  if (user.forumRole !== "admin") {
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

  const openAddModal = () => {
    setEditingId(undefined);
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

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const res = upsertForumCategoryInState(forumState, {
      id: editingId,
      slug: fieldSlug,
      nameEn: fieldNameEn,
      nameSl: fieldNameSl,
      descriptionEn: fieldDescEn,
      descriptionSl: fieldDescSl,
    });

    if (res.error) {
      switch (res.error) {
        case "invalid_fields":
          setModalError(t.dashboard.forumCategories.errInvalidFields);
          return;
        case "too_long":
          setModalError(t.dashboard.forumCategories.errTooLong);
          return;
        case "unsafe_input":
          setModalError(t.dashboard.forumCategories.errUnsafeInput);
          return;
        case "invalid_slug":
          setModalError(t.dashboard.forumCategories.errInvalidSlug);
          return;
        case "duplicate_slug":
          setModalError(t.dashboard.forumCategories.errDuplicateSlug);
          return;
      }
    }

    saveForumState(res.state);
    setModalOpen(false);
    setError(null);
    setNotice(t.dashboard.forumCategories.savedCategory);
  };

  const handleDeleteCategory = (catId: number) => {
    setError(null);
    setNotice(null);
    const res = deleteForumCategoryInState(forumState, catId);
    if (res.error === "in_use") {
      setError(t.dashboard.forumCategories.errInUse);
      return;
    }
    if (res.error === "last_category") {
      setError(t.dashboard.forumCategories.errLastCategory);
      return;
    }
    saveForumState(res.state);
    setNotice(t.dashboard.forumCategories.deletedCategory);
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

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm transition-all cursor-pointer whitespace-nowrap"
        >
          <Plus className="size-4" />
          <span>{t.dashboard.forumCategories.addCategory}</span>
        </button>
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

      {/* Categories Table */}
      <div className="overflow-hidden rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider">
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
              {forumState.categories.map((cat) => {
                const topicCount = topicCountByCategory.get(cat.id) ?? 0;
                const canDelete =
                  topicCount === 0 && forumState.categories.length > 1;
                return (
                  <tr
                    key={cat.id}
                    className="hover:bg-primary/5 transition-colors"
                  >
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
                          aria-label={`Edit ${cat.nameEn}`}
                          title={t.dashboard.forumCategories.editCategory}
                          className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-amber-700 dark:text-primary hover:bg-primary/15 cursor-pointer"
                        >
                          <Pencil className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(cat.id)}
                          disabled={!canDelete}
                          aria-label={`Delete ${cat.nameEn}`}
                          title={
                            topicCount > 0
                              ? t.dashboard.forumCategories.deleteInUseTooltip
                              : t.dashboard.forumCategories.deleteCategory
                          }
                          className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-ink-light/65 dark:text-ink-dark/65 hover:text-red-600 hover:bg-red-500/15 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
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

      {/* Create / Edit & Translate Modal */}
      <ResponsiveDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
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
            onClick={() => setModalOpen(false)}
            aria-label="Close"
            className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSaveCategory} className="space-y-5">
          {modalError && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {modalError}
            </div>
          )}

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
              onClick={() => setModalOpen(false)}
              className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-4 text-sm font-bold cursor-pointer whitespace-nowrap"
            >
              {t.dashboard.forumCategories.cancel}
            </button>
            <button
              type="submit"
              className="h-12 sm:h-11 w-full sm:w-auto rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer whitespace-nowrap"
            >
              {t.dashboard.forumCategories.saveCategory}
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
