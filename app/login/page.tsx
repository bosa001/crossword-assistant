"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Lock, User } from "lucide-react";
import { AuthShell } from "@/app/components/auth/AuthShell";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useAuth } from "@/app/components/providers/AuthProvider";
import {
  getSafeRedirectTarget,
  isPasswordStrong,
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_LENGTH,
  validateLoginIdentifierInput,
} from "@/lib/security/validation";

function LoginFormContent() {
  const { t } = useI18n();
  const { loginWithPassword, claimInitialPassword, loginWithGoogle } =
    useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get("next");
  const accountCreated = searchParams.get("created") === "1";
  const prefilledEmail = searchParams.get("email") ?? "";
  const redirectTarget = getSafeRedirectTarget(rawNext);
  const signupHref = rawNext
    ? `/signup?next=${encodeURIComponent(redirectTarget)}`
    : "/signup";

  const [identifier, setIdentifier] = useState(prefilledEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pendingSetupAccount, setPendingSetupAccount] = useState<{
    email: string;
    nickname: string;
  } | null>(null);
  const [claimPassword, setClaimPassword] = useState("");
  const [claimConfirmPassword, setClaimConfirmPassword] = useState("");
  const [showClaimPassword, setShowClaimPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mapServerError = (code?: string): string => {
    switch (code) {
      case "unsafe_input":
        return t.auth.validation.unsafeInput;
      case "required_identifier":
        return t.auth.validation.requiredIdentifier;
      case "invalid_identifier":
        return t.auth.validation.invalidIdentifier;
      case "password_complexity":
        return t.auth.validation.passwordComplexity;
      case "account_deleted":
        return t.auth.validation.accountDeleted;
      case "email_not_confirmed":
        return t.auth.validation.emailNotConfirmed;
      case "profile_missing":
        return t.auth.validation.profileMissing;
      case "supabase_not_configured":
        return t.auth.validation.supabaseNotConfigured;
      case "auth_service_unavailable":
        return t.auth.validation.authServiceUnavailable;
      case "network_error":
        return t.auth.validation.networkError;
      case "rate_limited":
        return t.auth.validation.rateLimited;
      case "invalid_credentials":
      case "already_claimed":
        return t.auth.validation.invalidCredentials;
      default:
        return t.auth.validation.authErrorGeneric;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const idCheck = validateLoginIdentifierInput(identifier, "login");
    if (!idCheck.ok) {
      setError(
        idCheck.errorCode === "unsafe_input"
          ? t.auth.validation.unsafeInput
          : idCheck.errorCode === "required_identifier"
            ? t.auth.validation.requiredIdentifier
            : t.auth.validation.invalidIdentifier
      );
      return;
    }

    if (!password) {
      setError(t.auth.validation.passwordRequired);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    const res = await loginWithPassword({
      identifier: idCheck.value,
      password,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      if (res.error === "password_setup_required" && res.pendingAccount) {
        setPendingSetupAccount(res.pendingAccount);
        setPassword("");
        setError(null);
        return;
      }
      setError(mapServerError(res.error));
      return;
    }

    setPassword("");
    router.push(redirectTarget);
  };

  const handleClaimPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingSetupAccount || isSubmitting) return;

    if (!isPasswordStrong(claimPassword)) {
      setError(t.auth.validation.passwordComplexity);
      return;
    }
    if (claimPassword !== claimConfirmPassword) {
      setError(t.auth.validation.passwordMismatch);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    const res = await claimInitialPassword({
      identifier: pendingSetupAccount.email,
      newPassword: claimPassword,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      setError(mapServerError(res.error));
      return;
    }

    setClaimPassword("");
    setClaimConfirmPassword("");
    router.push(redirectTarget);
  };

  const handleGoogle = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    const res = await loginWithGoogle();
    setIsSubmitting(false);

    if (!res.ok) {
      setError(mapServerError(res.error));
      return;
    }
    router.push(redirectTarget);
  };

  if (pendingSetupAccount) {
    return (
      <AuthShell activeTab="login">
        <div className="text-center mb-6">
          <h2 className="text-2xl font-bold text-ink-light dark:text-ink-dark">
            {t.auth.claimPasswordTitle}
          </h2>
          <p className="mt-1.5 text-sm text-ink-light/70 dark:text-ink-dark/70">
            {t.auth.claimPasswordSub.replace(
              "{account}",
              pendingSetupAccount.nickname || pendingSetupAccount.email
            )}
          </p>
        </div>

        <form onSubmit={handleClaimPasswordSubmit} noValidate className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="claim-new-password"
              className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
            >
              {t.auth.newPasswordLabel}
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
              <input
                id="claim-new-password"
                type={showClaimPassword ? "text" : "password"}
                autoComplete="new-password"
                maxLength={MAX_PASSWORD_LENGTH}
                value={claimPassword}
                onChange={(e) => setClaimPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-12 sm:pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
              <button
                type="button"
                onClick={() => setShowClaimPassword((prev) => !prev)}
                aria-label="Toggle password visibility"
                className="absolute right-1 sm:right-3 top-1/2 -translate-y-1/2 inline-flex size-11 sm:size-auto items-center justify-center text-ink-light/50 dark:text-ink-dark/50 hover:text-ink-light cursor-pointer"
              >
                {showClaimPassword ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-ink-light/60 dark:text-ink-dark/60">
              {t.auth.passwordRule}
            </p>
          </div>

          <div>
            <label
              htmlFor="claim-confirm-password"
              className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
            >
              {t.auth.confirmPasswordLabel}
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
              <input
                id="claim-confirm-password"
                type={showClaimPassword ? "text" : "password"}
                autoComplete="new-password"
                maxLength={MAX_PASSWORD_LENGTH}
                value={claimConfirmPassword}
                onChange={(e) => setClaimConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="h-12 sm:h-11 w-full rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-primary-foreground text-sm font-bold shadow-sm transition-all cursor-pointer"
          >
            {t.auth.setPasswordAndLogin}
          </button>
        </form>

        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => {
              setPendingSetupAccount(null);
              setClaimPassword("");
              setClaimConfirmPassword("");
              setError(null);
            }}
            className="text-xs font-bold text-amber-700 dark:text-primary hover:underline cursor-pointer"
          >
            {t.auth.backToSignIn}
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell activeTab="login">
      <div className="text-center mb-6">
        <h2 className="text-2xl font-bold text-ink-light dark:text-ink-dark">
          {t.auth.welcomeBack}
        </h2>
        <p className="mt-1 text-sm text-ink-light/65 dark:text-ink-dark/65">
          {t.auth.welcomeBackSub}
        </p>
      </div>

      <button
        type="button"
        disabled={isSubmitting}
        onClick={handleGoogle}
        className="flex h-12 sm:h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-primary/30 bg-bg-light dark:bg-bg-dark text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary disabled:opacity-60 transition-colors cursor-pointer"
      >
        <span className="font-bold text-base text-amber-700 dark:text-primary">G</span>
        <span>{t.auth.continueWithGoogle}</span>
      </button>

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-primary/20" />
        <span className="text-[10px] font-bold uppercase tracking-wider text-ink-light/55 dark:text-ink-dark/55">
          {t.auth.orLoginWith}
        </span>
        <div className="h-px flex-1 bg-primary/20" />
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {accountCreated && !error && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
          >
            Account created successfully! Please check your email to confirm
            your address, then sign in.
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="login-identifier"
            className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark"
          >
            {t.auth.nicknameOrEmail}
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
            <input
              id="login-identifier"
              type="text"
              autoComplete="username"
              maxLength={MAX_EMAIL_LENGTH}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="WordMaster99 / you@example.com"
              className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="login-password"
              className="text-xs font-bold text-ink-light dark:text-ink-dark"
            >
              {t.auth.password}
            </label>
            <Link
              href="/forgot-password"
              className="text-xs font-semibold text-amber-700 dark:text-primary hover:underline"
            >
              {t.auth.forgotPassword}
            </Link>
          </div>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              maxLength={MAX_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-12 sm:pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label="Toggle password visibility"
              className="absolute right-1 sm:right-3 top-1/2 -translate-y-1/2 inline-flex size-11 sm:size-auto items-center justify-center text-ink-light/50 dark:text-ink-dark/50 hover:text-ink-light cursor-pointer"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="h-12 sm:h-11 w-full rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-primary-foreground text-sm font-bold shadow-sm transition-all cursor-pointer"
        >
          {t.auth.logInButton}
        </button>
      </form>

      <p className="mt-6 pt-4 border-t border-primary/15 text-center text-xs text-ink-light/70 dark:text-ink-dark/70">
        {t.auth.noAccount}{" "}
        <Link href={signupHref} className="font-bold text-amber-700 dark:text-primary hover:underline">
          {t.auth.signUpTab}
        </Link>
      </p>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-bg-light dark:bg-bg-dark" />}>
      <LoginFormContent />
    </Suspense>
  );
}
