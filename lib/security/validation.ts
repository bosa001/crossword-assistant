import { recordSecurityEvent } from "./monitoring";

export const MAX_EMAIL_LENGTH = 254;
export const MAX_PASSWORD_LENGTH = 128;
export const MIN_NICKNAME_LENGTH = 3;
export const MAX_NICKNAME_LENGTH = 32;
export const MAX_SEARCH_QUERY_LENGTH = 120;
export const MAX_WILDCARD_COUNT = 12;
export const MAX_EXCLUDE_INPUT_LENGTH = 200;
export const MAX_EXCLUDE_TERMS = 20;
export const MAX_WORD_LENGTH = 80;
export const MAX_MEANING_LENGTH = 600;
export const MAX_FORUM_TITLE_LENGTH = 160;
export const MAX_FORUM_CONTENT_LENGTH = 8000;
export const MAX_GROUP_NAME_LENGTH = 80;
export const MAX_GROUP_DESC_LENGTH = 240;
export const MAX_CATEGORY_NAME_LENGTH = 80;
export const MAX_CATEGORY_DESC_LENGTH = 240;
export const MAX_CATEGORY_SLUG_LENGTH = 64;
export const MAX_LANG_NAME_LENGTH = 64;
export const MAX_URL_LENGTH = 2048;
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const MAX_AVATAR_DATA_URL_LENGTH = 7_500_000;
export const MAX_FORUM_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_FORUM_IMAGE_DATA_URL_LENGTH = 800_000;
export const MAX_FORUM_IMAGES_PER_POST = 4;

const CONTROL_AND_BIDI_INLINE_REGEX =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const CONTROL_AND_BIDI_MULTILINE_REGEX =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

const EMAIL_REGEX =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const NICKNAME_REGEX = /^[\p{L}\p{N}_.-]{3,32}$/u;
const LANGUAGE_CODE_REGEX = /^[a-z0-9-]{2,8}$/;
const RASTER_DATA_URL_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+=*$/i;
const FORUM_ATTACHMENT_STORAGE_PATH_REGEX =
  /^[A-Za-z0-9_-]{3,64}\/[0-9a-fA-F-]{8,64}\.(png|jpg|jpeg|webp|gif)$/;

const INJECTION_PATTERNS: Array<{ reason: string; regex: RegExp }> = [
  {
    reason: "script_tag",
    regex: /<\s*\/?\s*(script|iframe|object|embed|svg|math|meta|base)\b/i,
  },
  {
    reason: "unsafe_protocol",
    regex: /\b(?:javascript|vbscript)\s*:/i,
  },
  {
    reason: "html_data_uri",
    regex: /\bdata\s*:\s*text\/html\b/i,
  },
  {
    reason: "inline_event_handler",
    regex:
      /<[a-z][^>]*\bon[a-z]{2,}\s*=|\bon(?:error|load|click|mouseover|mouseenter|focus|blur|input|change|submit|keydown|keyup)\s*=/i,
  },
];

export type ValidationResult<T, E extends string = string> =
  | { ok: true; value: T }
  | { ok: false; errorCode: E };

export function stripControlAndBidi(
  raw: string,
  options: { multiline?: boolean } = {}
): string {
  const normalized = raw.normalize("NFC");
  if (options.multiline) {
    return normalized
      .replace(/\r\n?/g, "\n")
      .replace(CONTROL_AND_BIDI_MULTILINE_REGEX, "");
  }
  return normalized
    .replace(/[\r\n\t]+/g, " ")
    .replace(CONTROL_AND_BIDI_INLINE_REGEX, "");
}

export function sanitizeTextInput(
  raw: string,
  options: { maxLength?: number; multiline?: boolean; trim?: boolean } = {}
): string {
  const { maxLength, multiline = false, trim = true } = options;
  let cleaned = stripControlAndBidi(raw, { multiline });
  if (trim) cleaned = cleaned.trim();
  if (maxLength !== undefined && cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength);
  }
  return cleaned;
}

/**
 * Sanitizes untrusted strings before rendering as plain text in UI elements.
 * Strips control/bidi overrides and raw HTML tag-like fragments while preserving
 * regular punctuation and crossword wildcards (`?`, `*`).
 */
