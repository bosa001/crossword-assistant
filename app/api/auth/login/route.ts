import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import {
  safeJsonParse,
  validateLoginIdentifierInput,
} from "@/lib/security/validation";
import { createClient } from "@/lib/supabase/server";
import {
  mapSupabaseProfileToUserProfile,
  type SupabaseProfileRow,
} from "@/lib/supabase/profile";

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

    const parsed = safeJsonParse<Record<string, unknown>>(raw, "api-login");
    if (!parsed || typeof parsed !== "object") {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const identifier =
      typeof parsed.identifier === "string" ? parsed.identifier : "";
    const password = typeof parsed.password === "string" ? parsed.password : "";

    const idCheck = validateLoginIdentifierInput(identifier, "api-login");
    if (!idCheck.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            idCheck.errorCode === "unsafe_input"
              ? "unsafe_input"
              : idCheck.errorCode === "required_identifier"
                ? "required_identifier"
                : "invalid_identifier",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!password) {
      return NextResponse.json(
        { ok: false, error: "invalid_credentials" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    if (!idCheck.value.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "invalid_credentials" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: idCheck.value.toLowerCase(),
      password,
    });

    if (error || !data.user || !data.session) {
      const msg = error?.message.toLowerCase() ?? "";
      if (msg.includes("email not confirmed")) {
        return NextResponse.json(
          { ok: false, error: "email_not_confirmed" },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      if (error?.status === 429 || msg.includes("rate")) {
        return NextResponse.json(
          { ok: false, error: "rate_limited" },
          { status: 429, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { ok: false, error: "invalid_credentials" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select(
        "id, nickname, email, avatar_url, default_language_code, plan_tier, dictionary_role, forum_role, is_superadmin, deleted_at"
      )
      .eq("id", data.user.id)
      .single<SupabaseProfileRow>();

    if (profileError || !profileRow || profileRow.deleted_at) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { ok: false, error: "account_deleted" },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        user: mapSupabaseProfileToUserProfile(profileRow),
        token: data.session.access_token,
        hasPassword: true,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}
