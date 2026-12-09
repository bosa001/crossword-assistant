"use client";

import { useSyncExternalStore } from "react";
import {
  USER_GROUPS_STORAGE_KEY,
  USER_GROUPS_UPDATED_EVENT,
  getInitialUserGroups,
  loadUserGroups,
} from "@/lib/dashboard/groups";
import type { UserGroup } from "@/lib/types/domain";

const SERVER_SNAPSHOT: UserGroup[] = getInitialUserGroups();
let cachedRaw: string | null | undefined = undefined;
let cachedSnapshot: UserGroup[] = SERVER_SNAPSHOT;

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleUpdate = () => callback();
  window.addEventListener(USER_GROUPS_UPDATED_EVENT, handleUpdate);
  window.addEventListener("storage", handleUpdate);

  return () => {
    window.removeEventListener(USER_GROUPS_UPDATED_EVENT, handleUpdate);
    window.removeEventListener("storage", handleUpdate);
  };
}

function getClientSnapshot(): UserGroup[] {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(USER_GROUPS_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedSnapshot;
    }
    cachedRaw = raw;
    cachedSnapshot = raw ? loadUserGroups() : SERVER_SNAPSHOT;
    return cachedSnapshot;
  } catch {
    return SERVER_SNAPSHOT;
  }
}

function getServerSnapshot(): UserGroup[] {
  return SERVER_SNAPSHOT;
}

export function useUserGroupsStore(): UserGroup[] {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
