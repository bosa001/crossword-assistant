import { findDeletedAccountMatch } from "@/lib/dashboard/store";
import {
  isSafeAvatarSource,
  MAX_EMAIL_LENGTH,
  MAX_NICKNAME_LENGTH,
  safeJsonParse,
  sanitizeTextInput,
} from "@/lib/security/validation";
import type {
  DictionaryRole,
  ForumRole,
  ManagedUserRecord,
  PlanTier,
  UserProfile,
} from "@/lib/types/domain";

export const AUTH_STORAGE_KEY = "ca-mock-auth";
export const AUTH_COOKIE_NAME = "ca-mock-auth";
const AUTH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export interface AuthPersistenceEnv {
  localStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  sessionStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  getCookieString?: () => string;
  setCookieString?: (value: string) => void;
  protocol?: string;
}

function getDefaultEnv(): AuthPersistenceEnv {
  if (typeof window === "undefined") {
    return {};
  }

  let localStore: Storage | null = null;
  let sessionStore: Storage | null = null;
  try {
    localStore = window.localStorage;
  } catch {
    localStore = null;
  }
  try {
    sessionStore = window.sessionStorage;
  } catch {
    sessionStore = null;
  }

  return {
    localStorage: localStore,
    sessionStorage: sessionStore,
    getCookieString: () => {
      try {
        return typeof document !== "undefined" ? document.cookie || "" : "";
      } catch {
        return "";
      }
    },
    setCookieString: (val: string) => {
      try {
        if (typeof document !== "undefined") {
          document.cookie = val;
        }
      } catch {
        // ignore cookie write errors
      }
    },
    protocol: window.location?.protocol,
  };
}

function normalizePlanTier(raw: unknown): PlanTier {
  return raw === "paid" ? "paid" : "free";
}

function normalizeDictRole(raw: unknown): DictionaryRole {
  if (raw === "admin" || raw === "editor") return raw;
  return "user";
}

function normalizeForumRole(raw: unknown): ForumRole {
  if (raw === "admin" || raw === "editor") return raw;
  return "user";
}

export function parseStoredAuthUser(raw: string | null | undefined): UserProfile | null {
  if (!raw) return null;
  const parsed = safeJsonParse<unknown>(raw, "auth-session");
  if (
    !parsed ||
    typeof parsed !== "object" ||
    typeof (parsed as UserProfile).id !== "string" ||
    typeof (parsed as UserProfile).email !== "string" ||
    typeof (parsed as UserProfile).nickname !== "string"
  ) {
    return null;
  }

  const candidate = parsed as UserProfile;
  const id = sanitizeTextInput(candidate.id, { maxLength: 120 });
  const nickname = sanitizeTextInput(candidate.nickname, {
    maxLength: MAX_NICKNAME_LENGTH,
  });
  const email = sanitizeTextInput(candidate.email, {
    maxLength: MAX_EMAIL_LENGTH,
  });

  if (!id || !nickname || !email) {
    return null;
  }

  const defaultLang =
    typeof candidate.defaultLanguageCode === "string"
      ? sanitizeTextInput(candidate.defaultLanguageCode, { maxLength: 8 }).toLowerCase() || "en"
      : "en";

  return {
    id,
    nickname,
    email,
    defaultLanguageCode: defaultLang,
    planTier: normalizePlanTier(candidate.planTier),
    dictionaryRole: normalizeDictRole(candidate.dictionaryRole),
    forumRole: normalizeForumRole(candidate.forumRole),
    isSuperadmin: Boolean(candidate.isSuperadmin),
    avatarUrl: isSafeAvatarSource(candidate.avatarUrl)
      ? candidate.avatarUrl?.trim()
      : undefined,
  };
}

export function toCompactSessionUser(user: UserProfile): UserProfile {
  const keepAvatar =
    user.avatarUrl &&
    !user.avatarUrl.startsWith("data:") &&
    user.avatarUrl.length <= 512
      ? user.avatarUrl
      : undefined;

  return {
    id: user.id,
    nickname: user.nickname,
    email: user.email,
    defaultLanguageCode: user.defaultLanguageCode || "en",
    planTier: user.planTier,
    dictionaryRole: user.dictionaryRole,
    forumRole: user.forumRole,
    isSuperadmin: user.isSuperadmin,
    ...(keepAvatar ? { avatarUrl: keepAvatar } : {}),
  };
}

function readCookieValue(cookieHeader: string, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      const rawVal = trimmed.slice(name.length + 1);
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

function writeStorageWithFallback(
  storage: Pick<Storage, "setItem"> | null | undefined,
  user: UserProfile
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
    return true;
  } catch {
    // Retry without large inline data: avatar if quota was exceeded
    try {
      storage.setItem(
        AUTH_STORAGE_KEY,
        JSON.stringify(toCompactSessionUser(user))
      );
      return true;
    } catch {
      return false;
    }
  }
}

