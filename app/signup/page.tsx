"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import { AuthShell } from "@/app/components/auth/AuthShell";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useAuth } from "@/app/components/providers/AuthProvider";
import {
  getSafeRedirectTarget,
  isPasswordStrong,
  MAX_EMAIL_LENGTH,
  MAX_NICKNAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  validateEmailInput,
  validateNicknameInput,
} from "@/lib/security/validation";

function SignUpFormContent() {
  const { t } = useI18n();
  const { signupUser, loginWithGoogle } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get("next");
  const redirectTarget = getSafeRedirectTarget(rawNext);
  const loginHref = rawNext
    ? `/login?next=${encodeURIComponent(redirectTarget)}`
    : "/login";

  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mapServerError = (code?: string): string => {
    switch (code) {
      case "unsafe_input":
        return t.auth.validation.unsafeInput;
      case "nickname_min":
        return t.auth.validation.nicknameMin;
      case "nickname_invalid":
        return t.auth.validation.nicknameInvalid;
      case "invalid_email":
        return t.auth.validation.invalidEmail;
      case "password_complexity":
        return t.auth.validation.passwordComplexity;
      case "email_taken":
        return t.auth.validation.emailTaken;
      case "nickname_taken":
        return t.auth.validation.nicknameTaken;
      case "account_deleted":
        return t.auth.validation.accountDeleted;
      case "rate_limited":
        return t.auth.validation.rateLimited;
      case "profile_missing":
        return t.auth.validation.profileMissing;
      case "supabase_not_configured":
        return t.auth.validation.supabaseNotConfigured;
      case "auth_service_unavailable":
        return t.auth.validation.authServiceUnavailable;
      case "network_error":
        return t.auth.validation.networkError;
      default:
        return t.auth.validation.authErrorGeneric;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const nickCheck = validateNicknameInput(nickname, "signup");
    if (!nickCheck.ok) {
      if (nickCheck.errorCode === "unsafe_input") {
        setError(t.auth.validation.unsafeInput);
      } else if (nickCheck.errorCode === "nickname_min") {
        setError(t.auth.validation.nicknameMin);
      } else {
        setError(t.auth.validation.nicknameInvalid);
      }
      return;
    }

    const emailCheck = validateEmailInput(email, "signup");
    if (!emailCheck.ok) {
      setError(
        emailCheck.errorCode === "unsafe_input"
          ? t.auth.validation.unsafeInput
          : t.auth.validation.invalidEmail
      );
      return;
    }

    if (!isPasswordStrong(password)) {
      setError(t.auth.validation.passwordComplexity);
      return;
    }
    if (!agreed) {
      setError(t.auth.validation.acceptTerms);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    const res = await signupUser({
      nickname: nickCheck.value,
      email: emailCheck.value,
      password,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      setError(mapServerError(res.error));
      return;
    }
    setPassword("");
    if (res.requiresEmailConfirmation) {
      const params = new URLSearchParams({ created: "1" });
      if (res.email ?? emailCheck.value) {
        params.set("email", res.email ?? emailCheck.value);
      }
      if (rawNext) {
        params.set("next", redirectTarget);
      }
      router.push(`/login?${params.toString()}`);
      return;
    }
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

  return (
    <AuthShell activeTab="signup">
      <div className="text-center mb-6">
        <h2 className="text-2xl font-bold text-ink-light dark:text-ink-dark">
          {t.auth.createAccount}
        </h2>
        <p className="mt-1 text-sm text-ink-light/65 dark:text-ink-dark/65">
          {t.auth.createAccountSub}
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
          {t.auth.orContinueEmail}
        </span>
        <div className="h-px flex-1 bg-primary/20" />
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark">
            {t.auth.nickname}
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
            <input
              type="text"
              autoComplete="username"
              maxLength={MAX_NICKNAME_LENGTH + 8}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="WordMaster99"
              className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark">
            {t.auth.emailAddress}
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
            <input
              type="email"
              autoComplete="email"
              maxLength={MAX_EMAIL_LENGTH}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold mb-1.5 text-ink-light dark:text-ink-dark">
            {t.auth.password}
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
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
          <p className="mt-1.5 text-[11px] text-ink-light/60 dark:text-ink-dark/60">
            {t.auth.passwordRule}
          </p>
        </div>

        <label className="flex min-h-12 sm:min-h-0 items-center sm:items-start gap-2.5 text-xs text-ink-light/80 dark:text-ink-dark/80 cursor-pointer">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="mt-0 sm:mt-0.5 size-5 sm:size-4 rounded border-primary/40 text-primary focus:ring-primary"
          />
          <span>
            {t.auth.agreeTermsPrefix}{" "}
            <Link href="/terms" className="font-semibold text-amber-700 dark:text-primary hover:underline">
              {t.auth.termsOfService}
            </Link>{" "}
            {t.auth.and}{" "}
            <Link href="/privacy" className="font-semibold text-amber-700 dark:text-primary hover:underline">
              {t.auth.privacyPolicy}
            </Link>
          </span>
        </label>

        <button
          type="submit"
          disabled={isSubmitting}
          className="h-12 sm:h-11 w-full rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-primary-foreground text-sm font-bold shadow-sm transition-all cursor-pointer"
        >
          {t.auth.startSearchingButton}
        </button>
      </form>

      <p className="mt-6 pt-4 border-t border-primary/15 text-center text-xs text-ink-light/70 dark:text-ink-dark/70">
        {t.auth.haveAccount}{" "}
        <Link href={loginHref} className="font-bold text-amber-700 dark:text-primary hover:underline">
          {t.auth.logInTab}
        </Link>
      </p>
    </AuthShell>
  );
}

export default function SignUpPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-bg-light dark:bg-bg-dark" />}>
      <SignUpFormContent />
    </Suspense>
  );
}
