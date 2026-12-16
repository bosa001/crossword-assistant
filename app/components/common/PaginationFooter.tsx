"use client";

import React, { useCallback, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const DEFAULT_PAGE_SIZE_OPTIONS = [5, 10, 20, 50];
const pageSizeListeners = new Set<() => void>();

export function useStoredPageSize(
  storageKey: string,
  options: readonly number[] = DEFAULT_PAGE_SIZE_OPTIONS,
  defaultSize = 10
): [number, (nextSize: number) => void] {
  const subscribe = useCallback(
    (listener: () => void) => {
      pageSizeListeners.add(listener);
      const onStorage = (e: StorageEvent) => {
        if (e.key === storageKey) listener();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        pageSizeListeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
    [storageKey]
  );

  const getSnapshot = useCallback(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = Number(raw);
        if (options.includes(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return defaultSize;
  }, [storageKey, options, defaultSize]);

  const getServerSnapshot = useCallback(() => defaultSize, [defaultSize]);

  const pageSize = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  const setStoredPageSize = useCallback(
    (nextSize: number) => {
      if (!options.includes(nextSize)) return;
      try {
        window.localStorage.setItem(storageKey, String(nextSize));
      } catch {
        // ignore storage errors
      }
      pageSizeListeners.forEach((listener) => listener());
    },
    [storageKey, options]
  );

  return [pageSize, setStoredPageSize];
}

type PaginationToken = number | "ellipsis-left" | "ellipsis-right";

export function getPaginationTokens(
  currentPage: number,
  totalPages: number
): PaginationToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const tokens: PaginationToken[] = [1];
  const windowStart = Math.max(
    2,
    Math.min(currentPage - 1, totalPages - 3)
  );
  const windowEnd = Math.min(
    totalPages - 1,
    Math.max(currentPage + 1, 4)
  );

  if (windowStart > 2) {
    tokens.push("ellipsis-left");
  }
  for (let p = windowStart; p <= windowEnd; p += 1) {
    tokens.push(p);
  }
  if (windowEnd < totalPages - 1) {
    tokens.push("ellipsis-right");
  }
  tokens.push(totalPages);

  return tokens;
}

interface PaginationFooterProps {
  currentPage: number;
  totalPages: number;
  pageSize: number;
  totalResults: number;
  fromIdx: number;
  toIdx: number;
  showingLabel: string;
  perPageLabel: string;
  previousLabel: string;
  nextLabel: string;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
  pageSizeOptions?: number[];
}

export function PaginationFooter({
  currentPage,
  totalPages,
  pageSize,
  totalResults,
  fromIdx,
  toIdx,
  showingLabel,
  perPageLabel,
  previousLabel,
  nextLabel,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
}: PaginationFooterProps) {
  const safePage = Math.max(1, Math.min(currentPage, totalPages));
  const tokens = getPaginationTokens(safePage, totalPages);

  return (
    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 border-t border-primary/15 px-5 py-3.5 bg-bg-light/50 dark:bg-bg-dark/40 text-xs">
      <div className="flex flex-wrap items-center justify-between sm:justify-start gap-3">
        <span className="text-ink-light/70 dark:text-ink-dark/70 tabular-nums">
          {showingLabel
            .replace("{from}", String(fromIdx))
            .replace("{to}", String(toIdx))
            .replace("{total}", String(totalResults))}
        </span>
        <label className="inline-flex items-center gap-1.5 text-ink-light/70 dark:text-ink-dark/70">
          <span>{perPageLabel}:</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="h-12 sm:h-9 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 font-bold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          disabled={safePage <= 1}
          aria-label={previousLabel}
          className="inline-flex size-12 sm:size-9 items-center justify-center rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <ChevronLeft className="size-4" />
        </button>

        {tokens.map((token) => {
          if (token === "ellipsis-left" || token === "ellipsis-right") {
            return (
              <span
                key={token}
                aria-hidden="true"
                className="inline-flex size-9 items-center justify-center text-ink-light/50 dark:text-ink-dark/50 select-none"
              >
                …
              </span>
            );
          }

          return (
            <button
              key={token}
              type="button"
              onClick={() => onPageChange(token)}
              aria-current={token === safePage ? "page" : undefined}
              className={`inline-flex size-12 sm:size-9 items-center justify-center rounded-lg text-xs font-bold tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                token === safePage
                  ? "bg-primary text-primary-foreground"
                  : "border border-primary/25 bg-surface-light dark:bg-surface-dark hover:border-primary"
              }`}
            >
              {token}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          disabled={safePage >= totalPages}
          aria-label={nextLabel}
          className="inline-flex size-12 sm:size-9 items-center justify-center rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
}
