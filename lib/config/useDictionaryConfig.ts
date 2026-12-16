"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  DICTIONARY_CONFIG_STORAGE_KEY,
  DICTIONARY_CONFIG_UPDATED_EVENT,
  clampRollingWindowDays,
  getInitialDictionaryConfig,
  loadDictionaryConfig,
  saveDictionaryConfig,
} from "@/lib/config/dictionaryConfig";
import type { DictionarySystemConfig, Language } from "@/lib/types/domain";

const SERVER_SNAPSHOT: DictionarySystemConfig = getInitialDictionaryConfig();
let cachedRaw: string | null | undefined = undefined;
let cachedSnapshot: DictionarySystemConfig = SERVER_SNAPSHOT;
let serverSyncPromise: Promise<void> | null = null;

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

interface PublicLanguagesApiResponse {
  ok?: boolean;
  supabaseConfigured?: boolean;
  config?: {
    languages?: Language[];
    rollingWindowDays?: number;
  };
}

export async function refreshDictionaryConfigFromServer(): Promise<void> {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  try {
    const res = await fetch("/api/languages", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) return;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) return;
    const data = (await res.json()) as PublicLanguagesApiResponse;
    if (
      data.ok &&
      data.supabaseConfigured &&
      data.config &&
      Array.isArray(data.config.languages)
    ) {
      saveDictionaryConfig({
        languages: data.config.languages,
        rollingWindowDays: clampRollingWindowDays(
          data.config.rollingWindowDays ?? 30
        ),
        deletedLanguageCodes: [],
      });
    }
  } catch {
    // ignore transient network errors during background sync
  }
}

function ensureDictionaryConfigSynced(): void {
  if (typeof window === "undefined") return;
  if (!serverSyncPromise) {
    serverSyncPromise = refreshDictionaryConfigFromServer();
  }
}

export function useDictionaryConfig(): DictionarySystemConfig {
  useEffect(() => {
    ensureDictionaryConfigSynced();
  }, []);

  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
