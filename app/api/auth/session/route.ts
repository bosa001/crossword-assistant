import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookieOnResponse,
  getAuthenticatedRecordFromRequest,
  isTrustedSameOriginRequest,
  signSessionToken,
} from "@/lib/auth/serverAuth";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const record = getAuthenticatedRecordFromRequest(request);
  if (!record) {
    return NextResponse.json(
      { authenticated: false, user: null, hasPassword: false },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      user: record.profile,
      token: signSessionToken(record),
      hasPassword: record.passwordHash !== null,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function DELETE(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }
  const response = NextResponse.json(
    { ok: true },
    { status: 200, headers: NO_STORE_HEADERS }
  );
  clearSessionCookieOnResponse(response, request);
  return response;
}
