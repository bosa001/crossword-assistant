import { slugifyCategory } from "@/lib/forum/store";
import { validateCategoryInput } from "@/lib/security/validation";
import { createClient } from "@/lib/supabase/server";
import {
  type SupabaseLanguageRow,
  mapSupabaseLanguageRow,
} from "@/lib/supabase/languages";
import type { ForumCategory, Language } from "@/lib/types/domain";

export interface SupabaseForumCategoryRow {
  id: number;
  slug: string;
  language_code?: string | null;
  name_en: string;
  name_sl: string;
  description_en: string;
  description_sl: string;
  sort_order: number;
}

export interface ForumCategoryRegistryPayload {
  categories: ForumCategory[];
  topicCountByCategoryId: Record<string, number>;
  languages: Language[];
}

export type ForumCategoryApiErrorCode =
  | "unauthorized"
  | "superadmin_required"
  | "forbidden_origin"
  | "supabase_not_configured"
  | "database_error"
  | "invalid_input"
  | "invalid_fields"
  | "invalid_slug"
  | "invalid_language"
  | "duplicate_slug"
  | "too_long"
  | "unsafe_input"
  | "in_use"
  | "last_category"
  | "not_found";

type SupabaseClientInstance = Awaited<ReturnType<typeof createClient>>;

export function mapSupabaseForumCategoryRow(
  row: SupabaseForumCategoryRow
): ForumCategory {
  const cleanLang =
    typeof row.language_code === "string" && row.language_code.trim()
      ? row.language_code.trim().toLowerCase()
      : "en";
  return {
    id: Number(row.id),
    slug: row.slug,
    languageCode: cleanLang,
    nameEn: row.name_en,
    nameSl: row.name_sl,
    descriptionEn: row.description_en ?? "",
    descriptionSl: row.description_sl ?? "",
    sortOrder: Number(row.sort_order ?? 0),
  };
}

export function validateAndNormalizeForumCategoryPayload(input: {
  slug?: unknown;
  languageCode?: unknown;
  nameEn?: unknown;
  nameSl?: unknown;
  descriptionEn?: unknown;
  descriptionSl?: unknown;
  sortOrder?: unknown;
}):
  | {
      ok: true;
      value: {
        slug: string;
        languageCode: string;
        nameEn: string;
        nameSl: string;
        descriptionEn: string;
        descriptionSl: string;
        sortOrder?: number;
      };
    }
  | {
      ok: false;
      error:
        | "invalid_fields"
        | "invalid_slug"
        | "invalid_language"
        | "too_long"
        | "unsafe_input";
    } {
  const rawSlug = typeof input.slug === "string" ? input.slug : "";
  const rawLanguageCode =
    typeof input.languageCode === "string" ? input.languageCode : "";
  const rawNameEn = typeof input.nameEn === "string" ? input.nameEn : "";
  const rawNameSl = typeof input.nameSl === "string" ? input.nameSl : "";
  const rawDescEn =
    typeof input.descriptionEn === "string" ? input.descriptionEn : "";
  const rawDescSl =
    typeof input.descriptionSl === "string" ? input.descriptionSl : "";

  const validated = validateCategoryInput(
    {
      slug: rawSlug,
      languageCode: rawLanguageCode,
      nameEn: rawNameEn,
      nameSl: rawNameSl,
      descriptionEn: rawDescEn,
      descriptionSl: rawDescSl,
    },
    "api-admin-forum-categories"
  );

  if (!validated.ok) {
    if (validated.errorCode === "unsafe_input") {
      return { ok: false, error: "unsafe_input" };
    }
    if (validated.errorCode === "too_long") {
      return { ok: false, error: "too_long" };
    }
    if (validated.errorCode === "invalid_language") {
      return { ok: false, error: "invalid_language" };
    }
    return { ok: false, error: "invalid_fields" };
  }

  const cleanSlug = slugifyCategory(
    validated.value.slug || validated.value.nameEn
  );
  if (!cleanSlug) {
    return { ok: false, error: "invalid_slug" };
  }

  let cleanSortOrder: number | undefined;
  if (
    input.sortOrder !== undefined &&
    input.sortOrder !== null &&
    input.sortOrder !== ""
  ) {
    const num = Number(input.sortOrder);
    if (!Number.isFinite(num) || num < 0 || num > 10_000) {
      return { ok: false, error: "invalid_fields" };
    }
    cleanSortOrder = Math.round(num);
  }

  return {
    ok: true,
    value: {
      slug: cleanSlug,
      languageCode: validated.value.languageCode,
      nameEn: validated.value.nameEn,
      nameSl: validated.value.nameSl,
      descriptionEn: validated.value.descriptionEn,
      descriptionSl: validated.value.descriptionSl,
      sortOrder: cleanSortOrder,
    },
  };
}

