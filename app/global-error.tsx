"use client";

import React, { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { recordSecurityEvent } from "@/lib/security/monitoring";

export default function GlobalErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    recordSecurityEvent({
      type: "runtime_error",
      severity: "high",
      source: "global-error-boundary",
      detail: error?.digest
        ? `Global error (digest: ${error.digest})`
        : error?.name || "Unhandled global error",
    });
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center bg-bg-light text-ink-light px-4 py-12 antialiased">
        <div className="w-full max-w-md rounded-2xl border border-primary/25 bg-surface-light p-8 text-center shadow-lg">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700">
            <AlertTriangle className="size-6" />
          </div>
          <h1 className="text-xl font-bold">Application Error</h1>
          <p className="mt-2 text-sm opacity-75 leading-relaxed">
            The workspace encountered an unexpected error. Please reload to
            continue.
          </p>
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex h-12 sm:h-10 items-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <RotateCcw className="size-4" />
              <span>Reload</span>
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
