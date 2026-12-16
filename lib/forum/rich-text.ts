import type { JSONContent } from "@tiptap/core";
import {
  isSafeForumImageUrl,
  isSafeHttpUrl,
  tokenizeInlineTextMarks,
  tokenizeSafeComment,
} from "./format";

type MarkList = NonNullable<JSONContent["marks"]>;

function buildMarks(
  bold: boolean,
  italic: boolean,
  linkHref?: string | null
): MarkList | undefined {
  const marks: MarkList = [];
  if (bold) marks.push({ type: "bold" });
  if (italic) marks.push({ type: "italic" });
  if (linkHref && isSafeHttpUrl(linkHref)) {
    marks.push({
      type: "link",
      attrs: {
        href: linkHref.trim(),
        target: "_blank",
        rel: "noopener noreferrer",
      },
    });
  }
  return marks.length > 0 ? marks : undefined;
}

/**
 * Hydrates persisted safe-markdown comment text into a structured Tiptap JSON document.
 */
export function markdownToTiptapDoc(markdown: string): JSONContent {
  if (!markdown) {
    return {
      type: "doc",
      content: [{ type: "paragraph" }],
    };
  }

  const lines = markdown.split("\n");
  const paragraphs: JSONContent[] = lines.map((line) => {
    if (line === "") {
      return { type: "paragraph" };
    }

    const tokens = tokenizeSafeComment(line);
    const inlineNodes: JSONContent[] = [];

    for (const token of tokens) {
      switch (token.type) {
        case "text":
          if (token.text) {
            inlineNodes.push({ type: "text", text: token.text });
          }
          break;
        case "bold":
          if (token.text) {
            inlineNodes.push({
              type: "text",
              text: token.text,
              marks: buildMarks(true, false),
            });
          }
          break;
        case "italic":
          if (token.text) {
            inlineNodes.push({
              type: "text",
              text: token.text,
              marks: buildMarks(false, true),
            });
          }
          break;
        case "bold_italic":
          if (token.text) {
            inlineNodes.push({
              type: "text",
              text: token.text,
              marks: buildMarks(true, true),
            });
          }
          break;
        case "code":
          if (token.text) {
            inlineNodes.push({ type: "text", text: `\`${token.text}\`` });
          }
          break;
        case "link": {
          const innerMarks = tokenizeInlineTextMarks(token.label);
          for (const part of innerMarks) {
            if (!part.text) continue;
            const isBold = part.type === "bold" || part.type === "bold_italic";
            const isItalic =
              part.type === "italic" || part.type === "bold_italic";
            inlineNodes.push({
              type: "text",
              text: part.text,
              marks: buildMarks(isBold, isItalic, token.url),
            });
          }
          break;
        }
        case "image":
          inlineNodes.push({
            type: "image",
            attrs: {
              src: token.url,
              alt: token.alt || "image",
            },
          });
          break;
        case "mention":
          inlineNodes.push({
            type: "mention",
            attrs: {
              id: token.username,
              label: token.username,
            },
          });
          break;
      }
    }

    if (inlineNodes.length === 0) {
      return { type: "paragraph" };
    }

    return {
      type: "paragraph",
      content: inlineNodes,
    };
  });

  return {
    type: "doc",
    content: paragraphs.length > 0 ? paragraphs : [{ type: "paragraph" }],
  };
}

interface TextRun {
  text: string;
  bold: boolean;
  italic: boolean;
  href: string | null;
}

function getMarkSignature(marks?: JSONContent["marks"]): {
  bold: boolean;
  italic: boolean;
  href: string | null;
} {
  let bold = false;
  let italic = false;
  let href: string | null = null;

  if (!marks) {
    return { bold, italic, href };
  }

  for (const mark of marks) {
    if (mark.type === "bold") bold = true;
    else if (mark.type === "italic") italic = true;
    else if (mark.type === "link") {
      const candidate =
        typeof mark.attrs?.href === "string" ? mark.attrs.href.trim() : "";
      if (isSafeHttpUrl(candidate)) {
        href = candidate;
      }
    }
  }

  return { bold, italic, href };
}

