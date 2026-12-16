import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import {
  type SupabaseForumCategoryRow,
  fetchAdminForumCategoriesRegistry,
  mapPgForumCategoryError,
  mapSupabaseForumCategoryRow,
  validateAndNormalizeForumCategoryPayload,
} from "@/lib/supabase/forumCategories";
import {
  parseStrictPositiveInt,
  requireSuperadminContext,
} from "@/lib/supabase/languages";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id: rawId } = await context.params;
  const categoryId = parseStrictPositiveInt(rawId);
  if (categoryId === null) {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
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
    const { data: existing, error: fetchErr } = await auth.supabase
      .from("forum_categories")
      .select(
        "id, slug, language_code, name_en, name_sl, description_en, description_sl, sort_order"
      )
      .eq("id", categoryId)
      .maybeSingle<SupabaseForumCategoryRow>();

    if (fetchErr) {
      const mapped = mapPgForumCategoryError(fetchErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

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
      .neq("id", categoryId)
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

    const { data: updated, error: updateErr } = await auth.supabase
      .from("forum_categories")
      .update({
        slug: payload.slug,
        language_code: payload.languageCode,
        name_en: payload.nameEn,
        name_sl: payload.nameSl,
        description_en: payload.descriptionEn,
        description_sl: payload.descriptionSl,
        sort_order:
          payload.sortOrder !== undefined
            ? payload.sortOrder
            : existing.sort_order,
      })
      .eq("id", categoryId)
      .select(
        "id, slug, language_code, name_en, name_sl, description_en, description_sl, sort_order"
      )
      .single<SupabaseForumCategoryRow>();

    if (updateErr || !updated) {
      const mapped = mapPgForumCategoryError(updateErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    const registry = await fetchAdminForumCategoriesRegistry(auth.supabase);
    return NextResponse.json(
      {
        ok: true,
        category: mapSupabaseForumCategoryRow(updated),
        registry,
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

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id: rawId } = await context.params;
  const categoryId = parseStrictPositiveInt(rawId);
  if (categoryId === null) {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { data: allCats, error: listErr } = await auth.supabase
      .from("forum_categories")
      .select("id")
      .order("id", { ascending: true });

    if (listErr) {
      return NextResponse.json(
        { ok: false, error: "database_error" },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const cats = allCats ?? [];
    if (!cats.some((c) => Number(c.id) === categoryId)) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (cats.length <= 1) {
      return NextResponse.json(
        { ok: false, error: "last_category" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const { count: activeTopicsCount, error: topicCountErr } = await auth.supabase
      .from("forum_topics")
      .select("id", { count: "exact", head: true })
      .eq("category_id", categoryId)
      .is("deleted_at", null);

    if (topicCountErr) {
      return NextResponse.json(
        { ok: false, error: "database_error" },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if ((activeTopicsCount ?? 0) > 0) {
      return NextResponse.json(
        { ok: false, error: "in_use" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const { error: delErr } = await auth.supabase
      .from("forum_categories")
      .delete()
      .eq("id", categoryId);

    if (delErr) {
      const mapped = mapPgForumCategoryError(delErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    const registry = await fetchAdminForumCategoriesRegistry(auth.supabase);
    return NextResponse.json(
      {
        ok: true,
        deletedId: categoryId,
        registry,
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
