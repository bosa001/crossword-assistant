import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import {
  DEFAULT_FUZZY_THRESHOLD,
  normalizeLanguageCode,
} from "@/lib/config/dictionaryConfig";
import {
  type SupabaseLanguageRow,
  LANGUAGE_LEGACY_SELECT_COLUMNS,
  LANGUAGE_SELECT_COLUMNS,
  fetchAdminLanguagesRegistry,
  isMissingFuzzyColumnError,
  mapPgLanguageError,
  mapSupabaseLanguageRow,
  parseStrictPositiveInt,
  requireSuperadminContext,
  validateAndNormalizeLanguagePayload,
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
  const languageId = parseStrictPositiveInt(rawId);
  if (languageId === null) {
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

  try {
    let { data: existing, error: fetchErr } = await auth.supabase
      .from("languages")
      .select(LANGUAGE_SELECT_COLUMNS)
      .eq("id", languageId)
      .is("deleted_at", null)
      .maybeSingle<SupabaseLanguageRow>();

    if (fetchErr && isMissingFuzzyColumnError(fetchErr)) {
      ({ data: existing, error: fetchErr } = await auth.supabase
        .from("languages")
        .select(LANGUAGE_LEGACY_SELECT_COLUMNS)
        .eq("id", languageId)
        .is("deleted_at", null)
        .maybeSingle<SupabaseLanguageRow>());
    }

    if (fetchErr) {
      const mapped = mapPgLanguageError(fetchErr);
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

    if (
      typeof body.code === "string" &&
      normalizeLanguageCode(body.code) !== existing.code
    ) {
      return NextResponse.json(
        { ok: false, error: "invalid_code" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const validated = validateAndNormalizeLanguagePayload(
      {
        code: existing.code,
        name: body.name,
        nativeName: body.nativeName,
        isActive: body.isActive,
        freqMedThreshold: body.freqMedThreshold,
        freqHighThreshold: body.freqHighThreshold,
        fuzzyThreshold: body.fuzzyThreshold,
      },
      { skipRegistryCheck: true }
    );

    if (!validated.ok) {
      return NextResponse.json(
        { ok: false, error: validated.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const payload = validated.value;

    if (!payload.isActive) {
      const { count: otherActiveCount, error: countErr } = await auth.supabase
        .from("languages")
        .select("id", { count: "exact", head: true })
        .neq("id", languageId)
        .eq("is_active", true)
        .is("deleted_at", null);

      if (countErr) {
        return NextResponse.json(
          { ok: false, error: "database_error" },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }

      if ((otherActiveCount ?? 0) === 0) {
        return NextResponse.json(
          { ok: false, error: "last_active" },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }
    }

    let { data: updated, error: updateErr } = await auth.supabase
      .from("languages")
      .update({
        name: payload.name,
        native_name: payload.nativeName,
        is_active: payload.isActive,
        freq_med_threshold: payload.freqMedThreshold,
        freq_high_threshold: payload.freqHighThreshold,
        fuzzy_threshold: payload.fuzzyThreshold,
      })
      .eq("id", languageId)
      .is("deleted_at", null)
      .select(LANGUAGE_SELECT_COLUMNS)
      .single<SupabaseLanguageRow>();

    if (
      updateErr &&
      isMissingFuzzyColumnError(updateErr) &&
      payload.fuzzyThreshold === DEFAULT_FUZZY_THRESHOLD
    ) {
      ({ data: updated, error: updateErr } = await auth.supabase
        .from("languages")
        .update({
          name: payload.name,
          native_name: payload.nativeName,
          is_active: payload.isActive,
          freq_med_threshold: payload.freqMedThreshold,
          freq_high_threshold: payload.freqHighThreshold,
        })
        .eq("id", languageId)
        .is("deleted_at", null)
        .select(LANGUAGE_LEGACY_SELECT_COLUMNS)
        .single<SupabaseLanguageRow>());
    }

    if (updateErr || !updated) {
      const mapped = mapPgLanguageError(updateErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    const registry = await fetchAdminLanguagesRegistry(auth.supabase);
    return NextResponse.json(
      {
        ok: true,
        language: mapSupabaseLanguageRow(updated),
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
  const languageId = parseStrictPositiveInt(rawId);
  if (languageId === null) {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { data: allRows, error: listErr } = await auth.supabase
      .from("languages")
      .select("id, code, is_active")
      .is("deleted_at", null)
      .order("id", { ascending: true });

    if (listErr) {
      return NextResponse.json(
        { ok: false, error: "database_error" },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const rows = allRows ?? [];
    const target = rows.find((r) => Number(r.id) === languageId);
    if (!target) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (rows.length <= 1) {
      return NextResponse.json(
        { ok: false, error: "last_language" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const remainingActive = rows.filter(
      (r) => Number(r.id) !== languageId && Boolean(r.is_active)
    );
    if (target.is_active && remainingActive.length === 0) {
      return NextResponse.json(
        { ok: false, error: "last_active" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const fallbackCode =
      remainingActive[0]?.code ??
      rows.find((r) => Number(r.id) !== languageId)?.code ??
      "en";

    // Reassign any user profiles whose default language is being deleted
    await auth.supabase
      .from("profiles")
      .update({ default_language_code: fallbackCode })
      .eq("default_language_code", target.code);

    // Delete dependent words first because words.language_code uses ON DELETE RESTRICT
    const { error: wordsDelErr } = await auth.supabase
      .from("words")
      .delete()
      .eq("language_code", target.code);

    if (wordsDelErr) {
      const mapped = mapPgLanguageError(wordsDelErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    // Handle dependent forum_categories (fk_forum_categories_language_code uses ON DELETE RESTRICT)
    const { data: langCategories } = await auth.supabase
      .from("forum_categories")
      .select("id, slug")
      .eq("language_code", target.code);

    if (langCategories && langCategories.length > 0) {
      const catIds = langCategories.map((c) => Number(c.id));
      const { count: totalCategoryCount } = await auth.supabase
        .from("forum_categories")
        .select("id", { count: "exact", head: true });

      const { count: topicRefsCount } = await auth.supabase
        .from("forum_topics")
        .select("id", { count: "exact", head: true })
        .in("category_id", catIds);

      if ((topicRefsCount ?? 0) > 0 || (totalCategoryCount ?? 0) <= catIds.length) {
        for (const cat of langCategories) {
          const { error: moveErr } = await auth.supabase
            .from("forum_categories")
            .update({ language_code: fallbackCode })
            .eq("id", cat.id);
          if (moveErr?.code === "23505") {
            const safeSlug = `${String(cat.slug).slice(0, 48)}-${target.code}-${cat.id}`;
            await auth.supabase
              .from("forum_categories")
              .update({ language_code: fallbackCode, slug: safeSlug })
              .eq("id", cat.id);
          }
        }
      } else {
        await auth.supabase
          .from("forum_categories")
          .delete()
          .eq("language_code", target.code);
      }
    }

    // Delete the language row (cascades dictionary_submissions, word_of_the_day, search_logs)
    const { error: langDelErr } = await auth.supabase
      .from("languages")
      .delete()
      .eq("id", languageId);

    if (langDelErr) {
      const mapped = mapPgLanguageError(langDelErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    const registry = await fetchAdminLanguagesRegistry(auth.supabase);
    return NextResponse.json(
      {
        ok: true,
        deletedCode: target.code,
        fallbackLanguageCode: fallbackCode,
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
