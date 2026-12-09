"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_FORUM_NOW_MS,
  FORUM_STORAGE_KEY,
  FORUM_UPDATED_EVENT,
  getInitialForumState,
  loadForumState,
  type ForumStoreState,
} from "@/lib/forum/store";

let serverSnapshot: ForumStoreState | null = null;
let cachedRaw: string | null | undefined = undefined;
let cachedSnapshot: ForumStoreState | null = null;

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