export function sanitizePlainOutput(raw: string, maxLength?: number): string {
  let cleaned = stripControlAndBidi(String(raw ?? ""), { multiline: true });
  cleaned = cleaned
    .replace(/<\/?[a-zA-Z!/?][^>]*>/g, "")
    .replace(/\b(?:javascript|vbscript)\s*:/gi, "")
    .replace(/\bdata\s*:\s*text\/html\b/gi, "");
  if (maxLength !== undefined && cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength);
  }
  return cleaned;
}

export function detectInjectionAttempt(raw: string): string | null {
  const normalized = stripControlAndBidi(raw, { multiline: true });
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.regex.test(normalized)) {
      return pattern.reason;
    }
  }
  return null;
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  const cleaned = rawUrl.trim();
  if (!cleaned || cleaned.length > MAX_URL_LENGTH) return false;
  if (/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\s]/.test(cleaned)) {
    return false;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    if (parsed.username !== "" || parsed.password !== "") {
      return false;
    }
    if (!parsed.hostname || parsed.hostname.length > 253) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isSafeAvatarSource(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  const cleaned = rawUrl.trim();
  if (!cleaned) return false;
  if (cleaned.startsWith("/assets/") && !cleaned.includes("..") && !cleaned.includes("\\")) {
    return cleaned.length <= MAX_URL_LENGTH;
  }
  if (cleaned.startsWith("data:")) {
    return (
      cleaned.length <= MAX_AVATAR_DATA_URL_LENGTH &&
      RASTER_DATA_URL_REGEX.test(cleaned)
    );
  }
  return isSafeHttpUrl(cleaned);
}

export function isValidForumAttachmentStoragePath(rawPath: string): boolean {
  const cleaned = rawPath.trim();
  if (!cleaned || cleaned.includes("..") || cleaned.includes("\\")) {
    return false;
  }
  return FORUM_ATTACHMENT_STORAGE_PATH_REGEX.test(cleaned);
}

export function isSafeForumAttachmentUrl(rawUrl: string): boolean {
  const cleaned = rawUrl.trim();
  if (
    !cleaned ||
    cleaned.length > MAX_URL_LENGTH ||
    /[\u0000-\u001F\u007F-\u009F\s\\]/.test(cleaned)
  ) {
    return false;
  }
  if (!cleaned.startsWith("/api/forum/attachments/view?")) {
    return false;
  }
  try {
    const parsed = new URL(cleaned, "http://localhost");
    if (parsed.pathname !== "/api/forum/attachments/view") return false;
    const keys = Array.from(parsed.searchParams.keys());
    if (keys.length !== 1 || keys[0] !== "path") return false;
    const storagePath = parsed.searchParams.get("path") ?? "";
    return isValidForumAttachmentStoragePath(storagePath);
  } catch {
    return false;
  }
}

export function isSafeForumImageDataUrl(rawUrl: string): boolean {
  const cleaned = rawUrl.trim();
  if (!cleaned || cleaned.length > MAX_FORUM_IMAGE_DATA_URL_LENGTH) {
    return false;
  }
  return RASTER_DATA_URL_REGEX.test(cleaned);
}

export function isSafeForumImageUrl(rawUrl: string): boolean {
  const cleaned = rawUrl.trim();
  if (!cleaned) return false;
  if (cleaned.startsWith("/api/forum/attachments/view?")) {
    return isSafeForumAttachmentUrl(cleaned);
  }
  if (cleaned.startsWith("data:")) {
    return isSafeForumImageDataUrl(cleaned);
  }
  return isSafeHttpUrl(cleaned);
}

const ALLOWED_RASTER_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

function hasValidRasterHeader(bytes: Uint8Array, mime: string): boolean {
  if (mime === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === "image/jpeg") {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  if (mime === "image/gif") {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38
    );
  }
  if (mime === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export function validateRasterImageBuffer(
  bytes: Uint8Array,
  rawMime: string,
  source = "forum-image-upload"
):
  | { ok: true; mime: "image/png" | "image/jpeg" | "image/webp" | "image/gif" }
  | { ok: false; reason: "invalid_type" | "too_large" } {
  const lowered = rawMime.trim().toLowerCase();
  const mime = lowered === "image/jpg" ? "image/jpeg" : lowered;
  if (!ALLOWED_RASTER_MIMES.has(mime)) {
    recordSecurityEvent({
      type: "invalid_upload",
      source,
      detail: `Rejected MIME type: ${mime || "empty"}`,
    });
    return { ok: false, reason: "invalid_type" };
  }
  if (bytes.length <= 0 || bytes.length > MAX_FORUM_IMAGE_BYTES) {
    recordSecurityEvent({
      type: "invalid_upload",
      source,
      detail: `Rejected file size: ${bytes.length}`,
    });
    return { ok: false, reason: "too_large" };
  }
  if (!hasValidRasterHeader(bytes, mime)) {
    recordSecurityEvent({
      type: "invalid_upload",
      source,
      detail: `Magic header mismatch for ${mime}`,
    });
    return { ok: false, reason: "invalid_type" };
  }
  return {
    ok: true,
    mime: mime as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
  };
}

export async function validateRasterImageFile(
  file: File
): Promise<{ ok: true } | { ok: false; reason: "invalid_type" | "too_large" }> {
  const lowered = file.type.toLowerCase();
  const mime = lowered === "image/jpg" ? "image/jpeg" : lowered;
  if (!ALLOWED_RASTER_MIMES.has(mime)) {
    recordSecurityEvent({
      type: "invalid_upload",
      source: "avatar-upload",
      detail: `Rejected MIME type: ${mime || "empty"}`,
    });
    return { ok: false, reason: "invalid_type" };
  }
  if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
    recordSecurityEvent({
      type: "invalid_upload",
      source: "avatar-upload",
      detail: `Rejected file size: ${file.size}`,
    });
    return { ok: false, reason: "too_large" };
  }
  try {
    const headerSlice = await file.slice(0, 12).arrayBuffer();
    const bytes = new Uint8Array(headerSlice);
    if (!hasValidRasterHeader(bytes, mime)) {
      recordSecurityEvent({
        type: "invalid_upload",
        source: "avatar-upload",
        detail: `Magic header mismatch for ${mime}`,
      });
      return { ok: false, reason: "invalid_type" };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "invalid_type" };
  }
}

export function getSafeRedirectTarget(
  rawNext: string | null,
  fallback = "/search"
): string {
  if (!rawNext) return fallback;
  const trimmed = rawNext.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return fallback;

  if (CONTROL_AND_BIDI_INLINE_REGEX.test(trimmed)) {
    recordSecurityEvent({
      type: "unsafe_redirect",
      source: "auth-redirect",
      detail: "Blocked control characters in redirect target",
    });
    return fallback;
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    recordSecurityEvent({
      type: "unsafe_redirect",
      source: "auth-redirect",
      detail: "Blocked malformed percent-encoding in redirect target",
    });
    return fallback;
  }

  const unsafeChecks =
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    decoded.startsWith("//") ||
    decoded.startsWith("/\\") ||
    decoded.includes("\\") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded);

  if (unsafeChecks) {
    recordSecurityEvent({
      type: "unsafe_redirect",
      source: "auth-redirect",
      detail: `Blocked unsafe redirect: ${trimmed.slice(0, 80)}`,
    });
    return fallback;
  }

  return trimmed;
}

const POISONED_JSON_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function safeJsonParse<T>(raw: string, source = "storage"): T | null {
  if (!raw) return null;
  if (
    raw.includes('"__proto__"') ||
    raw.includes('"constructor"') ||
    raw.includes('"prototype"')
  ) {
    recordSecurityEvent({
      type: "storage_tamper",
      source,
      detail: "Stripped suspicious prototype key during storage parse",
    });
  }
  try {
    return JSON.parse(raw, (key, value) => {
      if (POISONED_JSON_KEYS.has(key)) return undefined;
      return value;
    }) as T;
  } catch {
    recordSecurityEvent({
      type: "storage_tamper",
      source,
      detail: "Malformed JSON payload detected in storage",
    });
    return null;
  }
}

export function validateEmailInput(
  rawEmail: string,
  source = "auth"
): ValidationResult<string, "invalid_email" | "unsafe_input"> {
  const cleaned = sanitizeTextInput(rawEmail, { maxLength: MAX_EMAIL_LENGTH });
  const injection = detectInjectionAttempt(cleaned);
  if (injection) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `Email rejected (${injection})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  if (!cleaned || cleaned.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(cleaned)) {
    return { ok: false, errorCode: "invalid_email" };
  }
  return { ok: true, value: cleaned };
}

export function validateNicknameInput(
  rawNickname: string,
  source = "auth"
): ValidationResult<string, "nickname_min" | "nickname_invalid" | "unsafe_input"> {
  const cleaned = sanitizeTextInput(rawNickname, { maxLength: MAX_NICKNAME_LENGTH + 8 });
  const injection = detectInjectionAttempt(cleaned);
  if (injection) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `Nickname rejected (${injection})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  if (cleaned.length < MIN_NICKNAME_LENGTH) {
    return { ok: false, errorCode: "nickname_min" };
  }
  if (cleaned.length > MAX_NICKNAME_LENGTH || !NICKNAME_REGEX.test(cleaned)) {
    return { ok: false, errorCode: "nickname_invalid" };
  }
  return { ok: true, value: cleaned };
}

export function isPasswordStrong(pw: string): boolean {
  if (typeof pw !== "string") return false;
  if (pw.length < 8 || pw.length > MAX_PASSWORD_LENGTH) return false;
  if (/[\u0000-\u001F\u007F]/.test(pw)) return false;
  return /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[^a-zA-Z]/.test(pw);
}

export function validateLoginIdentifierInput(
  rawIdentifier: string,
  source = "login"
): ValidationResult<string, "required_identifier" | "invalid_identifier" | "unsafe_input"> {
  const cleaned = sanitizeTextInput(rawIdentifier, { maxLength: MAX_EMAIL_LENGTH });
  const injection = detectInjectionAttempt(cleaned);
  if (injection) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `Login identifier rejected (${injection})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  if (!cleaned) {
    return { ok: false, errorCode: "required_identifier" };
  }
  if (cleaned.includes("@")) {
    if (cleaned.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(cleaned)) {
      return { ok: false, errorCode: "invalid_identifier" };
    }
    return { ok: true, value: cleaned };
  }
  if (
    cleaned.length < MIN_NICKNAME_LENGTH ||
    cleaned.length > MAX_NICKNAME_LENGTH ||
    !NICKNAME_REGEX.test(cleaned)
  ) {
    return { ok: false, errorCode: "invalid_identifier" };
  }
  return { ok: true, value: cleaned };
}

export function validateSearchQueryInput(
  rawQuery: string,
  source = "search",
  options: { allowEmpty?: boolean } = {}
): ValidationResult<
  string,
  "empty_query" | "query_too_long" | "too_many_wildcards" | "unsafe_input"
> {
  const cleaned = sanitizeTextInput(rawQuery, { maxLength: MAX_SEARCH_QUERY_LENGTH + 20 });
  const isDegenerateCombined =
    cleaned.includes("&") &&
    cleaned.split("&").every((part) => part.trim().length === 0);
  if (!cleaned || isDegenerateCombined) {
    return options.allowEmpty
      ? { ok: true, value: "" }
      : { ok: false, errorCode: "empty_query" };
  }
  const injection = detectInjectionAttempt(cleaned);
  if (injection) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `Search query rejected (${injection})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  if (cleaned.length > MAX_SEARCH_QUERY_LENGTH) {
    recordSecurityEvent({
      type: "invalid_input",
      source,
      detail: `Search query exceeded ${MAX_SEARCH_QUERY_LENGTH} chars`,
    });
    return { ok: false, errorCode: "query_too_long" };
  }
  const wildcardMatches = cleaned.match(/[?*]/g);
  if (wildcardMatches && wildcardMatches.length > MAX_WILDCARD_COUNT) {
    recordSecurityEvent({
      type: "invalid_input",
      source,
      detail: `Wildcard count exceeded ${MAX_WILDCARD_COUNT}`,
    });
    return { ok: false, errorCode: "too_many_wildcards" };
  }
  return { ok: true, value: cleaned };
}

export interface ValidatedSearchFilters {
  exactLength?: number;
  minFreq?: number;
  maxFreq?: number;
  excludeTerms: string[];
}

export function hasActiveSearchFilters(filters: ValidatedSearchFilters): boolean {
  return Boolean(
    (filters.exactLength !== undefined && filters.exactLength > 0) ||
      filters.minFreq !== undefined ||
      filters.maxFreq !== undefined ||
      filters.excludeTerms.length > 0
  );
}

export function validateSearchFiltersInput(
  input: {
    exactLengthStr: string;
    minFreqStr: string;
    maxFreqStr: string;
    excludeStr: string;
  },
  source = "search-filters"
): ValidationResult<ValidatedSearchFilters, "invalid_filters" | "unsafe_input"> {
  const parseOptionalInt = (
    raw: string,
    min: number,
    max: number
  ): number | undefined | null => {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n < min || n > max) return null;
    return n;
  };

  const exactLength = parseOptionalInt(input.exactLengthStr, 0, 40);
  const minFreq = parseOptionalInt(input.minFreqStr, 0, 1_000_000);
  const maxFreq = parseOptionalInt(input.maxFreqStr, 0, 1_000_000);

  if (exactLength === null || minFreq === null || maxFreq === null) {
    return { ok: false, errorCode: "invalid_filters" };
  }
  if (minFreq !== undefined && maxFreq !== undefined && minFreq > maxFreq) {
    return { ok: false, errorCode: "invalid_filters" };
  }

  const cleanExclude = sanitizeTextInput(input.excludeStr, {
    maxLength: MAX_EXCLUDE_INPUT_LENGTH + 20,
  });
  const injection = detectInjectionAttempt(cleanExclude);
  if (injection) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `Exclude filter rejected (${injection})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  if (cleanExclude.length > MAX_EXCLUDE_INPUT_LENGTH) {
    return { ok: false, errorCode: "invalid_filters" };
  }

  const excludeTerms = cleanExclude
    .split(",")
    .map((s) => sanitizeTextInput(s, { maxLength: 40 }))
    .filter(Boolean)
    .slice(0, MAX_EXCLUDE_TERMS);

  return {
    ok: true,
    value: {
      exactLength: exactLength && exactLength > 0 ? exactLength : undefined,
      minFreq,
      maxFreq,
      excludeTerms,
    },
  };
}

export function validateDictionarySubmissionInput(
  input: { word: string; meaning: string; languageCode: string },
  source = "dictionary-submission"
): ValidationResult<
  { word: string; meaning: string; languageCode: string },
  "required" | "too_long" | "unsafe_input" | "invalid_language"
> {
  const word = sanitizeTextInput(input.word);
  const meaning = sanitizeTextInput(input.meaning, { multiline: true });
  const languageCode = sanitizeTextInput(input.languageCode).toLowerCase();

  if (!word || !meaning) {
    return { ok: false, errorCode: "required" };
  }
  if (!LANGUAGE_CODE_REGEX.test(languageCode)) {
    return { ok: false, errorCode: "invalid_language" };
  }
  const wordInj = detectInjectionAttempt(word);
  const meaningInj = detectInjectionAttempt(meaning);
  if (wordInj || meaningInj) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `Dictionary entry rejected (${wordInj || meaningInj})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  if (word.length > MAX_WORD_LENGTH || meaning.length > MAX_MEANING_LENGTH) {
    return { ok: false, errorCode: "too_long" };
  }
  return { ok: true, value: { word, meaning, languageCode } };
}

