import { NextRequest, NextResponse } from "next/server";
import {
  isTrustedSameOriginRequest,
  setSessionCookieOnResponse,
  signupAccountWithPassword,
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

  try {
    const raw = await request.text();
    if (!raw || raw.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsed = safeJsonParse<Record<string, unknown>>(raw, "api-signup");
    if (!parsed || typeof parsed !== "object") {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const nickname = typeof parsed.nickname === "string" ? parsed.nickname : "";
    const email = typeof parsed.email === "string" ? parsed.email : "";
    const password = typeof parsed.password === "string" ? parsed.password : "";

    const result = signupAccountWithPassword({
      nickname,
      email,
      password,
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
      { status: 201, headers: NO_STORE_HEADERS }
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
