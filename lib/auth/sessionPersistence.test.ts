import { describe, expect, it } from "vitest";
import type { ManagedUserRecord, UserProfile } from "@/lib/types/domain";
import {
  AUTH_COOKIE_NAME,
  AUTH_STORAGE_KEY,
  createAuthSessionStore,
  parseStoredAuthUser,
  toCompactSessionUser,
  type AuthPersistenceEnv,
} from "./sessionPersistence";

function makeUser(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: "mock-user-1",
    nickname: "Sam_WordNerd",
    email: "sam@crossword-assistant.app",
    defaultLanguageCode: "en",
    planTier: "free",
    dictionaryRole: "user",
    forumRole: "user",
    isSuperadmin: false,
    ...overrides,
  };
}

function createMemoryStorage(options?: {
  throwOnRead?: boolean;
  throwOnWrite?: boolean;
  maxValueLength?: number;
}) {
  const map = new Map<string, string>();
  return {
    map,
    storage: {
      getItem(key: string) {
        if (options?.throwOnRead) {
          throw new Error("SecurityError: storage read blocked");
        }
        return map.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        if (options?.throwOnWrite) {
          throw new Error("SecurityError: storage write blocked");
        }
        if (
          typeof options?.maxValueLength === "number" &&
          value.length > options.maxValueLength
        ) {
          throw new Error("QuotaExceededError");
        }
        map.set(key, value);
      },
      removeItem(key: string) {
        if (options?.throwOnWrite) {
          throw new Error("SecurityError: storage remove blocked");
        }
        map.delete(key);
      },
    },
  };
}

function createCookieJar() {
  const cookies = new Map<string, string>();
  return {
    cookies,
    getCookieString: () =>
      Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; "),
    setCookieString: (assignment: string) => {
      const [firstPart, ...attrs] = assignment.split(";");
      const eqIdx = firstPart.indexOf("=");
      if (eqIdx === -1) return;
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      const isExpired = attrs.some((a) => a.trim().toLowerCase() === "max-age=0");
      if (isExpired || !val) {
        cookies.delete(name);
      } else {
        cookies.set(name, val);
      }
    },
  };
}