const FORUM_IMAGE_MARKDOWN_REGEX = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

export function countForumMarkdownImages(content: string): number {
  return (content.match(FORUM_IMAGE_MARKDOWN_REGEX) ?? []).length;
}

function measureForumMarkdownTextLength(
  content: string
): { ok: true; length: number } | { ok: false; reason: "too_long" | "unsafe_input" } {
  let imageCount = 0;
  let invalidReason: "too_long" | "unsafe_input" | null = null;
  const normalized = content.replace(
    FORUM_IMAGE_MARKDOWN_REGEX,
    (full, alt: string, url: string) => {
      imageCount += 1;
      const trimmedUrl = url.trim();
      if (trimmedUrl.startsWith("data:")) {
        if (!isSafeForumImageDataUrl(trimmedUrl)) {
          invalidReason ??= RASTER_DATA_URL_REGEX.test(trimmedUrl)
            ? "too_long"
            : "unsafe_input";
          return full;
        }
        return `![${alt}](inline-raster-image)`;
      }
      return full;
    }
  );

  if (invalidReason) {
    return { ok: false, reason: invalidReason };
  }
  if (imageCount > MAX_FORUM_IMAGES_PER_POST) {
    return { ok: false, reason: "too_long" };
  }

  return { ok: true, length: normalized.length };
}

