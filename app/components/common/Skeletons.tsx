"use client";

import React from "react";
import { OperationProgressBar } from "@/app/components/common/LoadingIndicators";
import { useI18n } from "@/app/components/providers/LanguageProvider";

interface SearchResultsSkeletonProps {
  rows?: number;
  statusText?: string;
  progress?: number;
  estimatedRemainingMs?: number;
}

export function SearchResultsSkeleton({
  rows = 5,
  statusText,
  progress = 42,
  estimatedRemainingMs,
}: SearchResultsSkeletonProps) {
  const { t } = useI18n();
  const label = statusText || t.loading.searchingWords;

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="overflow-hidden rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark shadow-sm"
    >
      <div className="border-b border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 px-5 py-3.5">
        <OperationProgressBar
          label={label}
          progress={progress}
          estimatedRemainingMs={estimatedRemainingMs}
        />
      </div>

      <div aria-hidden="true">
        <div className="hidden sm:grid grid-cols-12 gap-4 bg-primary/18 px-5 py-3">
          <div className="col-span-3 h-3 w-16 rounded bg-primary/35" />
          <div className="col-span-2 h-3 w-12 rounded bg-primary/30" />
          <div className="col-span-7 h-3 w-20 rounded bg-primary/30" />
        </div>

        <div className="divide-y divide-primary/15">
          {Array.from({ length: rows }).map((_, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 sm:grid-cols-12 items-start gap-3 sm:gap-4 px-5 py-4 animate-pulse motion-reduce:animate-none"
            >
              <div className="sm:col-span-3 space-y-2">
                <div className="h-5 w-28 rounded-md bg-primary/25" />
                <div className="h-4 w-16 rounded-md bg-primary/12" />
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <div className="h-6 w-14 rounded-md bg-primary/20" />
                <div className="h-3 w-12 rounded bg-primary/10" />
              </div>
              <div className="sm:col-span-7 space-y-2">
                <div className="h-4 w-11/12 rounded bg-primary/15" />
                <div className="h-4 w-3/4 rounded bg-primary/10" />
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-primary/15 px-5 py-3.5 bg-bg-light/50 dark:bg-bg-dark/40 animate-pulse motion-reduce:animate-none">
          <div className="h-4 w-36 rounded bg-primary/15" />
          <div className="flex items-center gap-1.5">
            <div className="size-9 rounded-lg bg-primary/15" />
            <div className="size-9 rounded-lg bg-primary/20" />
            <div className="size-9 rounded-lg bg-primary/15" />
          </div>
        </div>
      </div>

      <span className="sr-only">{label}</span>
    </div>
  );
}

export function SearchWorkspaceSkeleton() {
  const { t } = useI18n();

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="space-y-6"
    >
      <div aria-hidden="true" className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3 animate-pulse motion-reduce:animate-none">
          <div className="space-y-2">
            <div className="h-7 w-64 rounded-lg bg-primary/20" />
            <div className="h-4 w-80 max-w-full rounded bg-primary/12" />
          </div>
          <div className="h-9 w-40 rounded-xl bg-primary/15" />
        </div>

        <div className="flex flex-col sm:flex-row gap-3 rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-4 animate-pulse motion-reduce:animate-none">
          <div className="h-12 sm:w-44 rounded-xl bg-primary/15" />
          <div className="h-12 flex-1 rounded-xl bg-primary/10" />
          <div className="h-12 sm:w-32 rounded-xl bg-primary/25" />
        </div>

        <div className="h-14 rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark px-5 flex items-center justify-between animate-pulse motion-reduce:animate-none">
          <div className="h-4 w-36 rounded bg-primary/15" />
          <div className="h-4 w-24 rounded bg-primary/12" />
        </div>
      </div>

      <SearchResultsSkeleton
        rows={4}
        statusText={t.loading.loadingResults}
        progress={35}
      />
      <span className="sr-only">{t.loading.loadingResults}</span>
    </div>
  );
}

export function ForumTopicsSkeleton({
  rows = 5,
  statusText,
}: {
  rows?: number;
  statusText?: string;
}) {
  const { t } = useI18n();
  const label = statusText || t.loading.loadingForum;

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="space-y-3"
    >
      <div className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 px-5 py-3 shadow-sm">
        <OperationProgressBar label={label} progress={55} compact />
      </div>

      <div aria-hidden="true" className="space-y-3">
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 sm:p-5 shadow-sm space-y-3 animate-pulse motion-reduce:animate-none"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="size-7 rounded-full bg-primary/20" />
                <div className="h-4 w-28 rounded bg-primary/15" />
                <div className="h-5 w-20 rounded-md bg-primary/12" />
              </div>
              <div className="h-7 w-24 rounded-lg bg-primary/15" />
            </div>
            <div className="space-y-2">
              <div className="h-5 w-2/3 rounded-md bg-primary/20" />
              <div className="h-3.5 w-11/12 rounded bg-primary/12" />
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-primary/12">
              <div className="h-6 w-28 rounded-lg bg-primary/15" />
              <div className="h-3.5 w-32 rounded bg-primary/10" />
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function ForumDetailSkeleton({
  statusText,
}: {
  statusText?: string;
}) {
  const { t } = useI18n();
  const label = statusText || t.loading.loadingTopicDetail;

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="space-y-5"
    >
      <div className="rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-5 shadow-sm">
        <OperationProgressBar label={label} progress={48} compact />
        <div
          aria-hidden="true"
          className="mt-4 space-y-3 animate-pulse motion-reduce:animate-none"
        >
          <div className="h-7 w-3/4 rounded-lg bg-primary/20" />
          <div className="h-4 w-48 rounded bg-primary/12" />
          <div className="h-4 w-full rounded bg-primary/10" />
          <div className="h-4 w-5/6 rounded bg-primary/10" />
        </div>
      </div>

      <div aria-hidden="true" className="space-y-3">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-4 sm:p-5 shadow-sm space-y-3 animate-pulse motion-reduce:animate-none"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="size-8 rounded-full bg-primary/20" />
                <div className="h-4 w-32 rounded bg-primary/15" />
              </div>
              <div className="h-7 w-20 rounded-lg bg-primary/15" />
            </div>
            <div className="h-3.5 w-full rounded bg-primary/10" />
            <div className="h-3.5 w-2/3 rounded bg-primary/10" />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function TableResultsSkeleton({
  rows = 5,
  statusText,
}: {
  rows?: number;
  statusText?: string;
}) {
  const { t } = useI18n();
  const label = statusText || t.loading.loadingDashboard;

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="overflow-hidden rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark shadow-sm"
    >
      <div className="border-b border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 px-5 py-3">
        <OperationProgressBar label={label} progress={45} compact />
      </div>

      <div aria-hidden="true" className="divide-y divide-primary/12">
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="grid grid-cols-1 sm:grid-cols-12 gap-3 px-5 py-4 animate-pulse motion-reduce:animate-none"
          >
            <div className="sm:col-span-2 h-4 w-16 rounded bg-primary/20" />
            <div className="sm:col-span-3 h-4 w-28 rounded bg-primary/15" />
            <div className="sm:col-span-4 h-4 w-full rounded bg-primary/12" />
            <div className="sm:col-span-2 h-5 w-20 rounded bg-primary/15" />
            <div className="sm:col-span-1 h-6 w-12 rounded bg-primary/10 sm:ml-auto" />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function GenericPageSkeleton() {
  const { t } = useI18n();

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6 space-y-6"
    >
      <div className="rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-5 shadow-sm">
        <OperationProgressBar label={t.loading.globalNavigating} progress={40} />
      </div>
      <TableResultsSkeleton rows={4} statusText={t.loading.loadingResults} />
      <span className="sr-only">{t.loading.globalNavigating}</span>
    </div>
  );
}
