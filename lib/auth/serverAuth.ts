import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { MOCK_MANAGED_USERS } from "@/lib/mocks/data";
import {
  isPasswordStrong,
  MAX_PASSWORD_LENGTH,
  validateEmailInput,
  validateLoginIdentifierInput,
  validateNicknameInput,
} from "@/lib/security/validation";
import type { UserProfile } from "@/lib/types/domain";

export const AUTH_SESSION_COOKIE_NAME = "ca-auth-session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const RATE_LIMIT_WINDOW_MS = 1000 * 60 * 15; // 15 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 64;

export interface ServerAccountRecord {
  profile: UserProfile;
  passwordHash: string | null;
  tokenVersion: number;
  deletedAt?: string;
}

interface RateLimitBucket {
  attempts: number;
  resetAt: number;
}

interface ServerAuthStoreState {
  accountsById: Map<string, ServerAccountRecord>;
  failedAttempts: Map<string, RateLimitBucket>;
}

interface SessionTokenPayload {
  uid: string;
  email: string;
  nickname: string;
  ver: number;
  iat: number;
  exp: number;
}

export type ServerAuthErrorCode =
  | "invalid_input"
  | "unsafe_input"
  | "invalid_email"
  | "nickname_min"
  | "nickname_invalid"
  | "required_identifier"
  | "invalid_identifier"
  | "password_complexity"
  | "invalid_credentials"
  | "invalid_current_password"
  | "password_setup_required"
  | "already_claimed"
  | "email_taken"
  | "nickname_taken"
  | "account_deleted"
  | "email_not_confirmed"
  | "profile_missing"
  | "supabase_not_configured"
  | "auth_service_unavailable"
  | "forbidden_origin"
  | "rate_limited"
  | "unauthorized";

export type ServerAuthResult =
  | {
      ok: true;
      user: UserProfile;
      token: string;
      hasPassword: boolean;
    }
  | {
      ok: false;
      error: ServerAuthErrorCode;
      status: number;
      pendingAccount?: {
        email: string;
        nickname: string;
      };
    };

const globalForAuth = globalThis as typeof globalThis & {
  __caServerAuthStore?: ServerAuthStoreState;
  __caServerAuthSecret?: string;
};

function getSessionSecret(): string {
  const configured = process.env.AUTH_SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (!globalForAuth.__caServerAuthSecret) {
    globalForAuth.__caServerAuthSecret = crypto.randomBytes(32).toString("hex");
  }
  return globalForAuth.__caServerAuthSecret;
}

function buildSeededStore(): ServerAuthStoreState {
  const accountsById = new Map<string, ServerAccountRecord>();
  for (const member of MOCK_MANAGED_USERS) {
    accountsById.set(member.id, {
      profile: {
        id: member.id,
        nickname: member.nickname,
        email: member.email,
        avatarUrl: member.avatarUrl,
        defaultLanguageCode: "en",
        planTier: member.planTier,
        dictionaryRole: member.dictionaryRole,
        forumRole: member.forumRole,
        isSuperadmin: member.isSuperadmin,
      },
      passwordHash: null,
      tokenVersion: 1,
      deletedAt: member.deletedAt,
    });
  }
  return {
    accountsById,
    failedAttempts: new Map(),
  };
}

function getStore(): ServerAuthStoreState {
  if (!globalForAuth.__caServerAuthStore) {
    globalForAuth.__caServerAuthStore = buildSeededStore();
  }
  return globalForAuth.__caServerAuthStore;
}

