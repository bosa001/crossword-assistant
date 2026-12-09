"use client";

import { useSyncExternalStore } from "react";
import { MOCK_SUBMISSIONS } from "@/lib/mocks/data";
import {
  SUBMISSIONS_KEY,
  SUBMISSIONS_UPDATED_EVENT,
  loadSubmissions,
} from "@/lib/dashboard/store";
import type { DictionarySubmission } from "@/lib/types/domain";

const SERVER_SNAPSHOT: DictionarySubmission[] = MOCK_SUBMISSIONS;
let cachedRaw: string | null | undefined = undefined;
let cachedSnapshot: DictionarySubmission[] = SERVER_SNAPSHOT;

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleCustom = () => callback();
  const handleStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === SUBMISSIONS_KEY) {
      callback();
    }
  };

  window.addEventListener(SUBMISSIONS_UPDATED_EVENT, handleCustom);
  window.addEventListener("storage", handleStorage);

  return () => {
    window.removeEventListener(SUBMISSIONS_UPDATED_EVENT, handleCustom);
    window.removeEventListener("storage", handleStorage);
  };
}

function getClientSnapshot(): DictionarySubmission[] {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(SUBMISSIONS_KEY);
    if (raw === cachedRaw) {
      return cachedSnapshot;
    }
    cachedRaw = raw;
    cachedSnapshot = raw ? loadSubmissions() : SERVER_SNAPSHOT;
    return cachedSnapshot;
  } catch {
    return SERVER_SNAPSHOT;
  }
}

function getServerSnapshot(): DictionarySubmission[] {
  return SERVER_SNAPSHOT;
}

export function useSubmissionsStore(): DictionarySubmission[] {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
