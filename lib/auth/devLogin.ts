import { MOCK_MANAGED_USERS } from "@/lib/mocks/data";
import type { UserProfile } from "@/lib/types/domain";
import {
  MAX_EMAIL_LENGTH,
  MAX_NICKNAME_LENGTH,
  sanitizeTextInput,
  validateEmailInput,
} from "@/lib/security/validation";

/**
 * Legacy development bypass flag — disabled now that server-verified
 * password authentication is active.
 */
export const TEMP_DEV_PASSWORDLESS_LOGIN = false;

export function isValidEmail(value: string): boolean {
  return validateEmailInput(value, "dev-login").ok;
}

export function buildDevUserFromEmail(rawEmail: string): UserProfile {
  const email = sanitizeTextInput(rawEmail, { maxLength: MAX_EMAIL_LENGTH });
  const rawLocal = email.split("@")[0] ?? "";
  const localPart =
    sanitizeTextInput(rawLocal, { maxLength: MAX_NICKNAME_LENGTH }) || "user";
  const lowerEmail = email.toLowerCase();
  const lowerLocal = localPart.toLowerCase();

  const knownUser = MOCK_MANAGED_USERS.find(
    (u) =>
      u.email.trim().toLowerCase() === lowerEmail ||
      u.nickname.trim().toLowerCase() === lowerLocal
  );
  const isAdmin = lowerLocal.includes("admin");

  return {
    id: knownUser?.id ?? `mock-${lowerEmail}`,
    nickname: knownUser?.nickname ?? localPart,
    email,
    defaultLanguageCode: "en",
    planTier: knownUser?.planTier ?? "free",
    dictionaryRole: knownUser?.dictionaryRole ?? (isAdmin ? "admin" : "user"),
    forumRole: knownUser?.forumRole ?? (isAdmin ? "admin" : "user"),
    isSuperadmin: knownUser?.isSuperadmin ?? isAdmin,
  };
}
