import { recordSecurityEvent } from "@/lib/security/monitoring";
import {
  isSafeForumImageUrl,
  isSafeHttpUrl,
  sanitizePlainOutput,
  stripControlAndBidi,
} from "@/lib/security/validation";

export { isSafeForumImageUrl, isSafeHttpUrl };

export type FormattedToken =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "bold_italic"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; label: string; url: string }
  | { type: "image"; alt: string; url: string }
  | { type: "mention"; username: string };

const TOKEN_REGEX =
  /(!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|(?<=^|\s)@([A-Za-z0-9_]+(?:[.-][A-Za-z0-9_]+)*))/g;

const INLINE_MARK_REGEX =
  /(\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;

export type InlineTextToken =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "bold_italic"; text: string };

export function tokenizeInlineTextMarks(input: string): InlineTextToken[] {
  const cleanInput = sanitizePlainOutput(input);
  const tokens: InlineTextToken[] = [];
  let lastIndex = 0;

  for (const match of cleanInput.matchAll(INLINE_MARK_REGEX)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      tokens.push({ type: "text", text: cleanInput.slice(lastIndex, index) });
    }
    if (match[2] !== undefined) {
      tokens.push({ type: "bold_italic", text: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ type: "bold", text: match[3] });
    } else if (match[4] !== undefined) {
      tokens.push({ type: "italic", text: match[4] });
    }
    lastIndex = index + match[0].length;
  }

  if (lastIndex < cleanInput.length) {
    tokens.push({ type: "text", text: cleanInput.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Parses lightweight inline formatting into structured React-safe tokens.
 * Rejects unsafe protocols (e.g. javascript:, data:) without emitting raw HTML.
 */
export function tokenizeSafeComment(input: string): FormattedToken[] {
  const cleanInput = stripControlAndBidi(input, { multiline: true });
  const tokens: FormattedToken[] = [];
  let lastIndex = 0;

  for (const match of cleanInput.matchAll(TOKEN_REGEX)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      tokens.push({
        type: "text",
        text: sanitizePlainOutput(cleanInput.slice(lastIndex, index)),
      });
    }

    if (match[2] !== undefined && match[3] !== undefined) {
      if (isSafeForumImageUrl(match[3])) {
        tokens.push({
          type: "image",
          alt: sanitizePlainOutput(match[2], 240),
          url: match[3].trim(),
        });
      } else {
        recordSecurityEvent({
          type: "unsafe_url",
          source: "forum-formatter",
          detail: "Blocked unsafe image URL during comment rendering",
        });
        tokens.push({
          type: "text",
          text: sanitizePlainOutput(match[0]),
        });
      }
    } else if (match[4] !== undefined && match[5] !== undefined) {
      if (isSafeHttpUrl(match[5])) {
        tokens.push({
          type: "link",
          label: sanitizePlainOutput(match[4], 500),
          url: match[5].trim(),
        });
      } else {
        recordSecurityEvent({
          type: "unsafe_url",
          source: "forum-formatter",
          detail: "Blocked unsafe link URL during comment rendering",
        });
        tokens.push({
          type: "text",
          text: sanitizePlainOutput(match[4]),
        });
      }
    } else if (match[6] !== undefined) {
      tokens.push({ type: "bold_italic", text: sanitizePlainOutput(match[6]) });
    } else if (match[7] !== undefined) {
      tokens.push({ type: "bold", text: sanitizePlainOutput(match[7]) });
    } else if (match[8] !== undefined) {
      tokens.push({ type: "italic", text: sanitizePlainOutput(match[8]) });
    } else if (match[9] !== undefined) {
      tokens.push({ type: "code", text: sanitizePlainOutput(match[9]) });
    } else if (match[10] !== undefined) {
      tokens.push({ type: "mention", username: sanitizePlainOutput(match[10], 40) });
    }

    lastIndex = index + match[0].length;
  }

  if (lastIndex < cleanInput.length) {
    tokens.push({
      type: "text",
      text: sanitizePlainOutput(cleanInput.slice(lastIndex)),
    });
  }

  return tokens;
}
