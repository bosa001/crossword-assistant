"use client";

import { useSyncExternalStore } from "react";
import {
  USERS_KEY,
  USERS_UPDATED_EVENT,
  getInitialManagedUsers,
  loadManagedUsers,
} from "@/lib/dashboard/store";
import type { ManagedUserRecord } from "@/lib/types/domain";

const SERVER_SNAPSHOT: ManagedUserRecord[] = getInitialManagedUsers();
let cachedRaw: string | null | undefined = undefined;
let cachedSnapshot: ManagedUserRecord[] = SERVER_SNAPSHOT;

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleUpdate = () => callback();
  window.addEventListener(USERS_UPDATED_EVENT, handleUpdate);
  window.addEventListener("storage", handleUpdate);

  return () => {
    window.removeEventListener(USERS_UPDATED_EVENT, handleUpdate);
    window.removeEventListener("storage", handleUpdate);
  };
}

function getClientSnapshot(): ManagedUserRecord[] {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(USERS_KEY);
    if (raw === cachedRaw) {
      return cachedSnapshot;
    }
    cachedRaw = raw;
    cachedSnapshot = raw ? loadManagedUsers() : SERVER_SNAPSHOT;
    return cachedSnapshot;
  } catch {
    return SERVER_SNAPSHOT;
  }
}

function getServerSnapshot(): ManagedUserRecord[] {
  return SERVER_SNAPSHOT;
}

export function useManagedUsersStore(): ManagedUserRecord[] {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
