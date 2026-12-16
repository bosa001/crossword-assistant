import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  mapSupabaseProfileToUserProfile,
  type SupabaseProfileRow,
} from "@/lib/supabase/profile";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        authenticated: false,
        user: null,
        hasPassword: false,
        supabaseConfigured: false,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json(
        { authenticated: false, user: null, hasPassword: false },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select(
        "id, nickname, email, avatar_url, default_language_code, plan_tier, dictionary_role, forum_role, is_superadmin, deleted_at"
      )
      .eq("id", user.id)
      .single<SupabaseProfileRow>();

    if (profileError || !profileRow || profileRow.deleted_at) {
      return NextResponse.json(
        { authenticated: false, user: null, hasPassword: false },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        authenticated: true,
        user: mapSupabaseProfileToUserProfile(profileRow),
        hasPassword: true,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { authenticated: false, user: null, hasPassword: false },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }
  const supabase = await createClient();
  await supabase.auth.signOut();
  return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
}
