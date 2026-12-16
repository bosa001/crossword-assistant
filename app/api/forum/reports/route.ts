import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import {
  addRuntimeServerForumReport,
  listRuntimeServerForumReports,
  requireActiveForumUser,
  resolveRuntimeServerForumReport,
  validateCreateForumReportPayload,
  validateResolveForumReportPayload,
} from "@/lib/forum/serverReports";
import type { ForumPostFlag, ForumPostFlagReason, ForumPostFlagStatus } from "@/lib/types/domain";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

interface SupabaseFlagRow {
  id: number;
  post_id: number;
  topic_id: number;
  reported_by_id: string;
  reason: ForumPostFlagReason;
  details: string | null;
  status: ForumPostFlagStatus;
  resolved_by_id: string | null;
  resolved_at: string | null;
  created_at: string;
}

export async function GET() {
  const auth = await requireActiveForumUser();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  if (!auth.isModerator) {
    return NextResponse.json(
      { ok: false, error: "moderator_required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const runtimeReports = listRuntimeServerForumReports();
  const dbReports: ForumPostFlag[] = [];

  try {
    const { data: flagRows, error: flagsErr } = await auth.supabase
      .from("forum_post_flags")
      .select(
        "id, post_id, topic_id, reported_by_id, reason, details, status, resolved_by_id, resolved_at, created_at"
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (!flagsErr && Array.isArray(flagRows) && flagRows.length > 0) {
      const typedFlags = flagRows as SupabaseFlagRow[];
      const topicIds = Array.from(new Set(typedFlags.map((f) => f.topic_id)));
      const postIds = Array.from(new Set(typedFlags.map((f) => f.post_id)));
      const userIds = Array.from(
        new Set(
          typedFlags
            .flatMap((f) => [f.reported_by_id, f.resolved_by_id ?? ""])
            .filter(Boolean)
        )
      );

      const [topicsRes, postsRes, profilesRes] = await Promise.all([
        topicIds.length > 0
          ? auth.supabase
              .from("forum_topics")
              .select("id, title")
              .in("id", topicIds)
          : Promise.resolve({ data: [], error: null }),
        postIds.length > 0
          ? auth.supabase
              .from("forum_posts")
              .select("id, content, created_by_id, deleted_at")
              .in("id", postIds)
          : Promise.resolve({ data: [], error: null }),
        userIds.length > 0
          ? auth.supabase
              .from("profiles")
              .select("id, nickname")
              .in("id", userIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const postAuthorIds = Array.from(
        new Set(
          ((postsRes.data ?? []) as Array<{ created_by_id: string }>)
            .map((p) => p.created_by_id)
            .filter(Boolean)
        )
      );
      const missingAuthorIds = postAuthorIds.filter((id) => !userIds.includes(id));
      let extraProfiles: Array<{ id: string; nickname: string }> = [];
      if (missingAuthorIds.length > 0) {
        const extraRes = await auth.supabase
          .from("profiles")
          .select("id, nickname")
          .in("id", missingAuthorIds);
        extraProfiles = (extraRes.data ?? []) as Array<{ id: string; nickname: string }>;
      }

      const topicMap = new Map<number, string>();
      for (const t of (topicsRes.data ?? []) as Array<{ id: number; title: string }>) {
        topicMap.set(Number(t.id), t.title);
      }

      const profileMap = new Map<string, string>();
      for (const p of [
        ...((profilesRes.data ?? []) as Array<{ id: string; nickname: string }>),
        ...extraProfiles,
      ]) {
        profileMap.set(p.id, p.nickname);
      }

      const postMap = new Map<
        number,
        { content: string; createdById: string; deletedAt: string | null }
      >();
      for (const p of (postsRes.data ?? []) as Array<{
        id: number;
        content: string;
        created_by_id: string;
        deleted_at: string | null;
      }>) {
        postMap.set(Number(p.id), {
          content: p.content,
          createdById: p.created_by_id,
          deletedAt: p.deleted_at,
        });
      }

      for (const row of typedFlags) {
        const post = postMap.get(Number(row.post_id));
        const excerpt = (post?.content ?? "").trim().slice(0, 140);
        dbReports.push({
          id: Number(row.id),
          postId: Number(row.post_id),
          topicId: Number(row.topic_id),
          topicTitle: topicMap.get(Number(row.topic_id)) ?? `Topic #${row.topic_id}`,
          postAuthorName: post
            ? profileMap.get(post.createdById) ?? "Member"
            : "Member",
          postExcerpt: excerpt,
          reportedById: row.reported_by_id,
          reportedByName: profileMap.get(row.reported_by_id) ?? "Member",
          reason: row.reason,
          details: row.details ?? undefined,
          status: row.status,
          resolvedById: row.resolved_by_id ?? undefined,
          resolvedByName: row.resolved_by_id
            ? profileMap.get(row.resolved_by_id) ?? "Moderator"
            : undefined,
          resolvedAt: row.resolved_at ?? undefined,
          postDeletedByReport: Boolean(post?.deletedAt),
          createdAt: row.created_at,
        });
      }
    }
  } catch {
    // Fallback gracefully to runtime reports if forum tables are not migrated yet
  }

  const combined = [...dbReports];
  for (const rt of runtimeReports) {
    const dup = combined.some(
      (item) =>
        item.id === rt.id ||
        (item.postId === rt.postId &&
          item.reportedById === rt.reportedById &&
          item.createdAt.slice(0, 19) === rt.createdAt.slice(0, 19))
    );
    if (!dup) {
      combined.push(rt);
    }
  }

  combined.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return NextResponse.json(
    { ok: true, reports: combined },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function POST(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const auth = await requireActiveForumUser();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateCreateForumReportPayload(body);
  if (!validated.ok) {
    return NextResponse.json(
      { ok: false, error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const payload = validated.value;

  // Attempt Supabase persistence first if the post exists in public.forum_posts
  try {
    const { data: postRow } = await auth.supabase
      .from("forum_posts")
      .select("id, topic_id")
      .eq("id", payload.postId)
      .is("deleted_at", null)
      .maybeSingle<{ id: number; topic_id: number }>();

    if (postRow) {
      const { data: existingOpen } = await auth.supabase
        .from("forum_post_flags")
        .select("id")
        .eq("post_id", payload.postId)
        .eq("reported_by_id", auth.user.id)
        .eq("status", "open")
        .maybeSingle<{ id: number }>();

      if (existingOpen) {
        return NextResponse.json(
          { ok: false, error: "already_flagged" },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }

      const { data: inserted, error: insertErr } = await auth.supabase
        .from("forum_post_flags")
        .insert({
          post_id: payload.postId,
          topic_id: Number(postRow.topic_id),
          reported_by_id: auth.user.id,
          reason: payload.reason,
          details: payload.details ?? null,
          status: "open",
        })
        .select(
          "id, post_id, topic_id, reported_by_id, reason, details, status, created_at"
        )
        .single<SupabaseFlagRow>();

      if (!insertErr && inserted) {
        const report: ForumPostFlag = {
          id: Number(inserted.id),
          postId: Number(inserted.post_id),
          topicId: Number(inserted.topic_id),
          topicTitle: payload.topicTitle,
          postAuthorName: payload.postAuthorName,
          postExcerpt: payload.postExcerpt,
          reportedById: auth.user.id,
          reportedByName: auth.user.nickname,
          reason: inserted.reason,
          details: inserted.details ?? undefined,
          status: inserted.status,
          createdAt: inserted.created_at,
        };
        return NextResponse.json(
          { ok: true, report },
          { status: 201, headers: NO_STORE_HEADERS }
        );
      }
    }
  } catch {
    // Fall back to runtime report store if Supabase forum tables are absent
  }

  const runtimeRes = addRuntimeServerForumReport(payload, auth.user);
  if (runtimeRes.error === "already_flagged") {
    return NextResponse.json(
      { ok: false, error: "already_flagged" },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true, report: runtimeRes.report },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export async function PATCH(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const auth = await requireActiveForumUser();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  if (!auth.isModerator) {
    return NextResponse.json(
      { ok: false, error: "moderator_required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateResolveForumReportPayload(body);
  if (!validated.ok) {
    return NextResponse.json(
      { ok: false, error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const payload = validated.value;
  const nowIso = new Date().toISOString();

  // Sync Supabase row if the flag exists in public.forum_post_flags
  try {
    const { data: dbFlag } = await auth.supabase
      .from("forum_post_flags")
      .select("id, post_id, topic_id, reason")
      .eq("id", payload.flagId)
      .maybeSingle<{ id: number; post_id: number; topic_id: number; reason: string }>();

    if (dbFlag) {
      await auth.supabase
        .from("forum_post_flags")
        .update({
          status: payload.decision,
          resolved_by_id: payload.decision === "open" ? null : auth.user.id,
          resolved_at: payload.decision === "open" ? null : nowIso,
        })
        .eq("id", payload.flagId);

      if (payload.decision === "resolved" && payload.deletePost) {
        await auth.supabase
          .from("forum_posts")
          .update({ deleted_at: nowIso })
          .eq("id", dbFlag.post_id)
          .is("deleted_at", null);
      }

      if (payload.decision === "resolved" || payload.decision === "dismissed") {
        const { data: topicRow } = await auth.supabase
          .from("forum_topics")
          .select("title")
          .eq("id", dbFlag.topic_id)
          .maybeSingle<{ title: string }>();

        await auth.supabase.from("forum_moderation_logs").insert({
          action: payload.decision === "resolved" ? "resolve_flag" : "dismiss_flag",
          actor_id: auth.user.id,
          topic_id: Number(dbFlag.topic_id),
          topic_title_snapshot: topicRow?.title ?? `Topic #${dbFlag.topic_id}`,
          post_id: Number(dbFlag.post_id),
          details: payload.resolutionNote
            ? `${payload.decision} report (${dbFlag.reason}) — ${payload.resolutionNote}`
            : `${payload.decision} report (${dbFlag.reason})`,
        });
      }
    }
  } catch {
    // Ignore DB errors when operating on client-local forum flags
  }

  const updatedRuntime = resolveRuntimeServerForumReport(
    payload,
    auth.user,
    nowIso
  );

  return NextResponse.json(
    { ok: true, report: updatedRuntime },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
