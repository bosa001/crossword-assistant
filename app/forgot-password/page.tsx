"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Mail } from "lucide-react";
import { AuthShell } from "@/app/components/auth/AuthShell";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { MAX_EMAIL_LENGTH, validateEmailInput } from "@/lib/security/validation";

export default function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const check = validateEmailInput(email, "forgot-password");
    if (!check.ok) {
      setError(
        check.errorCode === "unsafe_input"
          ? t.auth.validation.unsafeInput
          : t.auth.validation.invalidEmail
      );
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({ email: check.value }),
      });
      if (!res.ok) {
        setError(t.auth.validation.invalidEmail);
        setIsSubmitting(false);
        return;
      }
      setEmail(check.value);
      setSent(true);
    } catch {
      setError(t.auth.validation.authErrorGeneric);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthShell>
      <div className="text-center mb-6">
        <h2 className="text-2xl font-bold text-ink-light dark:text-ink-dark">
          {t.auth.forgotTitle}
        </h2>
        <p className="mt-1.5 text-sm text-ink-light/65 dark:text-ink-dark/65">
          {t.auth.forgotSub}
        </p>
      </div>

      {sent ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-300 text-center">
          {t.auth.resetSent}
        </div>
      ) : (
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
              {t.auth.emailAddress}
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
              <input
                type="email"
                autoComplete="email"
                maxLength={MAX_EMAIL_LENGTH}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError(null);
                }}
                placeholder="you@example.com"
                className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="h-12 sm:h-11 w-full rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-primary-foreground text-sm font-bold shadow-sm transition-all cursor-pointer"
          >
            {t.auth.sendResetLink}
          </button>
        </form>
      )}

      <div className="mt-6 text-center">
        <Link
          href="/login"
          className="text-xs font-bold text-amber-700 dark:text-primary hover:underline"
        >
          {t.auth.backToLogin}
        </Link>
      </div>
    </AuthShell>
  );
}
