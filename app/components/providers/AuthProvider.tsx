"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  DictionaryRole,
  ForumRole,
  ManagedUserRecord,
  PlanTier,
  UserProfile,
} from "@/lib/types/domain";
import type { ServerAuthErrorCode } from "@/lib/auth/serverAuth";
import {
  AUTH_STORAGE_KEY,
  createAuthSessionStore,
} from "@/lib/auth/sessionPersistence";
import {
  USERS_KEY,
  USERS_UPDATED_EVENT,
  ensureUserInManagedList,
  findDeletedAccountMatch,
  loadManagedUsers,
  saveManagedUsers,
} from "@/lib/dashboard/store";
import {
  isSafeAvatarSource,
  sanitizeTextInput,
} from "@/lib/security/validation";

export interface AuthActionResult {
  ok: boolean;
  error?: ServerAuthErrorCode | "email_not_confirmed" | "network_error";
  requiresEmailConfirmation?: boolean;
  email?: string;
  pendingAccount?: {
    email: string;
    nickname: string;
  };
}

interface AuthContextValue {
  user: UserProfile | null;
  isHydrated: boolean;
  hasPassword: boolean;
  loginWithPassword: (params: {
    identifier: string;
    password: string;
  }) => Promise<AuthActionResult>;
  claimInitialPassword: (params: {
    identifier: string;
    newPassword: string;
  }) => Promise<AuthActionResult>;
  loginWithGoogle: () => Promise<AuthActionResult>;
  signupUser: (params: {
    nickname: string;
    email: string;
    password: string;
  }) => Promise<AuthActionResult>;
  changePassword: (params: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<AuthActionResult>;
  logout: () => void;
  updateMockRoles: (
    patch: Partial<
      Pick<
        UserProfile,
        | "planTier"
        | "dictionaryRole"
        | "forumRole"
        | "isSuperadmin"
        | "defaultLanguageCode"
        | "avatarUrl"
      >
    >
  ) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const AUTH_UPDATED_EVENT = "ca-auth-updated";
const SANDI_EDITOR_SEED_KEY = "ca-role-seed-sandi-editor-v1";

// Keep server-signed Bearer token strictly in JS memory (never localStorage/sessionStorage)
let inMemoryAccessToken: string | null = null;

const authSessionStore = createAuthSessionStore();

let cachedUsersRaw: string | null | undefined = undefined;
let cachedManagedUsers: ManagedUserRecord[] = [];

function getCachedManagedUsers(): ManagedUserRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const rawUsers = window.localStorage.getItem(USERS_KEY);
    if (rawUsers === cachedUsersRaw) {
      return cachedManagedUsers;
    }
    cachedUsersRaw = rawUsers;
    cachedManagedUsers = loadManagedUsers();
    return cachedManagedUsers;
  } catch {
    return cachedManagedUsers;
  }
}

function subscribeHydration(): () => void {
  return () => {};
}

function subscribeAuth(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleCustom = () => callback();
  const handleStorage = (e: StorageEvent) => {
    if (
      e.key === null ||
      e.key === AUTH_STORAGE_KEY ||
      e.key === USERS_KEY
    ) {
      authSessionStore.handleExternalStorageEvent(e.key);
      if (!authSessionStore.getSnapshot(getCachedManagedUsers())) {
        inMemoryAccessToken = null;
      }
      callback();
    }
  };

  window.addEventListener(AUTH_UPDATED_EVENT, handleCustom);
  window.addEventListener(USERS_UPDATED_EVENT, handleCustom);
  window.addEventListener("storage", handleStorage);

  return () => {
    window.removeEventListener(AUTH_UPDATED_EVENT, handleCustom);
    window.removeEventListener(USERS_UPDATED_EVENT, handleCustom);
    window.removeEventListener("storage", handleStorage);
  };
}

function getClientAuthSnapshot(): UserProfile | null {
  if (typeof window === "undefined") return null;
  return authSessionStore.getSnapshot(getCachedManagedUsers());
}

function getServerAuthSnapshot(): UserProfile | null {
  return null;
}

function syncManagedUserFields(
  candidate: UserProfile,
  managedUsers: ManagedUserRecord[]
): UserProfile {
  const emailNeedle = candidate.email.trim().toLowerCase();
  const nickNeedle = candidate.nickname.trim().toLowerCase();
  const matched = managedUsers.find(
    (u) =>
      !u.deletedAt &&
      (u.id === candidate.id ||
        u.email.trim().toLowerCase() === emailNeedle ||
        u.nickname.trim().toLowerCase() === nickNeedle)
  );
  if (!matched) return candidate;
  return {
    ...candidate,
    id: matched.id,
    nickname: matched.nickname,
    planTier: matched.planTier,
    dictionaryRole: matched.dictionaryRole,
    forumRole: matched.forumRole,
    isSuperadmin: matched.isSuperadmin,
    avatarUrl:
      !candidate.avatarUrl &&
      matched.avatarUrl &&
      isSafeAvatarSource(matched.avatarUrl)
        ? matched.avatarUrl
        : candidate.avatarUrl,
  };
}

