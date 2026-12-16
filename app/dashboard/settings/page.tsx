"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Crown,
  Lock,
  Shield,
  ShieldCheck,
  Sliders,
  Upload,
  User as UserIcon,
  X,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { UpgradePlanModal } from "@/app/components/dashboard/UpgradePlanModal";
import { UserAvatar } from "@/app/components/common/UserAvatar";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { getActiveLanguages } from "@/lib/config/dictionaryConfig";
import { useDictionaryConfig } from "@/lib/config/useDictionaryConfig";
import {
  ensureUserInManagedList,
  loadManagedUsers,
  saveManagedUsers,
} from "@/lib/dashboard/store";
import {
  isPasswordStrong,
  isSafeAvatarSource,
  MAX_PASSWORD_LENGTH,
  validateRasterImageFile,
} from "@/lib/security/validation";
import type { DictionaryRole, ForumRole } from "@/lib/types/domain";

function SettingsContent() {
  const { user, hasPassword, changePassword, updateMockRoles } = useAuth();
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // undefined = unmodified, null = pending removal, string = pending uploaded data URL
  const [draftAvatar, setDraftAvatar] = useState<string | null | undefined>(
    undefined
  );
  const [draftDefaultLang, setDraftDefaultLang] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState<string>("");
  const [newPassword, setNewPassword] = useState<string>("");
  const [confirmPassword, setConfirmPassword] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState<boolean>(false);

  const dictConfig = useDictionaryConfig();
  if (!user) return null;

  const activeLanguages = getActiveLanguages(dictConfig);
  const savedDefaultLang = user.defaultLanguageCode || "en";
  const effectiveAvatarUrl =
    draftAvatar === undefined ? user.avatarUrl : draftAvatar ?? undefined;
  const effectiveDefaultLang = draftDefaultLang ?? savedDefaultLang;

  const hasUnsavedChanges =
    effectiveAvatarUrl !== user.avatarUrl ||
    effectiveDefaultLang !== savedDefaultLang ||
    Boolean(currentPassword || newPassword || confirmPassword);

  const clearFeedback = () => {
    if (error) setError(null);
    if (savedMessage) setSavedMessage(null);
  };

  const formatRoleLabel = (role: DictionaryRole | ForumRole): string => {
    switch (role) {
      case "admin":
        return t.dashboard.settings.roleAdmin;
      case "editor":
        return t.dashboard.settings.roleEditor;
      default:
        return t.dashboard.settings.roleUser;
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = await validateRasterImageFile(file);
    if (!validation.ok) {
      setError(
        validation.reason === "too_large"
          ? t.dashboard.settings.photoTooLarge
          : t.dashboard.settings.photoInvalidType
      );
      setSavedMessage(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (
        typeof reader.result === "string" &&
        isSafeAvatarSource(reader.result)
      ) {
        setError(null);
        setSavedMessage(null);
        setDraftAvatar(reader.result);
      } else {
        setError(t.dashboard.settings.photoInvalidType);
        setSavedMessage(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = () => {
    clearFeedback();
    setDraftAvatar(user.avatarUrl === undefined ? undefined : null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);
    setSavedMessage(null);

    const wantsPasswordChange =
      Boolean(currentPassword) || Boolean(newPassword) || Boolean(confirmPassword);

    if (wantsPasswordChange) {
      if (hasPassword && !currentPassword) {
        setError(t.dashboard.settings.passwordCurrentRequired);
        return;
      }
      if (!isPasswordStrong(newPassword)) {
        setError(t.auth.validation.passwordComplexity);
        return;
      }
      if (newPassword !== confirmPassword) {
        setError(t.dashboard.settings.passwordMismatch);
        return;
      }

      setIsSaving(true);
      const pwRes = await changePassword({
        currentPassword,
        newPassword,
      });
      setIsSaving(false);

      if (!pwRes.ok) {
        if (pwRes.error === "invalid_current_password") {
          setError(t.auth.validation.incorrectCurrentPassword);
        } else if (pwRes.error === "password_complexity") {
          setError(t.auth.validation.passwordComplexity);
        } else if (pwRes.error === "unauthorized") {
          setError(t.auth.validation.sessionExpired);
        } else if (pwRes.error === "rate_limited") {
          setError(t.auth.validation.rateLimited);
        } else if (pwRes.error === "supabase_not_configured") {
          setError(t.auth.validation.supabaseNotConfigured);
        } else if (pwRes.error === "auth_service_unavailable") {
          setError(t.auth.validation.authServiceUnavailable);
        } else if (pwRes.error === "network_error") {
          setError(t.auth.validation.networkError);
        } else {
          setError(t.auth.validation.authErrorGeneric);
        }
        return;
      }
    }

    const patch = {
      avatarUrl: effectiveAvatarUrl,
      defaultLanguageCode: effectiveDefaultLang,
    };

    updateMockRoles(patch);
    const updatedUser = { ...user, ...patch };
    const nextList = ensureUserInManagedList(loadManagedUsers(), updatedUser);
    saveManagedUsers(nextList);

    setDraftAvatar(undefined);
    setDraftDefaultLang(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setSavedMessage(t.dashboard.settings.savedSuccess);
  };

  const handleCancel = () => {
    setDraftAvatar(undefined);
    setDraftDefaultLang(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    setSavedMessage(null);
  };

  const isPaid = user.planTier === "paid";

  return (
    <>
      <form onSubmit={handleSaveAll} className="space-y-6 max-w-4xl">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {t.dashboard.settings.title}
          </h1>
          <p className="mt-1 text-sm text-ink-light/70 dark:text-ink-dark/70">
            {t.dashboard.settings.subtitle}
          </p>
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
              aria-label={t.dashboard.manageDictionary.cancel}
              className="inline-flex size-10 sm:size-7 items-center justify-center rounded-lg opacity-70 hover:opacity-100 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {savedMessage && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-300"
          >
            <span>{savedMessage}</span>
            <button
              type="button"
              onClick={() => setSavedMessage(null)}
              aria-label={t.dashboard.manageDictionary.cancel}
              className="inline-flex size-10 sm:size-7 items-center justify-center rounded-lg opacity-70 hover:opacity-100 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {/* Personal Profile */}
        <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-5">
            <UserIcon className="size-4 text-primary" />
            <h2 className="text-base font-bold text-ink-light dark:text-ink-dark">
              {t.dashboard.settings.personalProfile}
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row gap-6 items-start">
            <div className="flex-1 w-full space-y-4">
              <div>
                <label className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark">
                  {t.dashboard.settings.nickname}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={user.nickname}
                    readOnly
                    disabled
                    className="w-full h-12 sm:h-11 rounded-xl border border-primary/15 bg-bg-light/80 dark:bg-bg-dark/60 px-3.5 pr-10 text-sm text-ink-light/75 dark:text-ink-dark/75 cursor-not-allowed"
                  />
                  <Lock
                    aria-label={t.dashboard.settings.lockedHint}
                    className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/45 dark:text-ink-dark/45"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark">
                  {t.dashboard.settings.emailAddress}
                </label>
                <div className="relative">
                  <input
                    type="email"
                    value={user.email}
                    readOnly
                    disabled
                    className="w-full h-12 sm:h-11 rounded-xl border border-primary/15 bg-bg-light/80 dark:bg-bg-dark/60 px-3.5 pr-10 text-sm text-ink-light/75 dark:text-ink-dark/75 cursor-not-allowed"
                  />
                  <Lock
                    aria-label={t.dashboard.settings.lockedHint}
                    className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/45 dark:text-ink-dark/45"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center gap-2.5 sm:w-44 shrink-0 self-center sm:self-start">
              <UserAvatar
                nickname={user.nickname}
                avatarUrl={effectiveAvatarUrl}
                size="xl"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handlePhotoUpload}
                className="hidden"
              />
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-12 sm:min-h-0 items-center gap-1.5 px-3 sm:px-0 text-xs font-bold text-amber-700 dark:text-primary hover:underline cursor-pointer"
                >
                  <Upload className="size-3.5" />
                  <span>{t.dashboard.settings.uploadPhoto}</span>
                </button>
                {effectiveAvatarUrl && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="inline-flex min-h-12 sm:min-h-0 items-center px-3 sm:px-0 text-xs font-semibold text-ink-light/65 dark:text-ink-dark/65 hover:text-red-600 cursor-pointer"
                  >
                    {t.dashboard.settings.removePhoto}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-center text-ink-light/55 dark:text-ink-dark/55">
                {t.dashboard.settings.photoRule}
              </p>
            </div>
          </div>
        </section>

        {/* Subscription & Plan Tier */}
        <section
          id="plan-tier"
          className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <Crown className="size-4 text-primary shrink-0" />
                <h2 className="text-base font-bold text-ink-light dark:text-ink-dark">
                  {t.dashboard.settings.planSectionTitle}
                </h2>
              </div>
              <div className="pt-1 flex flex-wrap items-baseline gap-2.5">
                <span className="text-xs font-medium text-ink-light/65 dark:text-ink-dark/65">
                  {t.dashboard.settings.currentTierLabel}:
                </span>
                <span className="text-base font-bold text-amber-700 dark:text-primary">
                  {isPaid
                    ? t.dashboard.settings.proTierName
                    : t.dashboard.settings.freeTierName}
                </span>
                <span className="text-xs text-ink-light/60 dark:text-ink-dark/60 tabular-nums">
                  {isPaid
                    ? `${t.landing.proTier.price}${t.landing.proTier.period}`
                    : `${t.landing.freeTier.price}${t.landing.freeTier.period}`}
                </span>
              </div>
              <p className="text-xs text-ink-light/70 dark:text-ink-dark/70">
                {isPaid
                  ? t.dashboard.settings.proTierSummary
                  : t.dashboard.settings.freeTierSummary}
              </p>
            </div>

            {!isPaid && (
              <button
                type="button"
                onClick={() => {
                  clearFeedback();
                  setUpgradeModalOpen(true);
                }}
                className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary-hover px-4 text-sm font-bold text-primary-foreground shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{t.dashboard.settings.upgradeToPro}</span>
                <ArrowUpRight className="size-4" />
              </button>
            )}
          </div>
        </section>

        {/* Read-Only Account Roles */}
        <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" />
              <h2 className="text-base font-bold text-ink-light dark:text-ink-dark">
                {t.dashboard.settings.rolesSectionTitle}
              </h2>
            </div>
            {user.isSuperadmin && (
              <Link
                href="/dashboard/users"
                className="inline-flex min-h-12 sm:min-h-0 items-center text-xs font-bold text-amber-700 dark:text-primary hover:underline whitespace-nowrap"
              >
                {t.dashboard.settings.manageUsersLink}
              </Link>
            )}
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-y border-primary/15 py-4">
            <div>
              <dt className="text-xs font-medium text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.settings.dictRole}
              </dt>
              <dd className="mt-1 text-sm font-bold text-ink-light dark:text-ink-dark">
                {formatRoleLabel(user.dictionaryRole)}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.settings.forumRole}
              </dt>
              <dd className="mt-1 text-sm font-bold text-ink-light dark:text-ink-dark">
                {formatRoleLabel(user.forumRole)}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-ink-light/65 dark:text-ink-dark/65">
                {t.dashboard.settings.superadminAccess}
              </dt>
              <dd className="mt-1 text-sm font-bold text-ink-light dark:text-ink-dark">
                {user.isSuperadmin
                  ? t.dashboard.users.yes
                  : t.dashboard.users.no}
              </dd>
            </div>
          </dl>

          <p className="text-xs text-ink-light/65 dark:text-ink-dark/65">
            {t.dashboard.settings.rolesManagedHint}
          </p>
        </section>

        {/* App Preferences */}
        <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <Sliders className="size-4 text-primary" />
            <h2 className="text-base font-bold text-ink-light dark:text-ink-dark">
              {t.dashboard.settings.appPreferences}
            </h2>
          </div>

          <div className="max-w-sm">
            <label
              htmlFor="default-dict-lang"
              className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
            >
              {t.dashboard.settings.defaultDictLanguage}
            </label>
            <select
              id="default-dict-lang"
              value={effectiveDefaultLang}
              onChange={(e) => {
                clearFeedback();
                setDraftDefaultLang(e.target.value);
              }}
              className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary/60"
            >
              {activeLanguages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* Security */}
        <section className="rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="size-4 text-primary" />
            <h2 className="text-base font-bold text-ink-light dark:text-ink-dark">
              {t.dashboard.settings.security}
            </h2>
          </div>

          <p className="text-xs font-bold text-ink-light/80 dark:text-ink-dark/80">
            {t.dashboard.settings.changePassword}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="sec-current-pw"
                className="block text-xs font-semibold mb-1 text-ink-light/80 dark:text-ink-dark/80"
              >
                {t.dashboard.settings.currentPassword}
              </label>
              <input
                id="sec-current-pw"
                type="password"
                autoComplete="current-password"
                maxLength={MAX_PASSWORD_LENGTH}
                value={currentPassword}
                onChange={(e) => {
                  clearFeedback();
                  setCurrentPassword(e.target.value);
                }}
                placeholder="••••••••"
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
            <div>
              <label
                htmlFor="sec-new-pw"
                className="block text-xs font-semibold mb-1 text-ink-light/80 dark:text-ink-dark/80"
              >
                {t.dashboard.settings.newPassword}
              </label>
              <input
                id="sec-new-pw"
                type="password"
                autoComplete="new-password"
                maxLength={MAX_PASSWORD_LENGTH}
                value={newPassword}
                onChange={(e) => {
                  clearFeedback();
                  setNewPassword(e.target.value);
                }}
                placeholder="••••••••"
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
            <div>
              <label
                htmlFor="sec-confirm-pw"
                className="block text-xs font-semibold mb-1 text-ink-light/80 dark:text-ink-dark/80"
              >
                {t.dashboard.settings.confirmPassword}
              </label>
              <input
                id="sec-confirm-pw"
                type="password"
                autoComplete="new-password"
                maxLength={MAX_PASSWORD_LENGTH}
                value={confirmPassword}
                onChange={(e) => {
                  clearFeedback();
                  setConfirmPassword(e.target.value);
                }}
                placeholder="••••••••"
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
          </div>

          <div className="rounded-xl border border-primary/20 bg-primary/8 p-4 text-xs">
            <p className="font-bold text-ink-light dark:text-ink-dark mb-1.5">
              {t.dashboard.settings.passwordRequirementsTitle}
            </p>
            <ul className="list-disc pl-5 space-y-1 text-ink-light/75 dark:text-ink-dark/75">
              <li>{t.dashboard.settings.reqMinLength}</li>
              <li>{t.dashboard.settings.reqCase}</li>
              <li>{t.dashboard.settings.reqNumberSymbol}</li>
            </ul>
          </div>
        </section>

        {hasUnsavedChanges && (
          <div
            role="status"
            className="rounded-xl border border-amber-500/35 bg-amber-500/12 px-4 py-3 text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200"
          >
            {t.dashboard.settings.unsavedChanges}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-3">
          <button
            type="button"
            onClick={handleCancel}
            className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 bg-surface-light dark:bg-surface-dark px-5 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap"
          >
            {t.dashboard.manageDictionary.cancel}
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 px-6 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer whitespace-nowrap"
          >
            {t.dashboard.settings.saveChanges}
          </button>
        </div>
      </form>

      <UpgradePlanModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        onUpgraded={() => setSavedMessage(t.dashboard.settings.upgradedSuccess)}
      />
    </>
  );
}

export default function SettingsPage() {
  return (
    <DashboardShell>
      <SettingsContent />
    </DashboardShell>
  );
}
