"use client";

import React, { createContext, useContext, useSyncExternalStore } from "react";
import { en } from "@/lib/i18n/en";
import { sl } from "@/lib/i18n/sl";
import type { TranslationDictionary, UiLocale } from "@/lib/i18n/types";

interface LanguageContextValue {
  locale: UiLocale;
  setLocale: (locale: UiLocale) => void;
  toggleLocale: () => void;
  t: TranslationDictionary;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

const STORAGE_KEY = "ca-ui-locale";
const LOCALE_UPDATED_EVENT = "ca-ui-locale-updated";

const dictionaries: Record<UiLocale, TranslationDictionary> = { en, sl };

function subscribeLocale(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === STORAGE_KEY) {
      callback();
    }
  };
  const handleCustom = () => callback();

  window.addEventListener("storage", handleStorage);
  window.addEventListener(LOCALE_UPDATED_EVENT, handleCustom);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(LOCALE_UPDATED_EVENT, handleCustom);
  };
}

function getClientLocaleSnapshot(): UiLocale {
  if (typeof window === "undefined") return "en";
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "sl") return stored;
  } catch {
    // ignore storage errors
  }
  return "en";
}

function getServerLocaleSnapshot(): UiLocale {
  return "en";
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const locale = useSyncExternalStore(
    subscribeLocale,
    getClientLocaleSnapshot,
    getServerLocaleSnapshot
  );

  const setLocale = (next: UiLocale) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      window.dispatchEvent(new Event(LOCALE_UPDATED_EVENT));
    } catch {
      // ignore storage errors
    }
  };

  const toggleLocale = () => {
    setLocale(locale === "en" ? "sl" : "en");
  };

  return (
    <LanguageContext.Provider
      value={{
        locale,
        setLocale,
        toggleLocale,
        t: dictionaries[locale],
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useI18n must be used within LanguageProvider");
  }
  return ctx;
}
