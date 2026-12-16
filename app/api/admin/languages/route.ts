import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { DEFAULT_FUZZY_THRESHOLD } from "@/lib/config/dictionaryConfig";
import {
  type SupabaseLanguageRow,
  LANGUAGE_LEGACY_SELECT_COLUMNS,
  LANGUAGE_SELECT_COLUMNS,
  fetchAdminLanguagesRegistry,
  isMissingFuzzyColumnError,
  mapPgLanguageError,
  mapSupabaseLanguageRow,
  parseRollingWindowDays,
  parseStrictPositiveInt,
  requireSuperadminContext,
  validateAndNormalizeLanguagePayload,
} from "@/lib/supabase/languages";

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
    const registry = await fetchAdminLanguagesRegistry(auth.supabase);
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

  const validated = validateAndNormalizeLanguagePayload({
    code: body.code,
    name: body.name,
    nativeName: body.nativeName,
    isActive: body.isActive,
    freqMedThreshold: body.freqMedThreshold,
    freqHighThreshold: body.freqHighThreshold,
    fuzzyThreshold: body.fuzzyThreshold,
  });

  if (!validated.ok) {
    return NextResponse.json(
      { ok: false, error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const payload = validated.value;

  try {
    let { data: existingRow, error: lookupError } = await auth.supabase
      .from("languages")
      .select(`${LANGUAGE_SELECT_COLUMNS}, deleted_at`)
      .eq("code", payload.code)
      .maybeSingle<SupabaseLanguageRow>();

    if (lookupError && isMissingFuzzyColumnError(lookupError)) {
      ({ data: existingRow, error: lookupError } = await auth.supabase
        .from("languages")
        .select(`${LANGUAGE_LEGACY_SELECT_COLUMNS}, deleted_at`)
        .eq("code", payload.code)
        .maybeSingle<SupabaseLanguageRow>());
    }

    if (lookupError) {
      const mapped = mapPgLanguageError(lookupError);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (existingRow && existingRow.deleted_at === null) {
      return NextResponse.json(
        { ok: false, error: "duplicate_code" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    if (!payload.isActive) {
      const { count: otherActiveCount, error: countErr } = await auth.supabase
        .from("languages")
        .select("id", { count: "exact", head: true })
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

    let savedRow: SupabaseLanguageRow | null = null;
    if (existingRow) {
      let { data: restored, error: restoreErr } = await auth.supabase
        .from("languages")
        .update({
          name: payload.name,
          native_name: payload.nativeName,
          is_active: payload.isActive,
          freq_med_threshold: payload.freqMedThreshold,
          freq_high_threshold: payload.freqHighThreshold,
          fuzzy_threshold: payload.fuzzyThreshold,
          deleted_at: null,
        })
        .eq("id", existingRow.id)
        .select(LANGUAGE_SELECT_COLUMNS)
        .single<SupabaseLanguageRow>();

      if (
        restoreErr &&
        isMissingFuzzyColumnError(restoreErr) &&
        payload.fuzzyThreshold === DEFAULT_FUZZY_THRESHOLD
      ) {
        ({ data: restored, error: restoreErr } = await auth.supabase
          .from("languages")
          .update({
            name: payload.name,
            native_name: payload.nativeName,
            is_active: payload.isActive,
            freq_med_threshold: payload.freqMedThreshold,
            freq_high_threshold: payload.freqHighThreshold,
            deleted_at: null,
          })
          .eq("id", existingRow.id)
          .select(LANGUAGE_LEGACY_SELECT_COLUMNS)
          .single<SupabaseLanguageRow>());
      }

      if (restoreErr || !restored) {
        const mapped = mapPgLanguageError(restoreErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }
      savedRow = restored;
    } else {
      let { data: inserted, error: insertErr } = await auth.supabase
        .from("languages")
        .insert({
          code: payload.code,
          name: payload.name,
          native_name: payload.nativeName,
          is_active: payload.isActive,
          freq_med_threshold: payload.freqMedThreshold,
          freq_high_threshold: payload.freqHighThreshold,
          fuzzy_threshold: payload.fuzzyThreshold,
        })
        .select(LANGUAGE_SELECT_COLUMNS)
        .single<SupabaseLanguageRow>();

      if (
        insertErr &&
        isMissingFuzzyColumnError(insertErr) &&
        payload.fuzzyThreshold === DEFAULT_FUZZY_THRESHOLD
      ) {
        ({ data: inserted, error: insertErr } = await auth.supabase
          .from("languages")
          .insert({
            code: payload.code,
            name: payload.name,
            native_name: payload.nativeName,
            is_active: payload.isActive,
            freq_med_threshold: payload.freqMedThreshold,
            freq_high_threshold: payload.freqHighThreshold,
          })
          .select(LANGUAGE_LEGACY_SELECT_COLUMNS)
          .single<SupabaseLanguageRow>());
      }

      if (insertErr || !inserted) {
        const mapped = mapPgLanguageError(insertErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }
      savedRow = inserted;
    }

    const registry = await fetchAdminLanguagesRegistry(auth.supabase);
    return NextResponse.json(
      {
        ok: true,
        language: mapSupabaseLanguageRow(savedRow),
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

export async function PATCH(request: NextRequest) {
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

  let nextWindowDays: number | undefined;
  if (body.rollingWindowDays !== undefined) {
    const parsedWindow = parseRollingWindowDays(body.rollingWindowDays);
    if (parsedWindow === null) {
      return NextResponse.json(
        { ok: false, error: "invalid_window" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    nextWindowDays = parsedWindow;
  }

  const activeOverrides = new Map<number, boolean>();
  if (body.activeOverrides !== undefined) {
    if (
      !body.activeOverrides ||
      typeof body.activeOverrides !== "object" ||
      Array.isArray(body.activeOverrides)
    ) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    for (const [idStr, val] of Object.entries(
      body.activeOverrides as Record<string, unknown>
    )) {
      const id = parseStrictPositiveInt(idStr);
      if (id === null || typeof val !== "boolean") {
        return NextResponse.json(
          { ok: false, error: "invalid_input" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      activeOverrides.set(id, val);
    }
  }

  try {
    const { data: currentRows, error: listErr } = await auth.supabase
      .from("languages")
      .select("id, is_active")
      .is("deleted_at", null);

    if (listErr) {
      return NextResponse.json(
        { ok: false, error: "database_error" },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const simulated = (currentRows ?? []).map((row) => ({
      id: Number(row.id),
      currentActive: Boolean(row.is_active),
      nextActive: activeOverrides.has(Number(row.id))
        ? Boolean(activeOverrides.get(Number(row.id)))
        : Boolean(row.is_active),
    }));

    if (simulated.length > 0 && !simulated.some((item) => item.nextActive)) {
      return NextResponse.json(
        { ok: false, error: "last_active" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    // Activate true overrides before deactivating false overrides so the SQL
    // guard_last_active_language_update trigger never sees zero active rows mid-batch.
    const activateIds = simulated
      .filter((item) => !item.currentActive && item.nextActive)
      .map((item) => item.id);
    const deactivateIds = simulated
      .filter((item) => item.currentActive && !item.nextActive)
      .map((item) => item.id);

    for (const id of activateIds) {
      const { error: updErr } = await auth.supabase
        .from("languages")
        .update({ is_active: true })
        .eq("id", id)
        .is("deleted_at", null);
      if (updErr) {
        const mapped = mapPgLanguageError(updErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }
    }

    for (const id of deactivateIds) {
      const { error: updErr } = await auth.supabase
        .from("languages")
        .update({ is_active: false })
        .eq("id", id)
        .is("deleted_at", null);
      if (updErr) {
        const mapped = mapPgLanguageError(updErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }
    }

    if (nextWindowDays !== undefined) {
      const { error: winErr } = await auth.supabase
        .from("dictionary_settings")
        .upsert(
          {
            id: 1,
            rolling_window_days: nextWindowDays,
            updated_by_id: auth.userId,
          },
          { onConflict: "id" }
        );

      if (winErr) {
        const mapped = mapPgLanguageError(winErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }
    }

    const registry = await fetchAdminLanguagesRegistry(auth.supabase);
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
