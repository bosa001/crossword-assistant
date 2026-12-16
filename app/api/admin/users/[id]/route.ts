import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { requireSuperadminContext } from "@/lib/supabase/languages";
import { executeAdminUserMutation } from "@/lib/supabase/users";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

async function handleUserIdMutation(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id: rawId } = await context.params;
  const result = await executeAdminUserMutation({
    supabase: auth.supabase,
    actorUserId: auth.userId,
    targetUserId: rawId,
    body,
  });

  if (!result.ok) {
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

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUserIdMutation(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUserIdMutation(request, context);
}
