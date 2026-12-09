import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookieOnResponse,
  isTrustedSameOriginRequest,
} from "@/lib/auth/serverAuth";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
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