export function validateForumTopicInput(
  input: { title: string; description: string },
  source = "forum-topic"
): ValidationResult<
  { title: string; description: string },
  "required" | "too_long" | "unsafe_input"
> {
  const title = sanitizeTextInput(input.title);
  const description = sanitizeTextInput(input.description, { multiline: true });

  if (!title || !description) {
    return { ok: false, errorCode: "required" };
  }
  const titleInj = detectInjectionAttempt(title);
  const descInj = detectInjectionAttempt(description);
  if (titleInj || descInj) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `Forum topic rejected (${titleInj || descInj})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  const measuredDesc = measureForumMarkdownTextLength(description);
  if (!measuredDesc.ok) {
    return { ok: false, errorCode: measuredDesc.reason };
  }
  if (
    title.length > MAX_FORUM_TITLE_LENGTH ||
    measuredDesc.length > MAX_FORUM_CONTENT_LENGTH
  ) {
    return { ok: false, errorCode: "too_long" };
  }
  return { ok: true, value: { title, description } };
}

export function validateForumCommentInput(
  rawContent: string,
  source = "forum-comment"
): ValidationResult<string, "required" | "too_long" | "unsafe_input"> {
  const content = sanitizeTextInput(rawContent, { multiline: true });
  if (!content) {
    return { ok: false, errorCode: "required" };
  }
  const inj = detectInjectionAttempt(content);
  if (inj) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `Forum comment rejected (${inj})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  const measured = measureForumMarkdownTextLength(content);
  if (!measured.ok) {
    return { ok: false, errorCode: measured.reason };
  }
  if (measured.length > MAX_FORUM_CONTENT_LENGTH) {
    return { ok: false, errorCode: "too_long" };
  }
  return { ok: true, value: content };
}

