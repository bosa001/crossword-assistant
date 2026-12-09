import type {
  DictionaryRole,
  ForumRole,
  PlanTier,
  UserProfile,
} from "@/lib/types/domain";

export interface SupabaseProfileRow {
  id: string;
  nickname: string;
  email: string;
  avatar_url: string | null;
  default_language_code: string;
  plan_tier: string;
  dictionary_role: string;
  forum_role: string;
  is_superadmin: boolean;
  deleted_at: string | null;
}

function normalizeRole(value: string): DictionaryRole & ForumRole {
  if (value === "editor" || value === "admin") return value;
  return "user";
}

function normalizePlanTier(value: string): PlanTier {
  return value === "paid" ? "paid" : "free";
}

export function mapSupabaseProfileToUserProfile(
  row: SupabaseProfileRow
): UserProfile {
  return {
    id: row.id,
    nickname: row.nickname,
    email: row.email,
    avatarUrl: row.avatar_url ?? undefined,
    defaultLanguageCode: row.default_language_code || "en",
    planTier: normalizePlanTier(row.plan_tier),
    dictionaryRole: normalizeRole(row.dictionary_role),
    forumRole: normalizeRole(row.forum_role),
    isSuperadmin: Boolean(row.is_superadmin),
  };
}
