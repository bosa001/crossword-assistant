import { NextResponse } from "next/server";
import { getInitialDictionaryConfig } from "@/lib/config/dictionaryConfig";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { fetchPublicLanguagesConfig } from "@/lib/supabase/languages";
import { createClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: false,
        config: getInitialDictionaryConfig(),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const config = await fetchPublicLanguagesConfig(supabase);
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: true,
        config,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
