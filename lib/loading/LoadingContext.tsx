"use client";

import React, {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useI18n } from "@/app/components/providers/LanguageProvider";

export interface GlobalLoadingTask {
  id: string;
  label: string;
  progress: number;
  estimatedMs?: number;
}

interface LoadingContextValue {
  isGlobalLoading: boolean;
  globalLabel: string;
  globalProgress: number;
  startTask: (id: string, label: string, estimatedMs?: number) => void;
  updateTask: (id: string, progress: number, label?: string) => void;
  finishTask: (id: string) => void;
}

const LoadingContext = createContext<LoadingContextValue | undefined>(undefined);

function RouteTransitionObserver({
  onStartNav,
  onFinishNav,
}: {
  onStartNav: () => void;
  onFinishNav: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;
  const isFirstRenderRef = useRef(true);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
        return;
      }

      try {
        const dest = new URL(anchor.href, window.location.href);
        if (dest.origin !== window.location.origin) return;
        if (
          dest.pathname === window.location.pathname &&
          dest.search === window.location.search
        ) {
          return;
        }
        onStartNav();
      } catch {
        // Ignore malformed URLs
      }
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [onStartNav]);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      onFinishNav();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [routeKey, onFinishNav]);

  return null;
}

export function LoadingProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [tasks, setTasks] = useState<GlobalLoadingTask[]>([]);
  const navSafetyTimerRef = useRef<number | null>(null);

  const startTask = useCallback(
    (id: string, label: string, estimatedMs?: number) => {
      setTasks((prev) => {
        const without = prev.filter((item) => item.id !== id);
        return [
          ...without,
          { id, label, progress: 18, estimatedMs },
        ];
      });
    },
    []
  );

  const updateTask = useCallback(
    (id: string, progress: number, label?: string) => {
      setTasks((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                progress: Math.max(0, Math.min(100, Math.round(progress))),
                label: label ?? item.label,
              }
            : item
        )
      );
    },
    []
  );

  const finishTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleStartNav = useCallback(() => {
    if (navSafetyTimerRef.current !== null) {
      window.clearTimeout(navSafetyTimerRef.current);
    }
    startTask("route-nav", t.loading.globalNavigating, 600);
    navSafetyTimerRef.current = window.setTimeout(() => {
      finishTask("route-nav");
      navSafetyTimerRef.current = null;
    }, 3500);
  }, [startTask, finishTask, t.loading.globalNavigating]);

  const handleFinishNav = useCallback(() => {
    if (navSafetyTimerRef.current !== null) {
      window.clearTimeout(navSafetyTimerRef.current);
      navSafetyTimerRef.current = null;
    }
    finishTask("route-nav");
  }, [finishTask]);

  useEffect(() => {
    const hasRouteNav = tasks.some((tItem) => tItem.id === "route-nav");
    if (!hasRouteNav) return;

    const interval = window.setInterval(() => {
      setTasks((prev) =>
        prev.map((item) =>
          item.id === "route-nav" && item.progress < 90
            ? {
                ...item,
                progress: Math.min(90, item.progress + Math.max(4, Math.round((90 - item.progress) * 0.3))),
              }
            : item
        )
      );
    }, 140);

    return () => window.clearInterval(interval);
  }, [tasks]);

  useEffect(() => {
    return () => {
      if (navSafetyTimerRef.current !== null) {
        window.clearTimeout(navSafetyTimerRef.current);
      }
    };
  }, []);

  const activeTask = tasks[tasks.length - 1];
  const value = useMemo<LoadingContextValue>(
    () => ({
      isGlobalLoading: tasks.length > 0,
      globalLabel: activeTask?.label ?? t.loading.globalNavigating,
      globalProgress: activeTask?.progress ?? 0,
      startTask,
      updateTask,
      finishTask,
    }),
    [tasks.length, activeTask, t.loading.globalNavigating, startTask, updateTask, finishTask]
  );

  return (
    <LoadingContext.Provider value={value}>
      <Suspense fallback={null}>
        <RouteTransitionObserver
          onStartNav={handleStartNav}
          onFinishNav={handleFinishNav}
        />
      </Suspense>
      {children}
    </LoadingContext.Provider>
  );
}

export function useGlobalLoading() {
  const ctx = useContext(LoadingContext);
  if (!ctx) {
    throw new Error("useGlobalLoading must be used within LoadingProvider");
  }
  return ctx;
}
