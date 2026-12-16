"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_FORUM_NOW_MS,
  FORUM_STORAGE_KEY,
  FORUM_UPDATED_EVENT,
  getInitialForumState,
  loadForumState,
  mergeServerPostFlagsInState,
  saveForumState,
  syncForumCategoriesInState,
  type ForumStoreState,
} from "@/lib/forum/store";
import type {
  ForumCategory,
  ForumPostFlag,
  ForumPostFlagStatus,
} from "@/lib/types/domain";

let serverSnapshot: ForumStoreState | null = null;
let cachedRaw: string | null | undefined = undefined;
let cachedSnapshot: ForumStoreState | null = null;
let categoriesSyncPromise: Promise<void> | null = null;

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleUpdate = () => callback();
  window.addEventListener(FORUM_UPDATED_EVENT, handleUpdate);
  window.addEventListener("storage", handleUpdate);

  return () => {
    window.removeEventListener(FORUM_UPDATED_EVENT, handleUpdate);
    window.removeEventListener("storage", handleUpdate);
  };
}

function getServerSnapshot(): ForumStoreState {
  if (!serverSnapshot) {
    serverSnapshot = getInitialForumState();
  }
  return serverSnapshot;
}

function getClientSnapshot(): ForumStoreState {
  const fallback = getServerSnapshot();
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(FORUM_STORAGE_KEY);
    if (raw === cachedRaw && cachedSnapshot) {
      return cachedSnapshot;
    }
    cachedRaw = raw;
    cachedSnapshot = raw ? loadForumState() : fallback;
    return cachedSnapshot;
  } catch {
    return fallback;
  }
}

export function useForumStore(): ForumStoreState {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}

interface PublicForumCategoriesResponse {
  ok?: boolean;
  supabaseConfigured?: boolean;
  categories?: ForumCategory[];
}

interface ForumReportsApiResponse {
  ok?: boolean;
  reports?: ForumPostFlag[];
}

export async function refreshForumCategoriesFromServer(): Promise<void> {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  try {
    const res = await fetch("/api/forum/categories", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) return;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) return;
    const data = (await res.json()) as PublicForumCategoriesResponse;
    if (
      data.ok &&
      data.supabaseConfigured &&
      Array.isArray(data.categories) &&
      data.categories.length > 0
    ) {
      const current = loadForumState();
      const synced = syncForumCategoriesInState(current, data.categories);
      if (synced !== current) {
        saveForumState(synced);
      }
    }
  } catch {
    // ignore transient network errors during background sync
  }
}

export async function refreshForumReportsFromServer(): Promise<void> {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  try {
    const res = await fetch("/api/forum/reports", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) return;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) return;
    const data = (await res.json()) as ForumReportsApiResponse;
    if (data.ok && Array.isArray(data.reports) && data.reports.length > 0) {
      const current = loadForumState();
      const merged = mergeServerPostFlagsInState(current, data.reports);
      if (merged !== current) {
        saveForumState(merged);
      }
    }
  } catch {
    // ignore transient network errors during background sync
  }
}

export async function syncReportDecisionToServer(input: {
  flagId: number;
  postId?: number;
  reportedById?: string;
  decision: ForumPostFlagStatus;
  deletePost?: boolean;
  resolutionNote?: string;
}): Promise<void> {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  try {
    await fetch("/api/forum/reports", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    // ignore transient network errors during background sync
  }
}

function ensureForumCategoriesSynced(): void {
  if (typeof window === "undefined") return;
  if (!categoriesSyncPromise) {
    categoriesSyncPromise = refreshForumCategoriesFromServer();
  }
}

export function useForumCategoriesSync(): void {
  useEffect(() => {
    ensureForumCategoriesSynced();
  }, []);
}

export function useLiveNowMs(): number {
  const [nowMs, setNowMs] = useState<number>(DEFAULT_FORUM_NOW_MS);

  useEffect(() => {
    const timer = window.setTimeout(() => setNowMs(Date.now()), 0);
    const interval = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, []);

  return nowMs;
}