export function validateGroupInput(
  input: { name: string; description: string },
  source = "user-group"
): ValidationResult<
  { name: string; description: string },
  "required" | "too_long" | "unsafe_input"
> {
  const name = sanitizeTextInput(input.name);
  const description = sanitizeTextInput(input.description);
  if (!name) {
    return { ok: false, errorCode: "required" };
  }
  const nameInj = detectInjectionAttempt(name);
  const descInj = detectInjectionAttempt(description);
  if (nameInj || descInj) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `User group rejected (${nameInj || descInj})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  if (
    name.length > MAX_GROUP_NAME_LENGTH ||
    description.length > MAX_GROUP_DESC_LENGTH
  ) {
    return { ok: false, errorCode: "too_long" };
  }
  return { ok: true, value: { name, description } };
}

export function validateCategoryInput(
  input: {
    slug: string;
    languageCode?: string;
    nameEn: string;
    nameSl: string;
    descriptionEn: string;
    descriptionSl: string;
  },
  source = "forum-category"
): ValidationResult<
  {
    slug: string;
    languageCode: string;
    nameEn: string;
    nameSl: string;
    descriptionEn: string;
    descriptionSl: string;
  },
  "required" | "too_long" | "unsafe_input" | "invalid_language"
> {
  const slug = sanitizeTextInput(input.slug, {
    maxLength: MAX_CATEGORY_SLUG_LENGTH + 16,
  });
  const hasExplicitLang = input.languageCode !== undefined;
  const languageCode = hasExplicitLang
    ? sanitizeTextInput(input.languageCode ?? "").toLowerCase()
    : "en";
  const nameEn = sanitizeTextInput(input.nameEn);
  const nameSl = sanitizeTextInput(input.nameSl);
  const descriptionEn = sanitizeTextInput(input.descriptionEn);
  const descriptionSl = sanitizeTextInput(input.descriptionSl);

  const fields = [slug, languageCode, nameEn, nameSl, descriptionEn, descriptionSl];
  for (const field of fields) {
    const inj = detectInjectionAttempt(field);
    if (inj) {
      recordSecurityEvent({
        type: "injection_blocked",
        source,
        detail: `Forum category rejected (${inj})`,
      });
      return { ok: false, errorCode: "unsafe_input" };
    }
  }
  if (hasExplicitLang && !LANGUAGE_CODE_REGEX.test(languageCode)) {
    return { ok: false, errorCode: "invalid_language" };
  }
  if (!nameEn || !nameSl) {
    return { ok: false, errorCode: "required" };
  }
  if (
    slug.length > MAX_CATEGORY_SLUG_LENGTH ||
    nameEn.length > MAX_CATEGORY_NAME_LENGTH ||
    nameSl.length > MAX_CATEGORY_NAME_LENGTH ||
    descriptionEn.length > MAX_CATEGORY_DESC_LENGTH ||
    descriptionSl.length > MAX_CATEGORY_DESC_LENGTH
  ) {
    return { ok: false, errorCode: "too_long" };
  }
  return {
    ok: true,
    value: { slug, languageCode, nameEn, nameSl, descriptionEn, descriptionSl },
  };
}

export function validateLanguageInput(
  input: {
    code: string;
    name: string;
    nativeName: string;
    freqMedThreshold: number;
    freqHighThreshold: number;
    fuzzyThreshold?: number;
  },
  source = "dictionary-language"
): ValidationResult<
  {
    code: string;
    name: string;
    nativeName: string;
    freqMedThreshold: number;
    freqHighThreshold: number;
    fuzzyThreshold: number;
  },
  | "required"
  | "too_long"
  | "unsafe_input"
  | "invalid_thresholds"
  | "invalid_fuzzy_threshold"
> {
  const code = sanitizeTextInput(input.code).toLowerCase();
  const name = sanitizeTextInput(input.name);
  const nativeName = sanitizeTextInput(input.nativeName) || name;

  const inj =
    detectInjectionAttempt(code) ||
    detectInjectionAttempt(name) ||
    detectInjectionAttempt(nativeName);
  if (inj) {
    recordSecurityEvent({
      type: "injection_blocked",
      source,
      detail: `Language config rejected (${inj})`,
    });
    return { ok: false, errorCode: "unsafe_input" };
  }
  if (!name) {
    return { ok: false, errorCode: "required" };
  }
  if (
    name.length > MAX_LANG_NAME_LENGTH ||
    nativeName.length > MAX_LANG_NAME_LENGTH
  ) {
    return { ok: false, errorCode: "too_long" };
  }

  const med = Math.round(Number(input.freqMedThreshold));
  const high = Math.round(Number(input.freqHighThreshold));
  if (
    !Number.isFinite(med) ||
    !Number.isFinite(high) ||
    med < 1 ||
    med > 1_000_000 ||
    high > 1_000_000 ||
    high <= med
  ) {
    return { ok: false, errorCode: "invalid_thresholds" };
  }

  const rawFuzzy =
    input.fuzzyThreshold === undefined ? 25 : Number(input.fuzzyThreshold);
  const fuzzy = Math.round(rawFuzzy);
  if (!Number.isFinite(rawFuzzy) || fuzzy < 1 || fuzzy > 100) {
    return { ok: false, errorCode: "invalid_fuzzy_threshold" };
  }

  return {
    ok: true,
    value: {
      code,
      name,
      nativeName,
      freqMedThreshold: med,
      freqHighThreshold: high,
      fuzzyThreshold: fuzzy,
    },
  };
}
