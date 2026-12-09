import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { safeJsonParse, validateEmailInput } from "@/lib/security/validation";

const MAX_BODY_BYTES = 2048;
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
        { ok: false, error: "invalid_email" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsed = safeJsonParse<Record<string, unknown>>(
      raw,
      "api-forgot-password"
    );
    const email = typeof parsed?.email === "string" ? parsed.email : "";
    const emailCheck = validateEmailInput(email, "api-forgot-password");
    if (!emailCheck.ok) {
      return NextResponse.json(
        { ok: false, error: emailCheck.errorCode },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Never reveal whether the email exists or return reset tokens in the HTTP response.
    return NextResponse.json(
      { ok: true },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_email" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}
