import { beforeEach, describe, expect, it } from "vitest";
import {
  clearSecurityEventsForTests,
  getRecentSecurityEvents,
  recordSecurityEvent,
} from "./monitoring";
import {
  detectInjectionAttempt,
  getSafeRedirectTarget,
  hasActiveSearchFilters,
  isSafeAvatarSource,
  isSafeForumAttachmentUrl,
  isSafeForumImageUrl,
  isSafeHttpUrl,
  isValidForumAttachmentStoragePath,
  MAX_FORUM_CONTENT_LENGTH,
  MAX_FORUM_TITLE_LENGTH,
  MAX_GROUP_NAME_LENGTH,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_URL_LENGTH,
  MAX_WORD_LENGTH,
  safeJsonParse,
  sanitizePlainOutput,
  sanitizeTextInput,
  stripControlAndBidi,
  validateCategoryInput,
  validateDictionarySubmissionInput,
  validateEmailInput,
  validateForumCommentInput,
  validateForumTopicInput,
  validateGroupInput,
  validateLanguageInput,
  validateNicknameInput,
  validateRasterImageBuffer,
  validateSearchFiltersInput,
  validateSearchQueryInput,
} from "./validation";
import { wildcardToRegex } from "@/lib/search/engine";
import {
  getInitialDictionaryConfig,
  upsertLanguageInConfig,
} from "@/lib/config/dictionaryConfig";
import { upsertUserGroupInList } from "@/lib/dashboard/groups";
import {
  getInitialForumState,
  updateTopicMetadataInState,
  upsertForumCategoryInState,
} from "@/lib/forum/store";
import type { UserProfile } from "@/lib/types/domain";

const TEST_USER: UserProfile = {
  id: "u-sec-1",
  nickname: "crossword_admin",
  email: "admin@example.com",
  defaultLanguageCode: "en",
  planTier: "paid",
  dictionaryRole: "admin",
  forumRole: "admin",
  isSuperadmin: true,
};

beforeEach(() => {
  clearSecurityEventsForTests();
});

describe("text sanitization and injection detection", () => {
  it("strips control and bidi override characters while preserving crossword wildcards and Unicode letters", () => {
    const cleanedInline = stripControlAndBidi("w?rd*\u202E\u0007 čšž\nnext");
    expect(cleanedInline).toBe("w?rd* čšž next");

    const cleanedMultiline = sanitizeTextInput("line1\r\n\u2066line2\u0000", {
      multiline: true,
    });
    expect(cleanedMultiline).toBe("line1\nline2");

    const plainOut = sanitizePlainOutput(
      'Hello <script>alert(1)</script> javascript:void(0) w?rd*'
    );
    expect(plainOut).toBe("Hello alert(1) void(0) w?rd*");
  });

  it("detects script tags, dangerous protocols, data:text/html, and inline event handlers", () => {
    expect(detectInjectionAttempt("<script>alert(1)</script>")).toBe(
      "script_tag"
    );
    expect(detectInjectionAttempt("<svg onload=alert(1)>")).toBe("script_tag");
    expect(detectInjectionAttempt("javascript:alert(1)")).toBe(
      "unsafe_protocol"
    );
    expect(detectInjectionAttempt("vbscript:msgbox(1)")).toBe(
      "unsafe_protocol"
    );
    expect(detectInjectionAttempt("data:text/html,<p>x</p>")).toBe(
      "html_data_uri"
    );
    expect(detectInjectionAttempt('<img src=x onerror="alert(1)">')).toBe(
      "inline_event_handler"
    );
    expect(detectInjectionAttempt("s?r*n **bold** [link](https://example.com)")).toBeNull();
  });
});