function isSandiAccount(identity: { email?: string; nickname?: string }): boolean {
  const emailLower = identity.email?.trim().toLowerCase() ?? "";
  const nickLower = identity.nickname?.trim().toLowerCase() ?? "";
  return (
    emailLower === "sandi.klemencic@gmail.com" ||
    nickLower === "sandi.klemencic"
  );
}

interface AuthApiResponse {
  ok?: boolean;
  authenticated?: boolean;
  user?: UserProfile | null;
  token?: string | null;
  hasPassword?: boolean;
  requiresEmailConfirmation?: boolean;
  email?: string;
  error?: ServerAuthErrorCode | "email_not_confirmed";
  pendingAccount?: {
    email: string;
    nickname: string;
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const user = useSyncExternalStore(
    subscribeAuth,
    getClientAuthSnapshot,
    getServerAuthSnapshot
  );
  const isHydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false
  );
  const [hasPassword, setHasPassword] = useState<boolean>(true);

  const persist = (next: UserProfile | null) => {
    authSessionStore.persist(next);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(AUTH_UPDATED_EVENT));
    }
  };

  useEffect(() => {
    if (!isHydrated) return;
    try {
      if (!window.localStorage.getItem(SANDI_EDITOR_SEED_KEY)) {
        const storedUsers = loadManagedUsers();
        let changedUsers = false;
        const nextUsers = storedUsers.map((u) => {
          if (
            isSandiAccount(u) &&
            (u.forumRole !== "editor" || u.dictionaryRole !== "editor")
          ) {
            changedUsers = true;
            return {
              ...u,
              forumRole: "editor" as const,
              dictionaryRole: "editor" as const,
            };
          }
          return u;
        });
        if (changedUsers) {
          saveManagedUsers(nextUsers);
        }

        if (
          user &&
          isSandiAccount(user) &&
          (user.forumRole !== "editor" || user.dictionaryRole !== "editor")
        ) {
          const updatedSession: UserProfile = {
            ...user,
            forumRole: "editor",
            dictionaryRole: "editor",
          };
          authSessionStore.persist(updatedSession);
          window.dispatchEvent(new Event(AUTH_UPDATED_EVENT));
        }

        window.localStorage.setItem(SANDI_EDITOR_SEED_KEY, "1");
      }
    } catch {
      // ignore storage errors
    }
  }, [isHydrated, user]);

  // Rehydrate in-memory Bearer token & password status from HttpOnly cookie on mount
  useEffect(() => {
    if (!isHydrated) return;
    let active = true;

    const headers: Record<string, string> = {};
    if (inMemoryAccessToken) {
      headers.Authorization = `Bearer ${inMemoryAccessToken}`;
    }

    fetch("/api/auth/session", {
      method: "GET",
      headers,
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as AuthApiResponse;
      })
      .then((data) => {
        if (!active || !data) return;
        if (data.authenticated && data.user) {
          if (typeof data.token === "string" && data.token) {
            inMemoryAccessToken = data.token;
          }
          setHasPassword(Boolean(data.hasPassword));

          const managedUsers = loadManagedUsers();
          const currentUser = getClientAuthSnapshot();
          if (
            !currentUser ||
            currentUser.id !== data.user.id ||
            currentUser.isSuperadmin !== data.user.isSuperadmin ||
            currentUser.dictionaryRole !== data.user.dictionaryRole ||
            currentUser.forumRole !== data.user.forumRole ||
            currentUser.planTier !== data.user.planTier
          ) {
            persist(data.user);
            const updatedList = ensureUserInManagedList(managedUsers, data.user);
            if (updatedList !== managedUsers) {
              saveManagedUsers(updatedList);
            }
          }
        } else if (data.authenticated === false) {
          inMemoryAccessToken = null;
          if (getClientAuthSnapshot() !== null) {
            persist(null);
          }
        }
      })
      .catch(() => {
        // ignore session revalidation network errors
      });

    return () => {
      active = false;
    };
  }, [isHydrated]);

  const persistSessionAndRegisterMember = (
    candidate: UserProfile,
    managedUsers: ManagedUserRecord[]
  ) => {
    const synced = syncManagedUserFields(candidate, managedUsers);
    persist(synced);
    const updatedList = ensureUserInManagedList(managedUsers, synced);
    if (updatedList !== managedUsers) {
      saveManagedUsers(updatedList);
    }
  };

  const applyAuthenticatedResponse = (
    data: AuthApiResponse
  ): AuthActionResult => {
    if (data.ok && data.requiresEmailConfirmation) {
      return {
        ok: true,
        requiresEmailConfirmation: true,
        email: data.email,
      };
    }

    if (!data.ok || !data.user) {
      return {
        ok: false,
        error: data.error ?? "invalid_credentials",
        ...(data.pendingAccount ? { pendingAccount: data.pendingAccount } : {}),
      };
    }

    inMemoryAccessToken = data.token ?? null;
    setHasPassword(Boolean(data.hasPassword));
    persist(data.user);
    const managedUsers = loadManagedUsers();
    const updatedList = ensureUserInManagedList(managedUsers, data.user);
    if (updatedList !== managedUsers) {
      saveManagedUsers(updatedList);
    }
    return { ok: true };
  };

  const loginWithPassword = async ({
    identifier,
    password,
  }: {
    identifier: string;
    password: string;
  }): Promise<AuthActionResult> => {
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({ identifier, password }),
      });
      const data = (await res.json()) as AuthApiResponse;
      return applyAuthenticatedResponse(data);
    } catch {
      return { ok: false, error: "network_error" };
    }
  };

  const claimInitialPassword = async ({
    identifier,
    newPassword,
  }: {
    identifier: string;
    newPassword: string;
  }): Promise<AuthActionResult> => {
    try {
      const res = await fetch("/api/auth/claim-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({ identifier, newPassword }),
      });
      const data = (await res.json()) as AuthApiResponse;
      return applyAuthenticatedResponse(data);
    } catch {
      return { ok: false, error: "network_error" };
    }
  };

  const loginWithGoogle = async (): Promise<AuthActionResult> => {
    try {
      const res = await fetch("/api/auth/google-mock", {
        method: "POST",
        headers: {
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
      });
      const data = (await res.json()) as AuthApiResponse;
      return applyAuthenticatedResponse(data);
    } catch {
      return { ok: false, error: "network_error" };
    }
  };

  const signupUser = async ({
    nickname,
    email,
    password,
  }: {
    nickname: string;
    email: string;
    password: string;
  }): Promise<AuthActionResult> => {
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({ nickname, email, password }),
      });
      const data = (await res.json()) as AuthApiResponse;
      return applyAuthenticatedResponse(data);
    } catch {
      return { ok: false, error: "network_error" };
    }
  };

  const changePassword = async ({
    currentPassword,
    newPassword,
  }: {
    currentPassword: string;
    newPassword: string;
  }): Promise<AuthActionResult> => {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      };
      if (inMemoryAccessToken) {
        headers.Authorization = `Bearer ${inMemoryAccessToken}`;
      }
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers,
        credentials: "same-origin",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json()) as AuthApiResponse;
      if (!data.ok) {
        return { ok: false, error: data.error ?? "unauthorized" };
      }
      if (data.token) {
        inMemoryAccessToken = data.token;
      }
      setHasPassword(true);
      return { ok: true };
    } catch {
      return { ok: false, error: "network_error" };
    }
  };

  const logout = () => {
    inMemoryAccessToken = null;
    setHasPassword(true);
    persist(null);
    if (typeof fetch === "function") {
      void fetch("/api/auth/logout", {
        method: "POST",
        headers: { "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin",
      }).catch(() => {});
    }
  };

  const updateMockRoles = (
    patch: Partial<{
      planTier: PlanTier;
      dictionaryRole: DictionaryRole;
      forumRole: ForumRole;
      isSuperadmin: boolean;
      defaultLanguageCode: string;
      avatarUrl: string | undefined;
    }>
  ) => {
    if (!user) return;
    const safePatch = { ...patch };
    if ("avatarUrl" in safePatch) {
      safePatch.avatarUrl = isSafeAvatarSource(safePatch.avatarUrl)
        ? safePatch.avatarUrl?.trim()
        : undefined;
    }
    if (typeof safePatch.defaultLanguageCode === "string") {
      safePatch.defaultLanguageCode = sanitizeTextInput(
        safePatch.defaultLanguageCode,
        { maxLength: 8 }
      ).toLowerCase();
    }
    const nextUser = { ...user, ...safePatch };
    persist(nextUser);
    const updatedList = ensureUserInManagedList(loadManagedUsers(), nextUser);
    saveManagedUsers(updatedList);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isHydrated,
        hasPassword,
        loginWithPassword,
        claimInitialPassword,
        loginWithGoogle,
        signupUser,
        changePassword,
        logout,
        updateMockRoles,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
