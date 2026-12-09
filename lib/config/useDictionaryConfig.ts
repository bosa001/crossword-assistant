"use client";

import { useSyncExternalStore } from "react";
import {
  DICTIONARY_CONFIG_STORAGE_KEY,
  DICTIONARY_CONFIG_UPDATED_EVENT,
  getInitialDictionaryConfig,
  loadDictionaryConfig,
} from "@/lib/config/dictionaryConfig";
import type { DictionarySystemConfig } from "@/lib/types/domain";

const SERVER_SNAPSHOT: DictionarySystemConfig = getInitialDictionaryConfig();
let cachedRaw: string | null | undefined = undefined;
let cachedSnapshot: DictionarySystemConfig = SERVER_SNAPSHOT;

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleUpdate = () => callback();
  window.addEventListener(DICTIONARY_CONFIG_UPDATED_EVENT, handleUpdate);
  window.addEventListener("storage", handleUpdate);

  return () => {
    window.removeEventListener(DICTIONARY_CONFIG_UPDATED_EVENT, handleUpdate);
    window.removeEventListener("storage", handleUpdate);
  };
}

function getClientSnapshot(): DictionarySystemConfig {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(DICTIONARY_CONFIG_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedSnapshot;
    }
    cachedRaw = raw;
    cachedSnapshot = raw ? loadDictionaryConfig() : SERVER_SNAPSHOT;
    return cachedSnapshot;
  } catch {
    return SERVER_SNAPSHOT;
  }
}

function getServerSnapshot(): DictionarySystemConfig {
  return SERVER_SNAPSHOT;
}

export function useDictionaryConfig(): DictionarySystemConfig {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