describe("URL, avatar, and redirect safety", () => {
  it("validates HTTP(S) URLs and rejects unsafe schemes, credentials, whitespace, and excessive lengths", () => {
    expect(isSafeHttpUrl("https://example.com/path?q=1")).toBe(true);
    expect(isSafeHttpUrl("http://localhost:3000/forum")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>1</script>")).toBe(false);
    expect(isSafeHttpUrl("https://user:pass@example.com")).toBe(false);
    expect(isSafeHttpUrl("https://example.com/bad path")).toBe(false);
    expect(
      isSafeHttpUrl(`https://example.com/${"a".repeat(MAX_URL_LENGTH)}`)
    ).toBe(false);
  });

  it("validates avatar sources including safe local assets and raster base64, blocking SVG data URIs and path traversal", () => {
    expect(isSafeAvatarSource("/assets/aistudio/avatar.png")).toBe(true);
    expect(
      isSafeAvatarSource("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==")
    ).toBe(true);
    expect(isSafeAvatarSource("https://cdn.example.com/avatar.webp")).toBe(
      true
    );
    expect(
      isSafeAvatarSource(
        "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+"
      )
    ).toBe(false);
    expect(isSafeAvatarSource("/assets/../secret.png")).toBe(false);
    expect(isSafeAvatarSource("javascript:alert(1)")).toBe(false);
  });

  it("prevents open redirects across slashes, backslashes, encoded sequences, and protocol URLs", () => {
    expect(getSafeRedirectTarget("/search?q=word")).toBe("/search?q=word");
    expect(getSafeRedirectTarget("/forum/12")).toBe("/forum/12");
    expect(getSafeRedirectTarget("//evil.com")).toBe("/search");
    expect(getSafeRedirectTarget("/\\evil.com")).toBe("/search");
    expect(getSafeRedirectTarget("/%2f/evil.com")).toBe("/search");
    expect(getSafeRedirectTarget("%2f%2fevil.com")).toBe("/search");
    expect(getSafeRedirectTarget("%5cevil.com")).toBe("/search");
    expect(getSafeRedirectTarget("javascript:alert(1)")).toBe("/search");
    expect(getSafeRedirectTarget("https://evil.com")).toBe("/search");
    expect(getSafeRedirectTarget("/bad\u0000path")).toBe("/search");
  });
});

describe("prototype-safe storage JSON parsing", () => {
  it("strips __proto__, constructor, and prototype keys and handles malformed JSON while recording events", () => {
    const poisonedRaw =
      '{"ok":true,"__proto__":{"polluted":true},"nested":{"constructor":{"x":1},"prototype":{"y":2},"val":42}}';
    const parsed = safeJsonParse<{ ok: boolean; nested: { val: number } }>(
      poisonedRaw,
      "test-storage"
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.ok).toBe(true);
    expect(parsed?.nested.val).toBe(42);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(
      Object.prototype.hasOwnProperty.call(parsed, "__proto__")
    ).toBe(false);

    const eventsAfterPoison = getRecentSecurityEvents();
    expect(eventsAfterPoison.some((e) => e.type === "storage_tamper")).toBe(
      true
    );

    clearSecurityEventsForTests();
    expect(safeJsonParse("{not-valid-json", "test-storage")).toBeNull();
    expect(getRecentSecurityEvents()[0]?.type).toBe("storage_tamper");
  });
});

describe("search validation and ReDoS resistance", () => {
  it("enforces search query length, wildcard caps, and injection rejection", () => {
    expect(validateSearchQueryInput("  w?rd*  ")).toEqual({
      ok: true,
      value: "w?rd*",
    });
    expect(validateSearchQueryInput("   ")).toEqual({
      ok: false,
      errorCode: "empty_query",
    });
    expect(
      validateSearchQueryInput("   ", "search", { allowEmpty: true })
    ).toEqual({
      ok: true,
      value: "",
    });
    expect(
      hasActiveSearchFilters({ excludeTerms: [] })
    ).toBe(false);
    expect(
      hasActiveSearchFilters({ exactLength: 5, excludeTerms: [] })
    ).toBe(true);
    expect(
      validateSearchQueryInput("a".repeat(MAX_SEARCH_QUERY_LENGTH + 1))
    ).toEqual({
      ok: false,
      errorCode: "query_too_long",
    });
    expect(validateSearchQueryInput("?????????????")).toEqual({
      ok: false,
      errorCode: "too_many_wildcards",
    });
    expect(validateSearchQueryInput("<script>alert(1)</script>")).toEqual({
      ok: false,
      errorCode: "unsafe_input",
    });
  });

  it("validates advanced search filters and rejects negative/inverted bounds or unsafe excludes", () => {
    expect(
      validateSearchFiltersInput({
        exactLengthStr: "5",
        minFreqStr: "10",
        maxFreqStr: "100",
        excludeStr: "foo, bar",
      })
    ).toEqual({
      ok: true,
      value: {
        exactLength: 5,
        minFreq: 10,
        maxFreq: 100,
        excludeTerms: ["foo", "bar"],
      },
    });

    expect(
      validateSearchFiltersInput({
        exactLengthStr: "-1",
        minFreqStr: "",
        maxFreqStr: "",
        excludeStr: "",
      })
    ).toEqual({ ok: false, errorCode: "invalid_filters" });

    expect(
      validateSearchFiltersInput({
        exactLengthStr: "",
        minFreqStr: "200",
        maxFreqStr: "50",
        excludeStr: "",
      })
    ).toEqual({ ok: false, errorCode: "invalid_filters" });

    expect(
      validateSearchFiltersInput({
        exactLengthStr: "",
        minFreqStr: "",
        maxFreqStr: "",
        excludeStr: "javascript:alert(1)",
      })
    ).toEqual({ ok: false, errorCode: "unsafe_input" });
  });

  it("collapses repeated asterisks in wildcardToRegex to prevent ReDoS backtracking", () => {
    const start = Date.now();
    const rx = wildcardToRegex(`${"*".repeat(40)}z`);
    const matched = rx.test("a".repeat(2000));
    const elapsedMs = Date.now() - start;
    expect(matched).toBe(false);
    expect(rx.source).toBe("^.*z$");
    expect(elapsedMs).toBeLessThan(100);
  });
});

describe("domain input validators", () => {
  it("validates email and nickname inputs", () => {
    expect(validateEmailInput("user@example.com")).toEqual({
      ok: true,
      value: "user@example.com",
    });
    expect(validateEmailInput("bad-email")).toEqual({
      ok: false,
      errorCode: "invalid_email",
    });
    expect(validateEmailInput("<script>@example.com")).toEqual({
      ok: false,
      errorCode: "unsafe_input",
    });

    expect(validateNicknameInput("slovenian_čšž")).toEqual({
      ok: true,
      value: "slovenian_čšž",
    });
    expect(validateNicknameInput("ab")).toEqual({
      ok: false,
      errorCode: "nickname_min",
    });
    expect(validateNicknameInput("bad nick!")).toEqual({
      ok: false,
      errorCode: "nickname_invalid",
    });
  });

  it("validates dictionary submissions, forum topics/comments, groups, categories, and languages", () => {
    expect(
      validateDictionarySubmissionInput({
        word: "a".repeat(MAX_WORD_LENGTH + 1),
        meaning: "Valid meaning",
        languageCode: "en",
      })
    ).toEqual({ ok: false, errorCode: "too_long" });

    expect(
      validateDictionarySubmissionInput({
        word: "Word",
        meaning: "<iframe src='https://evil.com'></iframe>",
        languageCode: "en",
      })
    ).toEqual({ ok: false, errorCode: "unsafe_input" });

    expect(
      validateForumTopicInput({
        title: "a".repeat(MAX_FORUM_TITLE_LENGTH + 1),
        description: "Body",
      })
    ).toEqual({ ok: false, errorCode: "too_long" });

    expect(
      validateForumCommentInput("a".repeat(MAX_FORUM_CONTENT_LENGTH + 1))
    ).toEqual({ ok: false, errorCode: "too_long" });

    expect(
      validateForumCommentInput('<img src=x onerror="alert(1)">')
    ).toEqual({ ok: false, errorCode: "unsafe_input" });

    expect(
      validateGroupInput({
        name: "g".repeat(MAX_GROUP_NAME_LENGTH + 1),
        description: "desc",
      })
    ).toEqual({ ok: false, errorCode: "too_long" });

    expect(
      validateCategoryInput({
        slug: "test-cat",
        nameEn: "Name",
        nameSl: "Ime",
        descriptionEn: "<script>alert(1)</script>",
        descriptionSl: "Opis",
      })
    ).toEqual({ ok: false, errorCode: "unsafe_input" });

    expect(
      validateCategoryInput({
        slug: "test-cat",
        languageCode: "invalid!",
        nameEn: "Name",
        nameSl: "Ime",
        descriptionEn: "Desc",
        descriptionSl: "Opis",
      })
    ).toEqual({ ok: false, errorCode: "invalid_language" });

    expect(
      validateCategoryInput({
        slug: "test-cat",
        nameEn: "Name",
        nameSl: "Ime",
        descriptionEn: "Desc",
        descriptionSl: "Opis",
      })
    ).toEqual({
      ok: true,
      value: {
        slug: "test-cat",
        languageCode: "en",
        nameEn: "Name",
        nameSl: "Ime",
        descriptionEn: "Desc",
        descriptionSl: "Opis",
      },
    });

    expect(
      validateLanguageInput({
        code: "de",
        name: "German",
        nativeName: "Deutsch",
        freqMedThreshold: 100,
        freqHighThreshold: 50,
      })
    ).toEqual({ ok: false, errorCode: "invalid_thresholds" });
  });
});

describe("store-level validation enforcement", () => {
  it("blocks unsafe and oversized payloads in user groups, forum categories, topic metadata, and languages", () => {
    const groupRes = upsertUserGroupInList([], {
      name: "<script>alert(1)</script>",
      description: "Test",
      owner: TEST_USER,
      memberNicknames: ["member1"],
      availableMembers: [{ id: "m1", nickname: "member1" }],
    });
    expect(groupRes.error).toBe("unsafe_input");

    const forumState = getInitialForumState();
    const catRes = upsertForumCategoryInState(forumState, {
      slug: "safe-slug",
      nameEn: "Safe",
      nameSl: "Varno",
      descriptionEn: "javascript:alert(1)",
      descriptionSl: "Opis",
    });
    expect(catRes.error).toBe("unsafe_input");

    const firstTopic = forumState.topics[0];
    const topicRes = updateTopicMetadataInState(forumState, {
      topicId: firstTopic.id,
      actor: TEST_USER,
      title: "t".repeat(MAX_FORUM_TITLE_LENGTH + 5),
      description: "Valid description",
      categoryId: firstTopic.categoryId,
      visibility: "public",
    });
    expect(topicRes.error).toBe("too_long");

    const dictConfig = getInitialDictionaryConfig();
    const langRes = upsertLanguageInConfig(dictConfig, {
      code: "it",
      name: "<svg onload=alert(1)>",
      nativeName: "Italiano",
      isActive: true,
      freqMedThreshold: 50,
      freqHighThreshold: 150,
    });
    expect(langRes.error).toBe("unsafe_input");
  });
});

describe("security event monitoring buffer and deduplication", () => {
  it("deduplicates identical events within 2 seconds and caps ring buffer at 50 entries", () => {
    recordSecurityEvent({
      type: "injection_blocked",
      source: "unit-test",
      detail: "duplicate-event",
    });
    recordSecurityEvent({
      type: "injection_blocked",
      source: "unit-test",
      detail: "duplicate-event",
    });
    expect(getRecentSecurityEvents().length).toBe(1);

    for (let i = 0; i < 60; i += 1) {
      recordSecurityEvent({
        type: "invalid_input",
        source: "unit-test",
        detail: `unique-event-${i}`,
      });
    }
    const events = getRecentSecurityEvents();
    expect(events.length).toBe(50);
    expect(events[0]?.detail).toBe("unique-event-59");
  });
});

describe("forum image attachment validation and magic headers", () => {
  it("validates storage paths, attachment view URLs, raster data URLs, and binary signatures", () => {
    expect(
      isValidForumAttachmentStoragePath(
        "user-abc/12345678-1234-1234-1234-1234567890ab.png"
      )
    ).toBe(true);
    expect(isValidForumAttachmentStoragePath("../etc/passwd.png")).toBe(false);
    expect(
      isValidForumAttachmentStoragePath("user-abc/12345678-evil.svg")
    ).toBe(false);

    expect(
      isSafeForumAttachmentUrl(
        "/api/forum/attachments/view?path=user-abc/12345678-1234-1234-1234-1234567890ab.webp"
      )
    ).toBe(true);
    expect(
      isSafeForumAttachmentUrl(
        "/api/forum/attachments/view?path=../secret.png&extra=1"
      )
    ).toBe(false);

    expect(
      isSafeForumImageUrl(
        `data:image/png;base64,${"A".repeat(12000)}`
      )
    ).toBe(true);
    expect(
      isSafeForumImageUrl("data:image/svg+xml;base64,PHN2Zz4=")
    ).toBe(false);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(validateRasterImageBuffer(pngBytes, "image/png").ok).toBe(true);

    const disguisedHtml = new Uint8Array([0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74, 0x3e]);
    expect(validateRasterImageBuffer(disguisedHtml, "image/png")).toEqual({
      ok: false,
      reason: "invalid_type",
    });

    const largeInlineComment = `Here is a screenshot ![shot](data:image/webp;base64,${"A".repeat(15000)})`;
    expect(validateForumCommentInput(largeInlineComment).ok).toBe(true);

    const tooManyImages = Array.from(
      { length: 5 },
      (_, idx) => `![img${idx}](https://example.com/${idx}.png)`
    ).join(" ");
    expect(validateForumCommentInput(tooManyImages)).toEqual({
      ok: false,
      errorCode: "too_long",
    });
  });
});
