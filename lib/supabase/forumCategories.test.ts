import { describe, expect, it } from "vitest";
import {
  mapPgForumCategoryError,
  mapSupabaseForumCategoryRow,
  validateAndNormalizeForumCategoryPayload,
} from "@/lib/supabase/forumCategories";

describe("Supabase forum categories registry helpers", () => {
  it("maps Supabase rows into ForumCategory objects with normalized language codes", () => {
    const cat = mapSupabaseForumCategoryRow({
      id: 12,
      slug: "cryptic-clues",
      language_code: "SL",
      name_en: "Cryptic Clues",
      name_sl: "Kriptični namigi",
      description_en: "Clue wordplay.",
      description_sl: "Besedne igre.",
      sort_order: 8,
    });

    expect(cat).toEqual({
      id: 12,
      slug: "cryptic-clues",
      languageCode: "sl",
      nameEn: "Cryptic Clues",
      nameSl: "Kriptični namigi",
      descriptionEn: "Clue wordplay.",
      descriptionSl: "Besedne igre.",
      sortOrder: 8,
    });

    const fallbackLang = mapSupabaseForumCategoryRow({
      id: 13,
      slug: "general",
      language_code: null,
      name_en: "General",
      name_sl: "Splošno",
      description_en: "",
      description_sl: "",
      sort_order: 1,
    });
    expect(fallbackLang.languageCode).toBe("en");
  });

  it("validates and normalizes forum category payloads with language codes", () => {
    const valid = validateAndNormalizeForumCategoryPayload({
      slug: "",
      languageCode: "SL",
      nameEn: "Slovenian Puzzles",
      nameSl: "Slovenske uganke",
      descriptionEn: "Word puzzles in Slovenian.",
      descriptionSl: "Uganke v slovenščini.",
      sortOrder: 10,
    });
    expect(valid).toEqual({
      ok: true,
      value: {
        slug: "slovenian-puzzles",
        languageCode: "sl",
        nameEn: "Slovenian Puzzles",
        nameSl: "Slovenske uganke",
        descriptionEn: "Word puzzles in Slovenian.",
        descriptionSl: "Uganke v slovenščini.",
        sortOrder: 10,
      },
    });

    const badLang = validateAndNormalizeForumCategoryPayload({
      slug: "ok-slug",
      languageCode: "invalid!",
      nameEn: "Valid",
      nameSl: "Veljavno",
    });
    expect(badLang).toEqual({ ok: false, error: "invalid_language" });

    const badSlug = validateAndNormalizeForumCategoryPayload({
      slug: "!!!",
      languageCode: "en",
      nameEn: "###",
      nameSl: "Slovensko",
    });
    expect(badSlug).toEqual({ ok: false, error: "invalid_slug" });

    const unsafe = validateAndNormalizeForumCategoryPayload({
      slug: "safe",
      languageCode: "en",
      nameEn: "Safe",
      nameSl: "Varno",
      descriptionEn: "<script>alert(1)</script>",
    });
    expect(unsafe).toEqual({ ok: false, error: "unsafe_input" });
  });

  it("maps PostgreSQL forum_categories errors into expected API codes and statuses", () => {
    expect(mapPgForumCategoryError({ code: "23505" })).toEqual({
      error: "duplicate_slug",
      status: 409,
    });
    expect(
      mapPgForumCategoryError({
        code: "23503",
        message: "violates foreign key constraint on forum_topics",
      })
    ).toEqual({
      error: "in_use",
      status: 409,
    });
    expect(
      mapPgForumCategoryError({
        code: "23503",
        message: "fk_forum_categories_language_code",
      })
    ).toEqual({
      error: "invalid_language",
      status: 400,
    });
    expect(
      mapPgForumCategoryError({
        code: "23514",
        message: "Cannot delete the last forum category",
      })
    ).toEqual({
      error: "last_category",
      status: 409,
    });
  });
});
