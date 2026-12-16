import {
  detectInjectionAttempt,
  sanitizePlainOutput,
} from "@/lib/security/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  mapSupabaseProfileToUserProfile,
  type SupabaseProfileRow,
} from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import type {
  ForumPostFlag,
  ForumPostFlagReason,
  ForumPostFlagStatus,
  UserProfile,
} from "@/lib/types/domain";

export const VALID_FLAG_REASONS = new Set<ForumPostFlagReason>([
  "spam",
  "harassment",
  "off_topic",
  "inappropriate",
]);

export const VALID_FLAG_DECISIONS = new Set<ForumPostFlagStatus>([
  "open",
  "resolved",
  "dismissed",
]);

export interface ServerForumReportCreateInput {
  postId: number;
  topicId: number;
  topicTitle: string;
  postAuthorName: string;
  postExcerpt: string;
  reason: ForumPostFlagReason;
  details?: string;
}

export interface ServerForumReportResolveInput {
  flagId: number;
  postId?: number;
  reportedById?: string;
  decision: ForumPostFlagStatus;
  deletePost: boolean;
  resolutionNote?: string;
}

const globalForReports = globalThis as typeof globalThis & {
  __caForumReportsById?: Map<number, ForumPostFlag>;
  __caForumReportSeq?: number;
};

function getServerReportsMap(): Map<number, ForumPostFlag> {
  if (!globalForReports.__caForumReportsById) {
    globalForReports.__caForumReportsById = new Map<number, ForumPostFlag>();
  }
  return globalForReports.__caForumReportsById;
}

function nextServerReportId(existingIds: number[]): number {
  const maxExisting = Math.max(8000, ...existingIds, globalForReports.__caForumReportSeq ?? 8000);
  globalForReports.__caForumReportSeq = maxExisting + 1;
  return globalForReports.__caForumReportSeq;
}