export async function fetchPublicForumCategories(
  supabase: SupabaseClientInstance
): Promise<ForumCategory[]> {
  const { data, error } = await supabase
    .from("forum_categories")
    .select(
      "id, slug, language_code, name_en, name_sl, description_en, description_sl, sort_order"
    )
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true });

  if (error) {
    // Graceful fallback if migration 0008 has not been applied yet on a fresh instance
    if (
      error.code === "42703" ||
      error.code === "PGRST204" ||
      (error.message ?? "").toLowerCase().includes("language_code")
    ) {
      const legacy = await supabase
        .from("forum_categories")
        .select(
          "id, slug, name_en, name_sl, description_en, description_sl, sort_order"
        )
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true });
      if (legacy.error) {
        const err = new Error(legacy.error.message) as Error & { code?: string };
        err.code = legacy.error.code;
        throw err;
      }
      return (legacy.data ?? []).map((row) =>
        mapSupabaseForumCategoryRow(row as SupabaseForumCategoryRow)
      );
    }
    const err = new Error(error.message) as Error & { code?: string };
    err.code = error.code;
    throw err;
  }

  return (data ?? []).map((row) =>
    mapSupabaseForumCategoryRow(row as SupabaseForumCategoryRow)
  );
}

export async function fetchAdminForumCategoriesRegistry(
  supabase: SupabaseClientInstance
): Promise<ForumCategoryRegistryPayload> {
  const [catsRes, topicsRes, langsRes] = await Promise.all([
    supabase
      .from("forum_categories")
      .select(
        "id, slug, language_code, name_en, name_sl, description_en, description_sl, sort_order"
      )
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("forum_topics")
      .select("id, category_id")
      .is("deleted_at", null),
    supabase
      .from("languages")
      .select(
        "id, code, name, native_name, is_active, freq_med_threshold, freq_high_threshold"
      )
      .is("deleted_at", null)
      .order("id", { ascending: true }),
  ]);

  if (catsRes.error) {
    const err = new Error(catsRes.error.message) as Error & { code?: string };
    err.code = catsRes.error.code;
    throw err;
  }
  if (topicsRes.error) {
    const err = new Error(topicsRes.error.message) as Error & { code?: string };
    err.code = topicsRes.error.code;
    throw err;
  }
  if (langsRes.error) {
    const err = new Error(langsRes.error.message) as Error & { code?: string };
    err.code = langsRes.error.code;
    throw err;
  }

  const categories = (catsRes.data ?? []).map((row) =>
    mapSupabaseForumCategoryRow(row as SupabaseForumCategoryRow)
  );

  const topicCountByCategoryId: Record<string, number> = {};
  for (const cat of categories) {
    topicCountByCategoryId[String(cat.id)] = 0;
  }
  for (const topic of topicsRes.data ?? []) {
    const key = String(topic.category_id);
    topicCountByCategoryId[key] = (topicCountByCategoryId[key] ?? 0) + 1;
  }

  const languages = (langsRes.data ?? []).map((row) =>
    mapSupabaseLanguageRow(row as SupabaseLanguageRow)
  );

  return {
    categories,
    topicCountByCategoryId,
    languages,
  };
}

export function mapPgForumCategoryError(
  err: { code?: string; message?: string } | null | undefined
): { error: ForumCategoryApiErrorCode; status: number } {
  const message = (err?.message ?? "").toLowerCase();
  if (message.includes("last forum category")) {
    return { error: "last_category", status: 409 };
  }
  if (err?.code === "23505") {
    return { error: "duplicate_slug", status: 409 };
  }
  if (err?.code === "23503") {
    if (message.includes("language")) {
      return { error: "invalid_language", status: 400 };
    }
    return { error: "in_use", status: 409 };
  }
  if (err?.code === "23514") {
    if (message.includes("last forum category")) {
      return { error: "last_category", status: 409 };
    }
    if (message.includes("slug")) {
      return { error: "invalid_slug", status: 400 };
    }
    if (message.includes("name")) {
      return { error: "invalid_fields", status: 400 };
    }
  }
  return { error: "database_error", status: 500 };
}
