"use client";

import React, { Component, type ReactNode } from "react";
import { AlertCircle, Loader2, RotateCcw } from "lucide-react";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useGlobalLoading } from "@/lib/loading/LoadingContext";
import { formatEstimatedSeconds } from "@/lib/loading/progress";

export function GlobalLoadingBar() {
  const { isGlobalLoading, globalLabel, globalProgress } = useGlobalLoading();

  if (!isGlobalLoading) return null;

  const pct = Math.max(8, Math.min(100, globalProgress));

  return (
    <div
      className="fixed inset-x-0 top-0 z-50 pointer-events-none"
      aria-live="polite"
      aria-atomic="true"
    >
      <div
        role="progressbar"
        aria-label={globalLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={globalLabel}
        className="h-[3px] w-full bg-primary/15 overflow-hidden"
      >
        <div
          className="h-full bg-primary transition-[width] duration-150 ease-out motion-reduce:transition-none"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="sr-only">{globalLabel}</span>
    </div>
  );
}

interface OperationProgressBarProps {
  label: string;
  progress: number;
  estimatedRemainingMs?: number;
  compact?: boolean;
}

export function OperationProgressBar({
  label,
  progress,
  estimatedRemainingMs,
  compact = false,
}: OperationProgressBarProps) {
  const { t } = useI18n();
  const safePct = Math.max(0, Math.min(100, Math.round(progress)));
  const etaText =
    typeof estimatedRemainingMs === "number" && estimatedRemainingMs > 0
      ? t.loading.estimatedRemaining.replace(
          "{seconds}",
          formatEstimatedSeconds(estimatedRemainingMs)
        )
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={compact ? "space-y-1.5" : "space-y-2"}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-2 font-bold text-ink-light dark:text-ink-dark">
          <Loader2
            className="size-3.5 text-amber-700 dark:text-primary animate-spin motion-reduce:animate-none shrink-0"
            aria-hidden="true"
          />
          <span>{label}</span>
        </span>
        <span className="inline-flex items-center gap-2 text-ink-light/70 dark:text-ink-dark/70 tabular-nums">
          {etaText && <span>{etaText}</span>}
          <span className="font-semibold text-amber-800 dark:text-primary">
            {safePct}%
          </span>
        </span>
      </div>

      <div
        role="progressbar"
        aria-label={label || t.loading.progressLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={safePct}
        aria-valuetext={etaText ? `${label} (${safePct}%, ${etaText})` : `${label} (${safePct}%)`}
        className="h-1.5 w-full overflow-hidden rounded-full bg-primary/20"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-150 ease-out motion-reduce:transition-none"
          style={{ width: `${safePct}%` }}
        />
      </div>
    </div>
  );
}

interface ErrorRetryPanelProps {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry: () => void;
  onDismiss?: () => void;
}

export function ErrorRetryPanel({
  title,
  message,
  retryLabel,
  onRetry,
  onDismiss,
}: ErrorRetryPanelProps) {
  const { t } = useI18n();

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-red-500/35 bg-red-500/10 p-4 text-sm"
    >
      <div className="flex items-start gap-3 min-w-0">
        <AlertCircle
          className="size-5 shrink-0 text-red-600 dark:text-red-400 mt-0.5"
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="font-bold text-red-800 dark:text-red-200">
            {title || t.loading.errorTitle}
          </p>
          <p className="mt-0.5 text-xs sm:text-sm text-red-700/90 dark:text-red-300/90 leading-relaxed">
            {message}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex h-12 sm:h-10 items-center justify-center rounded-xl border border-red-500/30 bg-surface-light dark:bg-surface-dark px-3.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:border-red-500/50 cursor-pointer whitespace-nowrap"
          >
            {t.pwa.dismiss}
          </button>
        )}
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 px-4 text-xs sm:text-sm font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          <span>{retryLabel || t.loading.retryAction}</span>
        </button>
      </div>
    </div>
  );
}

interface SectionErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackDesc?: string;
  retryLabel?: string;
  onRetry?: () => void;
}

interface SectionErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class SectionErrorBoundaryImpl extends Component<
  SectionErrorBoundaryProps,
  SectionErrorBoundaryState
> {
  state: SectionErrorBoundaryState = {
    hasError: false,
    errorMessage: "",
  };

  static getDerivedStateFromError(error: Error): SectionErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || "",
    };
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: "" });
    this.props.onRetry?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <ErrorRetryPanel
          title={this.props.fallbackTitle}
          message={this.props.fallbackDesc || this.state.errorMessage}
          retryLabel={this.props.retryLabel}
          onRetry={this.handleReset}
        />
      );
    }
    return this.props.children;
  }
}

export function SectionErrorBoundary({
  children,
  fallbackTitle,
  fallbackDesc,
  retryLabel,
  onRetry,
}: SectionErrorBoundaryProps) {
  const { t } = useI18n();
  return (
    <SectionErrorBoundaryImpl
      fallbackTitle={fallbackTitle || t.loading.boundaryTitle}
      fallbackDesc={fallbackDesc || t.loading.boundaryDesc}
      retryLabel={retryLabel || t.loading.retryAction}
      onRetry={onRetry}
    >
      {children}
    </SectionErrorBoundaryImpl>
  );
}
