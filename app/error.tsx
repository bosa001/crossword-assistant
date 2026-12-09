"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { recordSecurityEvent } from "@/lib/security/monitoring";

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    recordSecurityEvent({
      type: "runtime_error",
      severity: "medium",
      source: "app-error-boundary",
      detail: error?.digest
        ? `Route error (digest: ${error.digest})`
        : error?.name || "Unhandled route error",
    });
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-light dark:bg-bg-dark px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-primary/25 bg-surface-light dark:bg-surface-dark p-8 text-center shadow-lg">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-primary">
          <AlertTriangle className="size-6" />
        </div>
        <h1 className="text-xl font-bold text-ink-light dark:text-ink-dark">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm text-ink-light/70 dark:text-ink-dark/70 leading-relaxed">
          An unexpected error interrupted this page. You can retry safely or
          return to the home page.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-12 sm:h-10 items-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <RotateCcw className="size-4" />
            <span>Try again</span>
          </button>
          <Link
            href="/"
            className="inline-flex h-12 sm:h-10 items-center gap-2 rounded-xl border border-primary/25 px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <Home className="size-4" />
            <span>Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
