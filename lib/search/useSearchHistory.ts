"use client";

import { useSyncExternalStore } from "react";
import {
  SEARCH_HISTORY_STORAGE_KEY,
  SEARCH_HISTORY_UPDATED_EVENT,
  loadSearchHistory,
} from "@/lib/search/preferences";
import type { SearchHistoryItem } from "@/lib/types/domain";

const SERVER_SNAPSHOT: SearchHistoryItem[] = [];
let cachedRaw: string | null | undefined = undefined;
let cachedSnapshot: SearchHistoryItem[] = SERVER_SNAPSHOT;

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleUpdate = () => callback();
  window.addEventListener(SEARCH_HISTORY_UPDATED_EVENT, handleUpdate);
  window.addEventListener("storage", handleUpdate);

  return () => {
    window.removeEventListener(SEARCH_HISTORY_UPDATED_EVENT, handleUpdate);
    window.removeEventListener("storage", handleUpdate);
  };
}

function getClientSnapshot(): SearchHistoryItem[] {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedSnapshot;
    }
    cachedRaw = raw;
    cachedSnapshot = raw ? loadSearchHistory() : SERVER_SNAPSHOT;
    return cachedSnapshot;
  } catch {
    return SERVER_SNAPSHOT;
  }
}

function getServerSnapshot(): SearchHistoryItem[] {
  return SERVER_SNAPSHOT;
}

export function useSearchHistory(): SearchHistoryItem[] {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
