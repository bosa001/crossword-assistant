"use client";

import React, { useRef, useState } from "react";
import { ArrowDown, Loader2, RefreshCw } from "lucide-react";
import { ErrorRetryPanel } from "@/app/components/common/LoadingIndicators";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  calculatePullDistance,
  PULL_REFRESH_THRESHOLD_PX,
  resolvePullAction,
} from "@/lib/loading/progress";

interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  disabled?: boolean;
  children: React.ReactNode;
}

export function PullToRefresh({
  onRefresh,
  disabled = false,
  children,
}: PullToRefreshProps) {
  const { t } = useI18n();
  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const isTrackingRef = useRef(false);

  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const runRefresh = async () => {
    if (isRefreshing) return;
    setRefreshError(null);
    setIsRefreshing(true);
    setPullDistance(52);
    try {
      await onRefresh();
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : t.loading.offlineRefreshError;
      setRefreshError(msg);
    } finally {
      setIsRefreshing(false);
      setPullDistance(0);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (disabled || isRefreshing || e.touches.length !== 1) return;
    if (typeof window !== "undefined" && window.scrollY > 2) return;
    startYRef.current = e.touches[0].clientY;
    startXRef.current = e.touches[0].clientX;
    isTrackingRef.current = true;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      !isTrackingRef.current ||
      startYRef.current === null ||
      startXRef.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }

    const dy = e.touches[0].clientY - startYRef.current;
    const dx = e.touches[0].clientX - startXRef.current;

    if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
      if (dy <= 0) setPullDistance(0);
      return;
    }

    if (typeof window !== "undefined" && window.scrollY > 2) {
      isTrackingRef.current = false;
      setPullDistance(0);
      return;
    }

    setPullDistance(calculatePullDistance(dy));
  };

  const handleTouchEnd = () => {
    if (!isTrackingRef.current) return;
    isTrackingRef.current = false;
    startYRef.current = null;
    startXRef.current = null;

    if (resolvePullAction(pullDistance) === "refresh") {
      void runRefresh();
    } else {
      setPullDistance(0);
    }
  };

  const readyToRelease = pullDistance >= PULL_REFRESH_THRESHOLD_PX;
  const showIndicator = pullDistance > 8 || isRefreshing;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className="relative touch-pan-y"
    >
      {/* Mobile Pull-to-Refresh Indicator */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sm:hidden overflow-hidden transition-[height,opacity] duration-150 motion-reduce:transition-none"
        style={{
          height: showIndicator ? `${Math.max(44, pullDistance)}px` : "0px",
          opacity: showIndicator ? 1 : 0,
        }}
      >
        <div className="flex h-full items-center justify-center gap-2 text-xs font-bold text-amber-800 dark:text-primary">
          {isRefreshing ? (
            <>
              <Loader2
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              <span>{t.loading.refreshing}</span>
            </>
          ) : readyToRelease ? (
            <>
              <RefreshCw className="size-4" aria-hidden="true" />
              <span>{t.loading.releaseToRefresh}</span>
            </>
          ) : (
            <>
              <ArrowDown className="size-4" aria-hidden="true" />
              <span>{t.loading.pullToRefreshHint}</span>
            </>
          )}
        </div>
      </div>

      {refreshError && (
        <div className="mb-4">
          <ErrorRetryPanel
            message={refreshError}
            onRetry={() => {
              void runRefresh();
            }}
            onDismiss={() => setRefreshError(null)}
          />
        </div>
      )}

      <div
        style={{
          transform:
            pullDistance > 0 && !isRefreshing
              ? `translate3d(0, ${Math.min(24, Math.round(pullDistance * 0.2))}px, 0)`
              : "translate3d(0, 0, 0)",
          transition:
            pullDistance === 0 || isRefreshing
              ? "transform 180ms cubic-bezier(0.16, 1, 0.3, 1)"
              : "none",
        }}
        className="motion-reduce:transition-none"
      >
        {children}
      </div>
    </div>
  );
}
