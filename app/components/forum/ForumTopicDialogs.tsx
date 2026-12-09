"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Globe,
  Lock,
  Pin,
  Shield,
  X,
} from "lucide-react";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { PrivateMembersPicker } from "@/app/components/forum/PrivateMembersPicker";
import { RichCommentEditor } from "@/app/components/forum/RichCommentEditor";
import { resolvePrivateTopicParticipants } from "@/lib/dashboard/groups";
import { isRichCommentEmpty } from "@/lib/forum/rich-text";
import {
  MAX_FORUM_TITLE_LENGTH,
  validateForumTopicInput,
} from "@/lib/security/validation";
import type { ForumMemberOption } from "@/lib/forum/store";
import type {
  ForumCategory,
  ForumTopic,
  ForumTopicVisibility,
  UserGroup,
} from "@/lib/types/domain";

interface EditTopicModalProps {
  topic: ForumTopic;
  categories: ForumCategory[];
  availableMembers: ForumMemberOption[];
  availableGroups: UserGroup[];
  canModerate: boolean;
  onClose: () => void;
  onSave: (patch: {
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
  }) => void;
}

export function EditTopicModal({
  topic,
  categories,
  availableMembers,
  availableGroups,
  canModerate,
  onClose,
  onSave,
}: EditTopicModalProps) {
  const { locale, t } = useI18n();

  const [title, setTitle] = useState(topic.title);
  const [categoryId, setCategoryId] = useState<number>(
    categories.some((c) => c.id === topic.categoryId)
      ? topic.categoryId
      : categories[0]?.id ?? topic.categoryId
  );
  const [description, setDescription] = useState(topic.description);
  const [visibility, setVisibility] = useState<ForumTopicVisibility>(
    topic.visibility ?? "public"
  );
  const initialGroupIds = topic.allowedGroupIds ?? [];
  const initialGroupMembersLower = new Set(
    availableGroups
      .filter((g) => initialGroupIds.includes(g.id))
      .flatMap((g) => g.memberNicknames.map((n) => n.trim().toLowerCase()))
  );

  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(
    initialGroupIds
  );
  const [selectedNicknames, setSelectedNicknames] = useState<string[]>(() =>
    (topic.allowedNicknames ?? []).filter(
      (n) => !initialGroupMembersLower.has(n.trim().toLowerCase())
    )
  );
  const [isPinned, setIsPinned] = useState(topic.isPinned);
  const [isLocked, setIsLocked] = useState(topic.isLocked);
  const [error, setError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || isRichCommentEmpty(description)) {
      setError(t.forum.validationRequired);
      return;
    }

    const validation = validateForumTopicInput(
      { title, description },
      "forum-topic-edit"
    );
    if (!validation.ok) {
      if (validation.errorCode === "unsafe_input") {
        setError(t.forum.validationUnsafeInput);
      } else if (validation.errorCode === "too_long") {
        setError(t.forum.validationTooLong);
      } else {
        setError(t.forum.validationRequired);
      }
      return;
    }

    const resolved =
      visibility === "private"
        ? resolvePrivateTopicParticipants({
            individualNicknames: selectedNicknames,
            selectedGroupIds,
            availableGroups,
            availableMembers,
            excludeNickname: topic.createdBy,
          })
        : {
            allowedNicknames: [],
            allowedUserIds: [],
            allowedGroupIds: [],
            allowedGroupNames: [],
          };

    if (visibility === "private" && resolved.allowedNicknames.length === 0) {
      setError(t.forum.validationPrivateMembersRequired);
      return;
    }

    onSave({
      title: validation.value.title,
      categoryId,
      description: validation.value.description,
      visibility,
      allowedNicknames: resolved.allowedNicknames,
      allowedUserIds: resolved.allowedUserIds,
      allowedGroupIds:
        resolved.allowedGroupIds.length > 0
          ? resolved.allowedGroupIds
          : undefined,
      allowedGroupNames:
        resolved.allowedGroupNames.length > 0
          ? resolved.allowedGroupNames
          : undefined,
      isPinned,
      ...(canModerate ? { isLocked } : {}),
    });
  };

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      ariaLabelledBy="edit-topic-modal-title"
      maxWidthClassName="sm:max-w-lg"
      surfaceClassName="border-primary/25"
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2
            id="edit-topic-modal-title"
            className="text-lg font-bold text-ink-light dark:text-ink-dark"
          >
            {t.forum.editTopicTitle}
          </h2>
          <p className="text-xs text-ink-light/65 dark:text-ink-dark/65 mt-0.5">
            {t.forum.editTopicSubtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.forum.cancel}
          className="inline-flex items-center justify-center rounded-xl size-11 sm:size-9 shrink-0 hover:bg-primary/15 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <X className="size-4" />
        </button>
      </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
                {t.forum.fieldTitle}
              </label>
              <input
                type="text"
                value={title}
                maxLength={MAX_FORUM_TITLE_LENGTH + 20}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError("");
                }}
                placeholder={t.forum.fieldTitlePlaceholder}
                className="h-12 sm:h-11 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
                {t.forum.fieldCategory}
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(Number(e.target.value))}
                className="h-12 sm:h-11 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {locale === "sl" ? cat.nameSl : cat.nameEn}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Visibility Options */}
          <div>
            <span className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
              {t.forum.fieldVisibility}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setVisibility("public");
                  if (error) setError("");
                }}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  visibility === "public"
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
                onClick={() => setVisibility("private")}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  visibility === "private"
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

          {/* Allowed Participants when Private */}
          {visibility === "private" && (
            <PrivateMembersPicker
              availableMembers={availableMembers}
              selectedNicknames={selectedNicknames}
              onChangeSelected={(next) => {
                setSelectedNicknames(next);
                if (error) setError("");
              }}
              availableGroups={availableGroups}
              selectedGroupIds={selectedGroupIds}
              onChangeSelectedGroups={(next) => {
                setSelectedGroupIds(next);
                if (error) setError("");
              }}
              excludeNickname={topic.createdBy}
              showManageGroupsLink
            />
          )}

          <div>
            <label className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
              {t.forum.fieldDescription}
            </label>
            <RichCommentEditor
              key={`edit-topic-${topic.id}`}
              value={description}
              onChange={(next) => {
                setDescription(next);
                if (error) setError("");
              }}
              candidates={availableMembers.map((m) => m.nickname)}
              mentionListLabel={t.forum.mentionListLabel}
              placeholder={t.forum.fieldDescriptionPlaceholder}
              minHeightClassName="min-h-[112px]"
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
              }}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-primary/20 bg-bg-light/70 dark:bg-bg-dark/60 p-3.5">
            <label className="flex min-h-12 sm:min-h-0 items-center gap-2.5 text-xs sm:text-sm font-semibold text-ink-light dark:text-ink-dark cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="size-4 rounded border-primary/40 text-primary focus:ring-primary"
              />
              <Pin className="size-3.5 text-primary shrink-0" />
              <span>{t.forum.fieldPinnedToggle}</span>
            </label>

            {canModerate && (
              <label className="flex min-h-12 sm:min-h-0 items-center gap-2.5 text-xs sm:text-sm font-semibold text-ink-light dark:text-ink-dark cursor-pointer">
                <input
                  type="checkbox"
                  checked={isLocked}
                  onChange={(e) => setIsLocked(e.target.checked)}
                  className="size-4 rounded border-primary/40 text-primary focus:ring-primary"
                />
                <Lock className="size-3.5 text-ink-light/70 dark:text-ink-dark/70 shrink-0" />
                <span>{t.forum.fieldLockedToggle}</span>
              </label>
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-4 border border-primary/30 text-sm font-bold hover:bg-primary/10 cursor-pointer whitespace-nowrap"
            >
              {t.forum.cancel}
            </button>
            <button
              type="submit"
              className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-bold shadow-sm cursor-pointer whitespace-nowrap"
            >
              {t.forum.saveTopicChanges}
            </button>
          </div>
        </form>
    </ResponsiveDialog>
  );
}

