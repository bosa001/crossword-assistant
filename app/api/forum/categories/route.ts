import { NextResponse } from "next/server";
import { MOCK_FORUM_CATEGORIES } from "@/lib/mocks/data";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { fetchPublicForumCategories } from "@/lib/supabase/forumCategories";
import { createClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: false,
        categories: MOCK_FORUM_CATEGORIES,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const categories = await fetchPublicForumCategories(supabase);
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: true,
        categories,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const pgErr = err as { code?: string; message?: string } | null;
    if (pgErr?.code === "PGRST205" || pgErr?.code === "42P01") {
      return NextResponse.json(
        {
          ok: true,
          supabaseConfigured: true,
          schemaPending: true,
          categories: MOCK_FORUM_CATEGORIES,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }
    console.error("[api/forum/categories] GET failed:", pgErr?.code, pgErr?.message);
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
