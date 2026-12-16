import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import {
  type SupabaseForumCategoryRow,
  fetchAdminForumCategoriesRegistry,
  mapPgForumCategoryError,
  mapSupabaseForumCategoryRow,
  validateAndNormalizeForumCategoryPayload,
} from "@/lib/supabase/forumCategories";
import { requireSuperadminContext } from "@/lib/supabase/languages";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET() {
  const auth = await requireSuperadminContext();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const registry = await fetchAdminForumCategoriesRegistry(auth.supabase);
    return NextResponse.json(
      { ok: true, registry },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const auth = await requireSuperadminContext();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateAndNormalizeForumCategoryPayload({
    slug: body.slug,
    languageCode: body.languageCode,
    nameEn: body.nameEn,
    nameSl: body.nameSl,
    descriptionEn: body.descriptionEn,
    descriptionSl: body.descriptionSl,
    sortOrder: body.sortOrder,
  });

  if (!validated.ok) {
    return NextResponse.json(
      { ok: false, error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const payload = validated.value;

  try {
    const { data: langRow, error: langErr } = await auth.supabase
      .from("languages")
      .select("code")
      .eq("code", payload.languageCode)
      .is("deleted_at", null)
      .maybeSingle<{ code: string }>();

    if (langErr) {
      return NextResponse.json(
        { ok: false, error: "database_error" },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (!langRow) {
      return NextResponse.json(
        { ok: false, error: "invalid_language" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data: dupRow, error: dupErr } = await auth.supabase
      .from("forum_categories")
      .select("id")
      .eq("language_code", payload.languageCode)
      .eq("slug", payload.slug)
      .maybeSingle<{ id: number }>();

    if (dupErr) {
      const mapped = mapPgForumCategoryError(dupErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (dupRow) {
      return NextResponse.json(
        { ok: false, error: "duplicate_slug" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    let sortOrder = payload.sortOrder;
    if (sortOrder === undefined) {
      const { data: maxOrderRow } = await auth.supabase
        .from("forum_categories")
        .select("sort_order")
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle<{ sort_order: number }>();
      sortOrder = (Number(maxOrderRow?.sort_order ?? 0) || 0) + 1;
    }

    const { data: inserted, error: insertErr } = await auth.supabase
      .from("forum_categories")
      .insert({
        slug: payload.slug,
        language_code: payload.languageCode,
        name_en: payload.nameEn,
        name_sl: payload.nameSl,
        description_en: payload.descriptionEn,
        description_sl: payload.descriptionSl,
        sort_order: sortOrder,
      })
      .select(
        "id, slug, language_code, name_en, name_sl, description_en, description_sl, sort_order"
      )
      .single<SupabaseForumCategoryRow>();

    if (insertErr || !inserted) {
      const mapped = mapPgForumCategoryError(insertErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    const registry = await fetchAdminForumCategoriesRegistry(auth.supabase);
    return NextResponse.json(
      {
        ok: true,
        category: mapSupabaseForumCategoryRow(inserted),
        registry,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