function formatEmphasis(text: string, bold: boolean, italic: boolean): string {
  if (!text) return "";
  if (!bold && !italic) return text;

  const leading = text.match(/^\s*/)?.[0] ?? "";
  const trailing = text.match(/\s*$/)?.[0] ?? "";
  const core = text.slice(leading.length, text.length - trailing.length);
  if (!core) return text;

  const wrapper = bold && italic ? "***" : bold ? "**" : "*";
  return `${leading}${wrapper}${core}${wrapper}${trailing}`;
}

function flushTextBuffer(runs: TextRun[]): string {
  if (runs.length === 0) return "";

  // Merge adjacent runs with identical mark signatures so **word** never splits into **wo****rd**
  const merged: TextRun[] = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.bold === run.bold &&
      prev.italic === run.italic &&
      prev.href === run.href
    ) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }

  // Group contiguous runs sharing the same non-null link href into a single [label](url)
  let output = "";
  let idx = 0;
  while (idx < merged.length) {
    const current = merged[idx];
    if (!current.href) {
      output += formatEmphasis(current.text, current.bold, current.italic);
      idx += 1;
      continue;
    }

    const href = current.href;
    let inner = "";
    while (idx < merged.length && merged[idx].href === href) {
      const seg = merged[idx];
      inner += formatEmphasis(seg.text, seg.bold, seg.italic);
      idx += 1;
    }

    const safeLabel = inner.replace(/[\[\]\r\n]/g, (ch) =>
      ch === "[" ? "(" : ch === "]" ? ")" : " "
    );
    if (safeLabel.trim()) {
      output += `[${safeLabel}](${href})`;
    } else {
      output += safeLabel;
    }
  }

  return output;
}

function serializeParagraphContent(nodes?: JSONContent[]): string {
  if (!nodes || nodes.length === 0) return "";

  let out = "";
  let pendingRuns: TextRun[] = [];

  const flushPending = () => {
    if (pendingRuns.length > 0) {
      out += flushTextBuffer(pendingRuns);
      pendingRuns = [];
    }
  };

  for (const node of nodes) {
    if (node.type === "text" && typeof node.text === "string") {
      const sig = getMarkSignature(node.marks);
      pendingRuns.push({ text: node.text, ...sig });
    } else if (node.type === "hardBreak") {
      flushPending();
      out += "\n";
    } else if (node.type === "image") {
      flushPending();
      const src =
        typeof node.attrs?.src === "string" ? node.attrs.src.trim() : "";
      if (isSafeForumImageUrl(src)) {
        const rawAlt =
          typeof node.attrs?.alt === "string" ? node.attrs.alt : "image";
        const safeAlt =
          rawAlt.replace(/[\[\]\r\n]/g, " ").trim() || "image";
        out += `![${safeAlt}](${src})`;
      }
    } else if (node.type === "mention") {
      flushPending();
      const rawName = String(
        node.attrs?.id ?? node.attrs?.label ?? ""
      ).trim();
      if (rawName) {
        if (out.length > 0 && !/\s$/.test(out)) {
          out += " ";
        }
        out += `@${rawName}`;
      }
    }
  }

  flushPending();
  return out;
}

/**
 * Serializes a Tiptap JSON document back into safe lightweight markdown compatible with
 * SafeFormattedText, search indexing, and stored ForumPost.content strings.
 */
export function tiptapDocToMarkdown(doc: JSONContent | null | undefined): string {
  if (!doc || !Array.isArray(doc.content)) return "";

  const lines: string[] = [];
  for (const block of doc.content) {
    if (block.type === "paragraph") {
      lines.push(serializeParagraphContent(block.content));
    } else if (block.type === "image") {
      const src =
        typeof block.attrs?.src === "string" ? block.attrs.src.trim() : "";
      if (isSafeForumImageUrl(src)) {
        const rawAlt =
          typeof block.attrs?.alt === "string" ? block.attrs.alt : "image";
        const safeAlt =
          rawAlt.replace(/[\[\]\r\n]/g, " ").trim() || "image";
        lines.push(`![${safeAlt}](${src})`);
      }
    } else if (Array.isArray(block.content)) {
      lines.push(serializeParagraphContent(block.content));
    }
  }

  return lines.join("\n");
}

export function isRichCommentEmpty(markdown: string): boolean {
  return markdown.trim().length === 0;
}