function parseStrictPositiveInt(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

export function validateCreateForumReportPayload(body: Record<string, unknown>):
  | { ok: true; value: ServerForumReportCreateInput }
  | { ok: false; error: "invalid_input" | "unsafe_input" | "too_long" } {
  const postId = parseStrictPositiveInt(body.postId);
  const topicId = parseStrictPositiveInt(body.topicId);
  const rawReason = typeof body.reason === "string" ? body.reason.trim() : "";

  if (!postId || !topicId || !VALID_FLAG_REASONS.has(rawReason as ForumPostFlagReason)) {
    return { ok: false, error: "invalid_input" };
  }

  const rawTitle = typeof body.topicTitle === "string" ? body.topicTitle : "";
  const rawAuthor = typeof body.postAuthorName === "string" ? body.postAuthorName : "";
  const rawExcerpt = typeof body.postExcerpt === "string" ? body.postExcerpt : "";
  const rawDetails = typeof body.details === "string" ? body.details : "";

  if (
    detectInjectionAttempt(rawTitle) ||
    detectInjectionAttempt(rawAuthor) ||
    detectInjectionAttempt(rawExcerpt) ||
    detectInjectionAttempt(rawDetails)
  ) {
    return { ok: false, error: "unsafe_input" };
  }

  if (rawDetails.trim().length > 300) {
    return { ok: false, error: "too_long" };
  }

  const topicTitle = sanitizePlainOutput(rawTitle, 160).trim() || `Topic #${topicId}`;
  const postAuthorName = sanitizePlainOutput(rawAuthor, 64).trim() || "Member";
  const postExcerpt = sanitizePlainOutput(rawExcerpt, 240).trim();
  const details = sanitizePlainOutput(rawDetails, 300).trim();

  return {
    ok: true,
    value: {
      postId,
      topicId,
      topicTitle,
      postAuthorName,
      postExcerpt,
      reason: rawReason as ForumPostFlagReason,
      details: details || undefined,
    },
  };
}

export function validateResolveForumReportPayload(body: Record<string, unknown>):
  | { ok: true; value: ServerForumReportResolveInput }
  | { ok: false; error: "invalid_input" | "unsafe_input" | "too_long" } {
  const flagId = parseStrictPositiveInt(body.flagId);
  const postId = parseStrictPositiveInt(body.postId) ?? undefined;
  const rawReportedById =
    typeof body.reportedById === "string"
      ? sanitizePlainOutput(body.reportedById, 80).trim()
      : "";
  const rawDecision = typeof body.decision === "string" ? body.decision.trim() : "";
  const deletePost = Boolean(body.deletePost);
  const rawNote = typeof body.resolutionNote === "string" ? body.resolutionNote : "";

  if (!flagId || !VALID_FLAG_DECISIONS.has(rawDecision as ForumPostFlagStatus)) {
    return { ok: false, error: "invalid_input" };
  }

  if (detectInjectionAttempt(rawNote) || detectInjectionAttempt(rawReportedById)) {
    return { ok: false, error: "unsafe_input" };
  }

  if (rawNote.trim().length > 300) {
    return { ok: false, error: "too_long" };
  }

  const resolutionNote = sanitizePlainOutput(rawNote, 300).trim();

  return {
    ok: true,
    value: {
      flagId,
      postId,
      reportedById: rawReportedById || undefined,
      decision: rawDecision as ForumPostFlagStatus,
      deletePost: rawDecision === "resolved" ? deletePost : false,
      resolutionNote: resolutionNote || undefined,
    },
  };
}

export function addRuntimeServerForumReport(
  input: ServerForumReportCreateInput,
  reporter: Pick<UserProfile, "id" | "nickname">,
  nowIso = new Date().toISOString()
): { report?: ForumPostFlag; error?: "already_flagged" } {
  const store = getServerReportsMap();
  for (const existing of store.values()) {
    if (
      existing.postId === input.postId &&
      existing.reportedById === reporter.id &&
      existing.status === "open"
    ) {
      return { error: "already_flagged" };
    }
  }

  const id = nextServerReportId(Array.from(store.keys()));
  const report: ForumPostFlag = {
    id,
    postId: input.postId,
    topicId: input.topicId,
    topicTitle: input.topicTitle,
    postAuthorName: input.postAuthorName,
    postExcerpt: input.postExcerpt,
    reportedById: reporter.id,
    reportedByName: reporter.nickname,
    reason: input.reason,
    details: input.details,
    status: "open",
    createdAt: nowIso,
  };
  store.set(id, report);
  return { report };
}

export function listRuntimeServerForumReports(): ForumPostFlag[] {
  return Array.from(getServerReportsMap().values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export function resolveRuntimeServerForumReport(
  input: ServerForumReportResolveInput,
  moderator: Pick<UserProfile, "id" | "nickname">,
  nowIso = new Date().toISOString()
): ForumPostFlag | null {
  const store = getServerReportsMap();
  let existing = store.get(input.flagId);
  if (!existing && input.postId && input.reportedById) {
    for (const candidate of store.values()) {
      if (
        candidate.postId === input.postId &&
        candidate.reportedById === input.reportedById
      ) {
        existing = candidate;
        break;
      }
    }
  }
  if (!existing) return null;

  const updated: ForumPostFlag =
    input.decision === "open"
      ? {
          ...existing,
          status: "open",
          resolvedById: undefined,
          resolvedByName: undefined,
          resolvedAt: undefined,
          resolutionNote: input.resolutionNote,
        }
      : {
          ...existing,
          status: input.decision,
          resolvedById: moderator.id,
          resolvedByName: moderator.nickname,
          resolvedAt: nowIso,
          resolutionNote: input.resolutionNote,
          postDeletedByReport:
            input.decision === "resolved" && input.deletePost
              ? true
              : existing.postDeletedByReport,
        };

  store.set(existing.id, updated);
  return updated;
}

export function clearRuntimeServerForumReportsForTest(): void {
  globalForReports.__caForumReportsById = new Map<number, ForumPostFlag>();
  globalForReports.__caForumReportSeq = 8000;
}

type SupabaseClientInstance = Awaited<ReturnType<typeof createClient>>;

export async function requireActiveForumUser(): Promise<
  | {
      ok: true;
      supabase: SupabaseClientInstance;
      user: UserProfile;
      isModerator: boolean;
    }
  | {
      ok: false;
      error: "supabase_not_configured" | "unauthorized";
      status: number;
    }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "supabase_not_configured", status: 500 };
  }

  const supabase = await createClient();
  const {
    data: { user: authUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !authUser) {
    return { ok: false, error: "unauthorized", status: 401 };
  }

  const { data: profileRow, error: profileError } = await supabase
    .from("profiles")
    .select(
      "id, nickname, email, avatar_url, default_language_code, plan_tier, dictionary_role, forum_role, is_superadmin, deleted_at"
    )
    .eq("id", authUser.id)
    .maybeSingle<SupabaseProfileRow>();

  if (profileError || !profileRow || profileRow.deleted_at !== null) {
    return { ok: false, error: "unauthorized", status: 401 };
  }

  const user = mapSupabaseProfileToUserProfile(profileRow);
  const isModerator =
    user.forumRole === "editor" ||
    user.forumRole === "admin" ||
    user.isSuperadmin;

  return { ok: true, supabase, user, isModerator };
}