export function resetServerAuthStoreForTests(options?: {
  seeded?: boolean;
}): void {
  if (options?.seeded === false) {
    globalForAuth.__caServerAuthStore = {
      accountsById: new Map(),
      failedAttempts: new Map(),
    };
    return;
  }
  globalForAuth.__caServerAuthStore = buildSeededStore();
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt:${SCRYPT_N}:${SCRYPT_R}:${SCRYPT_P}:${salt}:${derived.toString("hex")}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  if (
    typeof password !== "string" ||
    !password ||
    password.length > MAX_PASSWORD_LENGTH ||
    typeof storedHash !== "string"
  ) {
    return false;
  }
  const parts = storedHash.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (
    !Number.isFinite(n) ||
    !Number.isFinite(r) ||
    !Number.isFinite(p) ||
    !salt ||
    !expectedHex
  ) {
    return false;
  }

  try {
    const expectedBuf = Buffer.from(expectedHex, "hex");
    const derivedBuf = crypto.scryptSync(password, salt, expectedBuf.length, {
      N: n,
      r,
      p,
    });
    if (derivedBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function signSessionToken(record: ServerAccountRecord): string {
  const now = Date.now();
  const payload: SessionTokenPayload = {
    uid: record.profile.id,
    email: record.profile.email,
    nickname: record.profile.nickname,
    ver: record.tokenVersion,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${sig}`;
}

export function verifySessionToken(
  token: string | null | undefined
): ServerAccountRecord | null {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encodedPayload)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as SessionTokenPayload;
    if (
      !parsed ||
      typeof parsed.uid !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }

    const store = getStore();
    const record = store.accountsById.get(parsed.uid);
    if (!record || record.deletedAt) {
      return null;
    }
    if (record.tokenVersion !== parsed.ver) {
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

function findAccountByIdentifier(identifier: string): ServerAccountRecord | null {
  const needle = identifier.trim().toLowerCase();
  if (!needle) return null;
  const store = getStore();
  for (const record of store.accountsById.values()) {
    if (
      record.profile.email.trim().toLowerCase() === needle ||
      record.profile.nickname.trim().toLowerCase() === needle
    ) {
      return record;
    }
  }
  return null;
}

function isRateLimited(bucketKey: string): boolean {
  const store = getStore();
  const bucket = store.failedAttempts.get(bucketKey);
  if (!bucket) return false;
  if (Date.now() > bucket.resetAt) {
    store.failedAttempts.delete(bucketKey);
    return false;
  }
  return bucket.attempts >= RATE_LIMIT_MAX_ATTEMPTS;
}

function recordFailedAttempt(bucketKey: string): void {
  const store = getStore();
  const now = Date.now();
  const existing = store.failedAttempts.get(bucketKey);
  if (!existing || now > existing.resetAt) {
    store.failedAttempts.set(bucketKey, {
      attempts: 1,
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    });
    return;
  }
  existing.attempts += 1;
}

function clearFailedAttempts(bucketKey: string): void {
  getStore().failedAttempts.delete(bucketKey);
}

export function signupAccountWithPassword(input: {
  nickname: string;
  email: string;
  password: string;
}): ServerAuthResult {
  const nickCheck = validateNicknameInput(input.nickname, "api-signup");
  if (!nickCheck.ok) {
    return {
      ok: false,
      error: nickCheck.errorCode,
      status: 400,
    };
  }

  const emailCheck = validateEmailInput(input.email, "api-signup");
  if (!emailCheck.ok) {
    return {
      ok: false,
      error: emailCheck.errorCode,
      status: 400,
    };
  }

  if (!isPasswordStrong(input.password)) {
    return {
      ok: false,
      error: "password_complexity",
      status: 400,
    };
  }

  const store = getStore();
  const lowerEmail = emailCheck.value.toLowerCase();
  const lowerNick = nickCheck.value.toLowerCase();

  for (const existing of store.accountsById.values()) {
    const sameEmail = existing.profile.email.trim().toLowerCase() === lowerEmail;
    const sameNick =
      existing.profile.nickname.trim().toLowerCase() === lowerNick;
    if (sameEmail || sameNick) {
      if (existing.deletedAt) {
        return { ok: false, error: "account_deleted", status: 403 };
      }
      return {
        ok: false,
        error: sameEmail ? "email_taken" : "nickname_taken",
        status: 409,
      };
    }
  }

  const isFirstUser = store.accountsById.size === 0;
  const id = `user-${crypto.randomUUID()}`;
  const profile: UserProfile = {
    id,
    nickname: nickCheck.value,
    email: emailCheck.value,
    defaultLanguageCode: "en",
    planTier: "free",
    dictionaryRole: isFirstUser ? "editor" : "user",
    forumRole: isFirstUser ? "editor" : "user",
    isSuperadmin: isFirstUser,
  };

  const record: ServerAccountRecord = {
    profile,
    passwordHash: hashPasswordScrypt(input.password),
    tokenVersion: 1,
  };
  store.accountsById.set(id, record);

  return {
    ok: true,
    user: { ...profile },
    token: signSessionToken(record),
    hasPassword: true,
  };
}

export function loginAccountWithPassword(input: {
  identifier: string;
  password: string;
  clientKey?: string;
}): ServerAuthResult {
  const idCheck = validateLoginIdentifierInput(input.identifier, "api-login");
  if (!idCheck.ok) {
    return {
      ok: false,
      error: idCheck.errorCode,
      status: 400,
    };
  }

  const bucketKey = `${input.clientKey || "local"}:${idCheck.value.toLowerCase()}`;
  if (isRateLimited(bucketKey)) {
    return {
      ok: false,
      error: "rate_limited",
      status: 429,
    };
  }

  const record = findAccountByIdentifier(idCheck.value);
  if (!record) {
    recordFailedAttempt(bucketKey);
    return {
      ok: false,
      error: "invalid_credentials",
      status: 401,
    };
  }

  if (record.deletedAt) {
    return {
      ok: false,
      error: "account_deleted",
      status: 403,
    };
  }

  if (!record.passwordHash) {
    return {
      ok: false,
      error: "password_setup_required",
      status: 409,
      pendingAccount: {
        email: record.profile.email,
        nickname: record.profile.nickname,
      },
    };
  }

  if (
    typeof input.password !== "string" ||
    !input.password ||
    !verifyPasswordScrypt(input.password, record.passwordHash)
  ) {
    recordFailedAttempt(bucketKey);
    return {
      ok: false,
      error: "invalid_credentials",
      status: 401,
    };
  }

  clearFailedAttempts(bucketKey);
  return {
    ok: true,
    user: { ...record.profile },
    token: signSessionToken(record),
    hasPassword: true,
  };
}

export function claimInitialAccountPassword(input: {
  identifier: string;
  newPassword: string;
  clientKey?: string;
}): ServerAuthResult {
  const idCheck = validateLoginIdentifierInput(
    input.identifier,
    "api-claim-password"
  );
  if (!idCheck.ok) {
    return {
      ok: false,
      error: idCheck.errorCode,
      status: 400,
    };
  }

  const bucketKey = `claim:${input.clientKey || "local"}:${idCheck.value.toLowerCase()}`;
  if (isRateLimited(bucketKey)) {
    return {
      ok: false,
      error: "rate_limited",
      status: 429,
    };
  }

  if (!isPasswordStrong(input.newPassword)) {
    return {
      ok: false,
      error: "password_complexity",
      status: 400,
    };
  }

  const record = findAccountByIdentifier(idCheck.value);
  if (!record) {
    recordFailedAttempt(bucketKey);
    return {
      ok: false,
      error: "invalid_credentials",
      status: 401,
    };
  }

  if (record.deletedAt) {
    return {
      ok: false,
      error: "account_deleted",
      status: 403,
    };
  }

  if (record.passwordHash !== null) {
    recordFailedAttempt(bucketKey);
    return {
      ok: false,
      error: "already_claimed",
      status: 409,
    };
  }

  record.passwordHash = hashPasswordScrypt(input.newPassword);
  record.tokenVersion += 1;
  clearFailedAttempts(bucketKey);

  return {
    ok: true,
    user: { ...record.profile },
    token: signSessionToken(record),
    hasPassword: true,
  };
}

export function changeAccountPassword(input: {
  userId: string;
  currentPassword: string;
  newPassword: string;
}): ServerAuthResult {
  const store = getStore();
  const record = store.accountsById.get(input.userId);
  if (!record || record.deletedAt) {
    return {
      ok: false,
      error: "unauthorized",
      status: 401,
    };
  }

  if (record.passwordHash !== null) {
    if (
      typeof input.currentPassword !== "string" ||
      !input.currentPassword ||
      !verifyPasswordScrypt(input.currentPassword, record.passwordHash)
    ) {
      return {
        ok: false,
        error: "invalid_current_password",
        status: 401,
      };
    }
  }

  if (!isPasswordStrong(input.newPassword)) {
    return {
      ok: false,
      error: "password_complexity",
      status: 400,
    };
  }

  record.passwordHash = hashPasswordScrypt(input.newPassword);
  record.tokenVersion += 1;

  return {
    ok: true,
    user: { ...record.profile },
    token: signSessionToken(record),
    hasPassword: true,
  };
}

export function loginMockGoogleAccount(): ServerAuthResult {
  const store = getStore();
  const record = store.accountsById.get("mock-user-1");
  if (!record || record.deletedAt) {
    return {
      ok: false,
      error: "account_deleted",
      status: 403,
    };
  }
  return {
    ok: true,
    user: { ...record.profile },
    token: signSessionToken(record),
    hasPassword: record.passwordHash !== null,
  };
}

export function isTrustedSameOriginRequest(request: NextRequest): boolean {
  const requestedWith = request.headers.get("x-requested-with");
  if (requestedWith === "XMLHttpRequest") {
    return true;
  }

  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = (
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      ""
    )
      .split(",")[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

export function getClientRateLimitKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim().slice(0, 64) || "local";
  }
  return "local";
}

export function getAuthenticatedRecordFromRequest(
  request: NextRequest
): ServerAccountRecord | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const bearerToken = authHeader.slice(7).trim();
    const record = verifySessionToken(bearerToken);
    if (record) return record;
  }

  const cookieToken = request.cookies.get(AUTH_SESSION_COOKIE_NAME)?.value;
  if (cookieToken) {
    return verifySessionToken(cookieToken);
  }

  return null;
}

function isHttpsRequest(request: NextRequest): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) {
    return proto.split(",")[0].trim().toLowerCase() === "https";
  }
  return request.nextUrl.protocol === "https:";
}

export function setSessionCookieOnResponse(
  response: NextResponse,
  request: NextRequest,
  token: string
): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  if (isHttpsRequest(request)) {
    response.headers.append(
      "Set-Cookie",
      `${AUTH_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    response.headers.append(
      "Set-Cookie",
      `${AUTH_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`
    );
  }
}

export function clearSessionCookieOnResponse(
  response: NextResponse,
  request: NextRequest
): void {
  if (isHttpsRequest(request)) {
    response.headers.append(
      "Set-Cookie",
      `${AUTH_SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    response.headers.append(
      "Set-Cookie",
      `${AUTH_SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    );
  }
}
