import { NextRequest, NextResponse } from "next/server";
import {
  isTrustedSameOriginRequest,
  loginMockGoogleAccount,
  setSessionCookieOnResponse,
} from "@/lib/auth/serverAuth";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const result = loginMockGoogleAccount();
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
}