describe("sessionPersistence", () => {
  it("stays logged in via in-memory store even when localStorage, sessionStorage, and cookies all fail", () => {
    const blockedStorage = createMemoryStorage({
      throwOnRead: true,
      throwOnWrite: true,
    }).storage;

    const env: AuthPersistenceEnv = {
      localStorage: blockedStorage,
      sessionStorage: blockedStorage,
      getCookieString: () => {
        throw new Error("Cookie read blocked");
      },
      setCookieString: () => {
        throw new Error("Cookie write blocked");
      },
      protocol: "https:",
    };

    const store = createAuthSessionStore(() => env);
    expect(store.getSnapshot([])).toBeNull();

    const alice = makeUser({ id: "mock-alice", nickname: "alice", email: "alice@example.com" });
    store.persist(alice);

    expect(store.getSnapshot([])).toEqual(alice);
    // Repeated reads return the exact same object reference for useSyncExternalStore
    expect(store.getSnapshot([])).toBe(store.getSnapshot([]));
  });

  it("handles QuotaExceededError for large inline avatar data URLs without losing the login session", () => {
    const local = createMemoryStorage({ maxValueLength: 500 });
    const session = createMemoryStorage({ maxValueLength: 500 });
    const jar = createCookieJar();

    const env: AuthPersistenceEnv = {
      localStorage: local.storage,
      sessionStorage: session.storage,
      getCookieString: jar.getCookieString,
      setCookieString: jar.setCookieString,
      protocol: "https:",
    };

    const store = createAuthSessionStore(() => env);
    const largeDataAvatar = `data:image/png;base64,${"A".repeat(2000)}`;
    const userWithAvatar = makeUser({ avatarUrl: largeDataAvatar });

    store.persist(userWithAvatar);

    // In-memory snapshot retains full avatar
    expect(store.getSnapshot([])?.avatarUrl).toBe(largeDataAvatar);

    // Persistent fallback layers saved compact session without crashing
    const storedLocal = parseStoredAuthUser(local.map.get(AUTH_STORAGE_KEY));
    expect(storedLocal).toEqual(toCompactSessionUser(userWithAvatar));
    expect(storedLocal?.avatarUrl).toBeUndefined();
    expect(jar.cookies.has(AUTH_COOKIE_NAME)).toBe(true);
  });

  it("recovers session from sessionStorage or cookie when localStorage was wiped on reload", () => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    const jar = createCookieJar();
    const env: AuthPersistenceEnv = {
      localStorage: local.storage,
      sessionStorage: session.storage,
      getCookieString: jar.getCookieString,
      setCookieString: jar.setCookieString,
      protocol: "https:",
    };

    // Session 1 logs in
    const firstTab = createAuthSessionStore(() => env);
    const sam = makeUser();
    firstTab.persist(sam);

    // Simulate third-party iframe clearing localStorage between reloads while cookie survives
    local.map.clear();
    session.map.clear();

    const reloadedTab = createAuthSessionStore(() => env);
    const recovered = reloadedTab.getSnapshot([]);
    expect(recovered).toEqual(toCompactSessionUser(sam));
    // Self-healed back into localStorage and sessionStorage
    expect(parseStoredAuthUser(local.map.get(AUTH_STORAGE_KEY))).toEqual(
      toCompactSessionUser(sam)
    );
    expect(parseStoredAuthUser(session.map.get(AUTH_STORAGE_KEY))).toEqual(
      toCompactSessionUser(sam)
    );
  });

  it("recovers session from sessionStorage when localStorage and cookies are blocked", () => {
    const blocked = createMemoryStorage({ throwOnRead: true, throwOnWrite: true });
    const session = createMemoryStorage();
    const env: AuthPersistenceEnv = {
      localStorage: blocked.storage,
      sessionStorage: session.storage,
      protocol: "http:",
    };

    const s1 = createAuthSessionStore(() => env);
    const user = makeUser({ nickname: "Sandi", email: "sandi@example.com" });
    s1.persist(user);

    const s2 = createAuthSessionStore(() => env);
    expect(s2.getSnapshot([])).toEqual(user);
  });

  it("clears all persistence layers on explicit logout and does not resurrect on subsequent reads", () => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    const jar = createCookieJar();
    const env: AuthPersistenceEnv = {
      localStorage: local.storage,
      sessionStorage: session.storage,
      getCookieString: jar.getCookieString,
      setCookieString: jar.setCookieString,
      protocol: "https:",
    };

    const store = createAuthSessionStore(() => env);
    store.persist(makeUser());
    expect(store.getSnapshot([])).not.toBeNull();

    store.persist(null);
    expect(store.getSnapshot([])).toBeNull();
    expect(local.map.has(AUTH_STORAGE_KEY)).toBe(false);
    expect(session.map.has(AUTH_STORAGE_KEY)).toBe(false);
    expect(jar.cookies.has(AUTH_COOKIE_NAME)).toBe(false);
  });

  it("clears sessionStorage and cookie when an external storage event logs out another tab", () => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    const jar = createCookieJar();
    const env: AuthPersistenceEnv = {
      localStorage: local.storage,
      sessionStorage: session.storage,
      getCookieString: jar.getCookieString,
      setCookieString: jar.setCookieString,
      protocol: "https:",
    };

    const store = createAuthSessionStore(() => env);
    store.persist(makeUser());
    expect(store.getSnapshot([])).not.toBeNull();

    // Another tab removed localStorage key
    local.map.delete(AUTH_STORAGE_KEY);
    store.handleExternalStorageEvent(AUTH_STORAGE_KEY);

    expect(store.getSnapshot([])).toBeNull();
    expect(session.map.has(AUTH_STORAGE_KEY)).toBe(false);
    expect(jar.cookies.has(AUTH_COOKIE_NAME)).toBe(false);
  });

  it("invalidates session across all layers when the user is soft-deleted", () => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    const jar = createCookieJar();
    const env: AuthPersistenceEnv = {
      localStorage: local.storage,
      sessionStorage: session.storage,
      getCookieString: jar.getCookieString,
      setCookieString: jar.setCookieString,
      protocol: "https:",
    };

    const store = createAuthSessionStore(() => env);
    const sam = makeUser();
    store.persist(sam);

    const deletedManagedUsers: ManagedUserRecord[] = [
      {
        ...sam,
        deletedAt: "2026-12-06T00:00:00.000Z",
        deletedBy: "admin",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ];

    expect(store.getSnapshot(deletedManagedUsers)).toBeNull();
    expect(local.map.has(AUTH_STORAGE_KEY)).toBe(false);
    expect(session.map.has(AUTH_STORAGE_KEY)).toBe(false);
    expect(jar.cookies.has(AUTH_COOKIE_NAME)).toBe(false);
  });

  it("sanitizes unsafe avatar URLs when parsing stored auth payloads", () => {
    const raw = JSON.stringify({
      ...makeUser(),
      avatarUrl: "javascript:alert(1)",
    });
    const parsed = parseStoredAuthUser(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.avatarUrl).toBeUndefined();
  });
});
