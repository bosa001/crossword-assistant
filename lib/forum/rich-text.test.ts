import { describe, expect, it } from "vitest";
import { tokenizeSafeComment } from "./format";
import {
  isRichCommentEmpty,
  markdownToTiptapDoc,
  tiptapDocToMarkdown,
} from "./rich-text";

describe("rich-text comment serialization", () => {
  it("hydrates and round-trips bold, italic, combined emphasis, links, images, and @mentions", () => {
    const input = [
      "Hello **world** and *crossword* plus ***combo***!",
      "Check [this clue](https://example.com/clues) or [**bold link**](https://example.com/bold) @PuzzleMaster",
      "![Grid diagram](https://example.com/grid.png)",
    ].join("\n");

    const doc = markdownToTiptapDoc(input);
    const roundTripped = tiptapDocToMarkdown(doc);

    expect(roundTripped).toBe(input);

    const line1Tokens = tokenizeSafeComment(roundTripped.split("\n")[0]);
    expect(line1Tokens).toContainEqual({ type: "bold", text: "world" });
    expect(line1Tokens).toContainEqual({ type: "italic", text: "crossword" });
    expect(line1Tokens).toContainEqual({ type: "bold_italic", text: "combo" });
  });

  it("merges adjacent runs with identical marks and keeps whitespace outside emphasis markers", () => {
    const serialized = tiptapDocToMarkdown({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "hello ", marks: [{ type: "bold" }] },
            { type: "text", text: "world ", marks: [{ type: "bold" }] },
            { type: "text", text: "note", marks: [{ type: "italic" }] },
          ],
        },
      ],
    });

    expect(serialized).toBe("**hello world** *note*");
  });

  it("adds a separating space before @mention when preceded by non-whitespace text", () => {
    const serialized = tiptapDocToMarkdown({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Thanks" },
            { type: "mention", attrs: { id: "Sandi", label: "Sandi" } },
          ],
        },
      ],
    });

    expect(serialized).toBe("Thanks @Sandi");
    expect(tokenizeSafeComment(serialized)).toContainEqual({
      type: "mention",
      username: "Sandi",
    });
  });

  it("strips unsafe javascript: and data: URLs from links and images during serialization", () => {
    const serialized = tiptapDocToMarkdown({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Click me",
              marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
            },
            { type: "text", text: " " },
            {
              type: "image",
              attrs: { src: "data:image/svg+xml;base64,PHN2Zz4=", alt: "bad" },
            },
          ],
        },
      ],
    });

    expect(serialized).toBe("Click me ");
    expect(serialized).not.toContain("javascript:");
    expect(serialized).not.toContain("data:");
  });

  it("detects empty vs non-empty rich documents accurately", () => {
    const emptyDoc = markdownToTiptapDoc("");
    expect(isRichCommentEmpty(tiptapDocToMarkdown(emptyDoc))).toBe(true);
    expect(isRichCommentEmpty("   \n\n  ")).toBe(true);
    expect(isRichCommentEmpty("![img](https://example.com/a.png)")).toBe(false);
  });

  it("round-trips forum attachment paths and safe raster data URLs while ignoring base64 runs in spam detection", async () => {
    const attachmentInput =
      "Look at this clue: ![Clue scan](/api/forum/attachments/view?path=user-123/12345678-1234-1234-1234-1234567890ab.png)";
    const attachmentDoc = markdownToTiptapDoc(attachmentInput);
    expect(tiptapDocToMarkdown(attachmentDoc)).toBe(attachmentInput);
    expect(tokenizeSafeComment(attachmentInput)).toContainEqual({
      type: "image",
      alt: "Clue scan",
      url: "/api/forum/attachments/view?path=user-123/12345678-1234-1234-1234-1234567890ab.png",
    });

    const dataInput =
      "Pasted screenshot ![screenshot](data:image/webp;base64,AAAAAAAAAAAAAAAAAAAA)";
    const dataDoc = markdownToTiptapDoc(dataInput);
    expect(tiptapDocToMarkdown(dataDoc)).toBe(dataInput);
    expect(tokenizeSafeComment(dataInput)).toContainEqual({
      type: "image",
      alt: "screenshot",
      url: "data:image/webp;base64,AAAAAAAAAAAAAAAAAAAA",
    });

    const { detectForumSpam } = await import("./rate-limit");
    expect(
      detectForumSpam({
        content: dataInput,
        userId: "user-123",
      })
    ).toEqual({ ok: true });
  });
});
