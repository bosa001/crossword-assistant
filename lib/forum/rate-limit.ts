import { recordSecurityEvent } from "@/lib/security/monitoring";
import type { ForumPost } from "@/lib/types/domain";

export type ForumRateAction =
  | "create_topic"
  | "create_post"
  | "toggle_reaction"
  | "flag_post";

interface RateLimitPolicy {
  maxRequests: number;
  windowMs: number;
}

const RATE_POLICIES: Record<ForumRateAction, RateLimitPolicy> = {
  create_topic: { maxRequests: 4, windowMs: 5 * 60 * 1000 },
  create_post: { maxRequests: 8, windowMs: 2 * 60 * 1000 },
  toggle_reaction: { maxRequests: 30, windowMs: 60 * 1000 },
  flag_post: { maxRequests: 5, windowMs: 10 * 60 * 1000 },
};

const DUPLICATE_COOLDOWN_MS = 3 * 60 * 1000;
const MAX_URLS_PER_CONTENT = 3;
const MAX_MENTIONS_PER_CONTENT = 6;

const actionTimestamps = new Map<string, number[]>();

function keyFor(userId: string, action: ForumRateAction): string {
  return `${userId}:${action}`;
}

export function resetForumRateLimits(): void {
  actionTimestamps.clear();
}

export function checkForumRateLimit(
  userId: string,
  action: ForumRateAction,
  nowMs = Date.now()
): { allowed: true; remaining: number } | { allowed: false; retryAfterSec: number } {
  const policy = RATE_POLICIES[action];
  const key = keyFor(userId, action);
  const cutoff = nowMs - policy.windowMs;
  const recent = (actionTimestamps.get(key) ?? []).filter((ts) => ts > cutoff);
  actionTimestamps.set(key, recent);

  if (recent.length >= policy.maxRequests) {
    const oldest = recent[0] ?? nowMs;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + policy.windowMs - nowMs) / 1000)
    );
    recordSecurityEvent({
      type: "rate_limit",
      source: `forum-${action}`,
      detail: `Rate limit hit for user ${userId} (${recent.length}/${policy.maxRequests})`,
    });
    return { allowed: false, retryAfterSec };
  }

  return { allowed: true, remaining: policy.maxRequests - recent.length };
}

export function recordForumRateAction(
  userId: string,
  action: ForumRateAction,
  nowMs = Date.now()
): void {
  const policy = RATE_POLICIES[action];
  const key = keyFor(userId, action);
  const cutoff = nowMs - policy.windowMs;
  const recent = (actionTimestamps.get(key) ?? []).filter((ts) => ts > cutoff);
  recent.push(nowMs);
  actionTimestamps.set(key, recent);
}

export type ForumSpamReason =
  | "duplicate_content"
  | "too_many_links"
  | "too_many_mentions"
  | "repetitive_characters";

export function detectForumSpam(input: {
  content: string;
  userId: string;
  recentPosts?: ForumPost[];
  nowMs?: number;
}): { ok: true } | { ok: false; reason: ForumSpamReason } {
  const nowMs = input.nowMs ?? Date.now();
  const normalized = input.content
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  // 1. Excessive links guard
  const urlMatches = input.content.match(/https?:\/\/[^\s)]+/gi) ?? [];
  if (urlMatches.length > MAX_URLS_PER_CONTENT) {
    return { ok: false, reason: "too_many_links" };
  }

  // 2. Mention flooding guard
  const mentionMatches = input.content.match(/(^|\s)@[\p{L}\p{N}_.-]{2,32}/gu) ?? [];
  if (mentionMatches.length > MAX_MENTIONS_PER_CONTENT) {
    return { ok: false, reason: "too_many_mentions" };
  }

  // 3. Repeated character flood (e.g., "aaaaaaaaaaaa") — exclude embedded image payloads
  const proseWithoutImages = input.content.replace(
    /!\[([^\]]*)\]\(([^)\s]+)\)/g,
    "[$1]"
  );
  if (/(.)\1{11,}/u.test(proseWithoutImages)) {
    return { ok: false, reason: "repetitive_characters" };
  }

  // 4. Duplicate post cooldown check
  if (input.recentPosts?.length && normalized.length > 0) {
    const dupCutoff = nowMs - DUPLICATE_COOLDOWN_MS;
    const isDuplicate = input.recentPosts.some((p) => {
      if (p.deletedAt || p.createdById !== input.userId) return false;
      const createdMs = Date.parse(p.createdAt);
      if (!Number.isNaN(createdMs) && createdMs < dupCutoff) return false;
      const existingNorm = p.content.toLowerCase().replace(/\s+/g, " ").trim();
      return existingNorm === normalized;
    });
    if (isDuplicate) {
      return { ok: false, reason: "duplicate_content" };
    }
  }

  return { ok: true };
}
