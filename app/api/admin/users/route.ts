import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { requireSuperadminContext } from "@/lib/supabase/languages";
import {
  executeAdminUserMutation,
  fetchAdminManagedUsers,
  mapPgProfileError,
} from "@/lib/supabase/users";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET() {
  const auth = await requireSuperadminContext();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const users = await fetchAdminManagedUsers(auth.supabase);
    return NextResponse.json(
      { ok: true, users },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const pgErr = err as { code?: string; message?: string } | null;
    console.error("[api/admin/users] GET failed:", pgErr?.code, pgErr?.message);
    const mapped = mapPgProfileError(pgErr);
    const httpStatus = mapped.status === 403 ? 422 : mapped.status;
    return NextResponse.json(
      { ok: false, error: mapped.error, detail: mapped.detail },
      { status: httpStatus, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin", detail: "forbidden_origin" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const auth = await requireSuperadminContext();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error, detail: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: "invalid_input", detail: "invalid_body" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_input", detail: "invalid_json" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const result = await executeAdminUserMutation({
    supabase: auth.supabase,
    actorUserId: auth.userId,
    targetUserId: body.userId,
    body,
  });

  if (!result.ok) {
    // Never emit HTTP 403 from /api/* because the preview reverse proxy intercepts
    // 403 responses and replaces JSON error payloads with an HTML 403 page.
    const httpStatus = result.status === 403 ? 422 : result.status;
    return NextResponse.json(
      {
        ok: false,
        error: result.error,
        ...(result.detail ? { detail: result.detail } : {}),
      },
      { status: httpStatus, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true, user: result.user, users: result.users },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
