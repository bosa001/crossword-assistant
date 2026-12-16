"use client";

import type { DictionaryPulseStats } from "@/lib/types/domain";

export const DICTIONARY_PULSE_UPDATED_EVENT = "ca-dictionary-pulse-updated";
export const DICTIONARY_PULSE_SYNC_KEY = "ca-dictionary-pulse-sync-ts";

export interface DictionaryPulseUpdatedDetail {
  stats?: DictionaryPulseStats;
}

interface PulseApiResponse {
  ok?: boolean;
  stats?: DictionaryPulseStats;
}

export function notifyDictionaryPulseUpdated(
  stats?: DictionaryPulseStats
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      DICTIONARY_PULSE_SYNC_KEY,
      String(Date.now())
    );
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(
    new CustomEvent<DictionaryPulseUpdatedDetail>(
      DICTIONARY_PULSE_UPDATED_EVENT,
      { detail: { stats } }
    )
  );
}

export async function fetchDictionaryPulse(
  languageCode: string,
  signal?: AbortSignal
): Promise<DictionaryPulseStats | null> {
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return null;
  }

  const cleanLang = languageCode.trim().toLowerCase() || "all";
  const res = await fetch(
    `/api/dictionary/pulse?lang=${encodeURIComponent(cleanLang)}`,
    {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    }
  );
  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok || !contentType.includes("application/json")) {
    throw new Error("pulse_fetch_failed");
  }
  const data = (await res.json()) as PulseApiResponse;
  if (!data.ok || !data.stats) {
    throw new Error("pulse_fetch_failed");
  }
  return data.stats;
}

export async function recordDictionarySearchAndNotify(input: {
  languageCode: string;
  queryText: string;
  resultCount: number;
  pulseLanguageCode?: string;
}): Promise<void> {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  try {
    const res = await fetch("/api/dictionary/pulse/search", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: JSON.stringify({
        languageCode: input.languageCode,
        queryText: input.queryText,
        resultCount: input.resultCount,
        pulseLanguageCode: input.pulseLanguageCode,
      }),
    });

    const contentType = res.headers.get("content-type") ?? "";
    if (!res.ok || !contentType.includes("application/json")) {
      notifyDictionaryPulseUpdated();
      return;
    }

    const data = (await res.json()) as PulseApiResponse;
    if (data.ok && data.stats) {
      notifyDictionaryPulseUpdated(data.stats);
    } else {
      notifyDictionaryPulseUpdated();
    }
  } catch {
    // Do not block search UX if analytics logging fails transiently
  }
}
