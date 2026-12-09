import { NextRequest, NextResponse } from "next/server";
import {
  changeAccountPassword,
  getAuthenticatedRecordFromRequest,
  isTrustedSameOriginRequest,
  setSessionCookieOnResponse,
} from "@/lib/auth/serverAuth";
import { safeJsonParse } from "@/lib/security/validation";

const MAX_BODY_BYTES = 4096;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const authenticated = getAuthenticatedRecordFromRequest(request);
  if (!authenticated) {
    return NextResponse.json(
      { ok: false, error: "unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const raw = await request.text();
    if (!raw || raw.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsed = safeJsonParse<Record<string, unknown>>(
      raw,
      "api-change-password"
    );
    if (!parsed || typeof parsed !== "object") {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const currentPassword =
      typeof parsed.currentPassword === "string" ? parsed.currentPassword : "";
    const newPassword =
      typeof parsed.newPassword === "string" ? parsed.newPassword : "";

    const result = changeAccountPassword({
      userId: authenticated.profile.id,
      currentPassword,
      newPassword,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    const response = NextResponse.json(
      {
        ok: true,
        user: result.user,
        token: result.token,
        hasPassword: result.hasPassword,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
    setSessionCookieOnResponse(response, request, result.token);
    return response;
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}
