"use client";

import React, { useState } from "react";
import { Flag, X } from "lucide-react";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import type { ForumPost, ForumPostFlagReason } from "@/lib/types/domain";

interface FlagPostDialogProps {
  post: ForumPost;
  errorMessage?: string;
  onClose: () => void;
  onSubmit: (reason: ForumPostFlagReason, details: string) => void;
}

export function FlagPostDialog({
  post,
  errorMessage,
  onClose,
  onSubmit,
}: FlagPostDialogProps) {
  const { t } = useI18n();
  const [reason, setReason] = useState<ForumPostFlagReason>("spam");
  const [details, setDetails] = useState("");

  const reasons: Array<{ value: ForumPostFlagReason; label: string }> = [
    { value: "spam", label: t.forum.flagReasons.spam },
    { value: "harassment", label: t.forum.flagReasons.harassment },
    { value: "off_topic", label: t.forum.flagReasons.off_topic },
    { value: "inappropriate", label: t.forum.flagReasons.inappropriate },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(reason, details);
  };

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      ariaLabelledBy="flag-post-dialog-title"
      maxWidthClassName="sm:max-w-md"
      surfaceClassName="border-primary/25"
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
            <Flag className="size-5" />
          </span>
          <div>
            <h2
              id="flag-post-dialog-title"
              className="text-base font-bold text-ink-light dark:text-ink-dark"
            >
              {t.forum.flagModalTitle}
            </h2>
            <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
              {t.forum.flagModalSubtitle}
            </p>
          </div>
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

      <p className="mb-3 rounded-xl border border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 p-3 text-xs text-ink-light/75 dark:text-ink-dark/75 line-clamp-2">
        <strong>{post.createdBy}:</strong> {post.content}
      </p>

      {errorMessage && (
        <div
          role="alert"
          className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
        >
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-xs font-bold text-ink-light dark:text-ink-dark mb-1">
            {t.forum.flagReasonLabel}
          </legend>
          {reasons.map((item) => (
            <label
              key={item.value}
              className={`flex min-h-12 sm:min-h-10 items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium cursor-pointer transition-colors ${
                reason === item.value
                  ? "border-primary bg-primary/12 text-ink-light dark:text-ink-dark"
                  : "border-primary/20 bg-bg-light dark:bg-bg-dark text-ink-light/80 dark:text-ink-dark/80"
              }`}
            >
              <input
                type="radio"
                name="flag-reason"
                value={item.value}
                checked={reason === item.value}
                onChange={() => setReason(item.value)}
                className="size-4 text-primary focus:ring-primary"
              />
              <span>{item.label}</span>
            </label>
          ))}
        </fieldset>

        <div>
          <label className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
            {t.forum.flagDetailsLabel}
          </label>
          <textarea
            value={details}
            maxLength={300}
            rows={3}
            onChange={(e) => setDetails(e.target.value)}
            placeholder={t.forum.flagDetailsPlaceholder}
            className="w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 py-2.5 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
          />
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-4 border border-primary/25 text-xs font-bold cursor-pointer"
          >
            {t.forum.cancel}
          </button>
          <button
            type="submit"
            className="inline-flex items-center justify-center rounded-xl h-12 sm:h-10 w-full sm:w-auto px-4 bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
          >
            {t.forum.flagSubmit}
          </button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