function removeFromStorage(
  storage: Pick<Storage, "removeItem"> | null | undefined
): void {
  if (!storage) return;
  try {
    storage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function readFromStorage(
  storage: Pick<Storage, "getItem"> | null | undefined
): UserProfile | null {
  if (!storage) return null;
  try {
    return parseStoredAuthUser(storage.getItem(AUTH_STORAGE_KEY));
  } catch {
    return null;
  }
}

function readAuthCookie(env: AuthPersistenceEnv): UserProfile | null {
  if (!env.getCookieString) return null;
  try {
    return parseStoredAuthUser(
      readCookieValue(env.getCookieString(), AUTH_COOKIE_NAME)
    );
  } catch {
    return null;
  }
}

function writeAuthCookie(env: AuthPersistenceEnv, user: UserProfile): void {
  if (!env.setCookieString) return;
  try {
    const compact = toCompactSessionUser(user);
    const encoded = encodeURIComponent(JSON.stringify(compact));
    const isHttps = env.protocol === "https:";
    const sameSiteAttrs = isHttps ? "SameSite=None; Secure" : "SameSite=Lax";
    env.setCookieString(
      `${AUTH_COOKIE_NAME}=${encoded}; path=/; max-age=${AUTH_COOKIE_MAX_AGE_SECONDS}; ${sameSiteAttrs}`
    );
  } catch {
    // ignore cookie write errors
  }
}

function clearAuthCookie(env: AuthPersistenceEnv): void {
  if (!env.setCookieString) return;
  try {
    const isHttps = env.protocol === "https:";
    const sameSiteAttrs = isHttps ? "SameSite=None; Secure" : "SameSite=Lax";
    env.setCookieString(
      `${AUTH_COOKIE_NAME}=; path=/; max-age=0; ${sameSiteAttrs}`
    );
  } catch {
    // ignore cookie clear errors
  }
}

export interface AuthSessionStore {
  getSnapshot: (managedUsers: ManagedUserRecord[]) => UserProfile | null;
  persist: (next: UserProfile | null) => void;
  handleExternalStorageEvent: (key: string | null) => void;
}

export function createAuthSessionStore(
  envProvider: () => AuthPersistenceEnv = getDefaultEnv
): AuthSessionStore {
  // undefined = not hydrated yet, null = explicitly logged out / empty
  let memoryUser: UserProfile | null | undefined = undefined;
  let cachedSignature: string | undefined = undefined;
  let cachedSnapshot: UserProfile | null = null;

  const clearPersistentLayers = (env: AuthPersistenceEnv) => {
    removeFromStorage(env.localStorage);
    removeFromStorage(env.sessionStorage);
    clearAuthCookie(env);
  };

  const getSnapshot = (managedUsers: ManagedUserRecord[]): UserProfile | null => {
    const env = envProvider();

    if (memoryUser === null) {
      if (cachedSignature !== "null") {
        cachedSignature = "null";
        cachedSnapshot = null;
      }
      return cachedSnapshot;
    }

    const fromLocal = readFromStorage(env.localStorage);
    const fromSession = readFromStorage(env.sessionStorage);
    const fromCookie = readAuthCookie(env);

    let candidate: UserProfile | null =
      memoryUser ?? fromLocal ?? fromSession ?? fromCookie;

    // If memory holds a newer avatar that exceeded localStorage quota, keep memoryUser;
    // otherwise if localStorage was updated externally (e.g. another tab), prefer storage.
    if (
      memoryUser &&
      fromLocal &&
      memoryUser.id === fromLocal.id &&
      !fromLocal.avatarUrl &&
      memoryUser.avatarUrl
    ) {
      candidate = { ...fromLocal, avatarUrl: memoryUser.avatarUrl };
    } else if (!memoryUser && candidate) {
      memoryUser = candidate;
    }

    if (!candidate) {
      if (cachedSignature !== "null") {
        cachedSignature = "null";
        cachedSnapshot = null;
      }
      return cachedSnapshot;
    }

    const deleted = findDeletedAccountMatch(managedUsers, {
      id: candidate.id,
      email: candidate.email,
      nickname: candidate.nickname,
    });

    if (deleted) {
      memoryUser = null;
      clearPersistentLayers(env);
      if (cachedSignature !== "null") {
        cachedSignature = "null";
        cachedSnapshot = null;
      }
      return cachedSnapshot;
    }

    // Self-heal missing backup/primary layers without touching memory loops
    if (!fromLocal) {
      writeStorageWithFallback(env.localStorage, candidate);
    }
    if (!fromSession) {
      writeStorageWithFallback(env.sessionStorage, candidate);
    }
    if (!fromCookie) {
      writeAuthCookie(env, candidate);
    }

    const signature = JSON.stringify(candidate);
    if (signature !== cachedSignature) {
      cachedSignature = signature;
      cachedSnapshot = candidate;
    }

    return cachedSnapshot;
  };

  const persist = (next: UserProfile | null) => {
    const env = envProvider();
    memoryUser = next;

    if (next) {
      writeStorageWithFallback(env.localStorage, next);
      writeStorageWithFallback(env.sessionStorage, next);
      writeAuthCookie(env, next);
      const signature = JSON.stringify(next);
      if (signature !== cachedSignature) {
        cachedSignature = signature;
        cachedSnapshot = next;
      }
    } else {
      clearPersistentLayers(env);
      cachedSignature = "null";
      cachedSnapshot = null;
    }
  };

  const handleExternalStorageEvent = (key: string | null) => {
    if (key === null || key === AUTH_STORAGE_KEY) {
      const env = envProvider();
      const fromLocal = readFromStorage(env.localStorage);
      if (fromLocal) {
        memoryUser = fromLocal;
      } else {
        memoryUser = null;
        removeFromStorage(env.sessionStorage);
        clearAuthCookie(env);
      }
      cachedSignature = undefined;
    }
  };

  return {
    getSnapshot,
    persist,
    handleExternalStorageEvent,
  };
}