interface DeleteTopicConfirmModalProps {
  topic: ForumTopic;
  activePostCount: number;
  onClose: () => void;
  onConfirm: () => void;
}

export function DeleteTopicConfirmModal({
  topic,
  activePostCount,
  onClose,
  onConfirm,
}: DeleteTopicConfirmModalProps) {
  const { t } = useI18n();

  const warningText = t.forum.deleteTopicModalWarning
    .replace("{title}", topic.title)
    .replace("{count}", String(activePostCount));

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      ariaLabelledBy="delete-topic-dialog-title"
      maxWidthClassName="sm:max-w-md"
      surfaceClassName="border-red-500/35"
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
            <AlertTriangle className="size-5" />
          </div>
          <h2
            id="delete-topic-dialog-title"
            className="text-lg font-bold text-ink-light dark:text-ink-dark"
          >
            {t.forum.deleteTopicModalTitle}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.forum.cancel}
          className="inline-flex size-11 sm:size-9 shrink-0 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm leading-relaxed text-red-800 dark:text-red-200 tabular-nums">
        {warningText}
      </div>

      <div className="mt-5 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-4 border border-primary/30 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap"
        >
          {t.forum.cancel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-5 bg-red-600 hover:bg-red-700 text-white text-sm font-bold shadow-sm cursor-pointer whitespace-nowrap"
        >
          {t.forum.confirmDeleteTopicAndPosts}
        </button>
      </div>
    </ResponsiveDialog>
  );
}
