"use client";

import React from "react";
import { ArrowUpRight, CheckCircle2, Crown, X } from "lucide-react";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  ensureUserInManagedList,
  loadManagedUsers,
  saveManagedUsers,
} from "@/lib/dashboard/store";

interface UpgradePlanModalProps {
  open: boolean;
  onClose: () => void;
  onUpgraded?: () => void;
}

export function UpgradePlanModal({
  open,
  onClose,
  onUpgraded,
}: UpgradePlanModalProps) {
  const { user, updateMockRoles } = useAuth();
  const { t } = useI18n();

  if (!user) return null;

  const handleConfirmUpgrade = () => {
    updateMockRoles({ planTier: "paid" });
    const updatedUser = { ...user, planTier: "paid" as const };
    const nextList = ensureUserInManagedList(loadManagedUsers(), updatedUser);
    saveManagedUsers(nextList);
    onClose();
    onUpgraded?.();
  };

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      ariaLabelledBy="upgrade-pro-modal-title"
      maxWidthClassName="sm:max-w-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-amber-800 dark:text-primary">
            <Crown className="size-5" />
          </span>
          <div>
            <h2
              id="upgrade-pro-modal-title"
              className="text-lg font-bold text-ink-light dark:text-ink-dark"
            >
              {t.dashboard.settings.upgradeModalTitle}
            </h2>
            <p className="text-xs text-ink-light/70 dark:text-ink-dark/70 mt-0.5">
              {t.dashboard.settings.upgradeModalPriceLabel}:{" "}
              <strong className="text-amber-700 dark:text-primary tabular-nums">
                {t.landing.proTier.price}
                {t.landing.proTier.period}
              </strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t.dashboard.users.cancel}
          className="inline-flex size-11 sm:size-9 shrink-0 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <X className="size-4" />
        </button>
      </div>

      <p className="mt-4 text-sm leading-relaxed text-ink-light/80 dark:text-ink-dark/80">
        {t.dashboard.settings.upgradeModalSubtitle}
      </p>

      <ul className="mt-4 space-y-2.5 border-y border-primary/15 py-4">
        {t.landing.proTier.features.map((feature) => (
          <li
            key={feature}
            className="flex items-start gap-2.5 text-sm text-ink-light dark:text-ink-dark"
          >
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>

      <div className="mt-5 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap"
        >
          {t.dashboard.users.cancel}
        </button>
        <button
          type="button"
          onClick={handleConfirmUpgrade}
          className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer whitespace-nowrap"
        >
          <span>{t.dashboard.settings.upgradeModalConfirm}</span>
          <ArrowUpRight className="size-4" />
        </button>
      </div>
    </ResponsiveDialog>
  );
}
