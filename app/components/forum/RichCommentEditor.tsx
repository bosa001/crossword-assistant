"use client";

import React, {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  ReactRenderer,
  useEditor,
  useEditorState,
  type NodeViewProps,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Mention from "@tiptap/extension-mention";
import Placeholder from "@tiptap/extension-placeholder";
import type { SuggestionProps } from "@tiptap/suggestion";
import { Bold, Image as ImageIcon, Italic, Link2 } from "lucide-react";
import { isSafeHttpUrl } from "@/lib/forum/format";
import { filterMentionCandidates } from "@/lib/forum/mentions";
import { markdownToTiptapDoc, tiptapDocToMarkdown } from "@/lib/forum/rich-text";
import { recordSecurityEvent } from "@/lib/security/monitoring";
import {
  detectInjectionAttempt,
  MAX_URL_LENGTH,
  sanitizePlainOutput,
  sanitizeTextInput,
} from "@/lib/security/validation";
import {
  MentionSuggestionList,
  type MentionSuggestionItem,
  type MentionSuggestionListHandle,
} from "./MentionSuggestionList";

export interface RichCommentEditorHandle {
  focus: () => void;
}

export interface RichCommentEditorLabels {
  formatBold: string;
  formatItalic: string;
  formatLink: string;
  formatImage: string;
  linkUrlPromptLabel: string;
  linkTextPromptLabel: string;
  imageUrlPromptLabel: string;
  insertSnippet: string;
  cancel: string;
  invalidUrlHint: string;
  mentionHint?: string;
}

interface RichCommentEditorProps {
  value: string;
  onChange: (nextMarkdown: string) => void;
  candidates: string[];
  mentionListLabel: string;
  placeholder?: string;
  minHeightClassName?: string;
  labels: RichCommentEditorLabels;
  footerRightSlot?: React.ReactNode;
  errorMessage?: string;
  autoFocus?: boolean;
}

interface MentionRuntimeConfig {
  candidates: string[];
  mentionListLabel: string;
}

const mentionConfigRegistry = new Map<string, MentionRuntimeConfig>();

function InlineImagePreviewNode({ node }: NodeViewProps) {
  const rawSrc = typeof node.attrs.src === "string" ? node.attrs.src : "";
  const safeSrc = isSafeHttpUrl(rawSrc) ? rawSrc.trim() : "";
  const alt =
    typeof node.attrs.alt === "string" && node.attrs.alt.trim()
      ? sanitizePlainOutput(node.attrs.alt.trim(), 240)
      : "Forum image attachment";

  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const hasFailed = !safeSrc || failedSrc === safeSrc;

  if (hasFailed) {
    return (
      <NodeViewWrapper
        as="span"
        className="my-1.5 inline-flex items-center gap-2 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 py-2 text-xs text-ink-light/70 dark:text-ink-dark/70 align-middle"
      >
        <ImageIcon className="size-4 shrink-0 text-amber-700 dark:text-primary" />
        <span className="truncate max-w-[240px]">{alt}</span>
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper as="span" className="my-2 inline-block align-middle">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={safeSrc}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(safeSrc)}
        className="max-h-56 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark object-contain"
      />
    </NodeViewWrapper>
  );
}

const SafeInlineImage = Image.extend({
  addNodeView() {
    return ReactNodeViewRenderer(InlineImagePreviewNode, { as: "span" });
  },
});

export const RichCommentEditor = forwardRef<
  RichCommentEditorHandle,
  RichCommentEditorProps
>(function RichCommentEditor(
  {
    value,
    onChange,
    candidates,
    mentionListLabel,
    placeholder,
    minHeightClassName = "min-h-[112px]",
    labels,
    footerRightSlot,
    errorMessage,
    autoFocus = false,
  },
  forwardedRef
) {
  const instanceId = useId();
  const onChangeRef = useRef(onChange);
  const lastSerializedRef = useRef<string>(value);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    mentionConfigRegistry.set(instanceId, {
      candidates,
      mentionListLabel,
    });
  }, [instanceId, candidates, mentionListLabel]);

  useEffect(() => {
    return () => {
      mentionConfigRegistry.delete(instanceId);
    };
  }, [instanceId]);

  const [snippetMode, setSnippetMode] = useState<"link" | "image" | null>(null);
  const [snippetUrl, setSnippetUrl] = useState("");
  const [snippetLabel, setSnippetLabel] = useState("");
  const [snippetError, setSnippetError] = useState("");

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        blockquote: false,
        bulletList: false,
        code: false,
        codeBlock: false,
        heading: false,
        horizontalRule: false,
        listItem: false,
        listKeymap: false,
        orderedList: false,
        strike: false,
        trailingNode: false,
        underline: false,
        link: {
          openOnClick: true,
          autolink: true,
          linkOnPaste: true,
          markdownLinks: true,
          defaultProtocol: "https",
          protocols: ["http", "https"],
          isAllowedUri: (url) => isSafeHttpUrl(url),
          shouldAutoLink: (url) => isSafeHttpUrl(url),
          HTMLAttributes: {
            target: "_blank",
            rel: "noopener noreferrer",
            class:
              "font-semibold text-amber-700 dark:text-primary underline underline-offset-2 hover:opacity-80 cursor-pointer",
          },
        },
      }),
      SafeInlineImage.configure({
        inline: true,
        allowBase64: false,
      }),
      Placeholder.configure({
        placeholder: placeholder ?? "",
      }),
      Mention.configure({
        HTMLAttributes: {
          class:
            "font-semibold text-amber-800 dark:text-primary bg-primary/12 rounded px-1 py-0.5",
        },
        renderText: ({ node }) =>
          `@${String(node.attrs.label ?? node.attrs.id ?? "")}`,
        suggestion: {
          char: "@",
          allowedPrefixes: [" ", "\t", "\n", "(", "[", '"', "'"],
          items: ({ query }): MentionSuggestionItem[] => {
            const currentCandidates =
              mentionConfigRegistry.get(instanceId)?.candidates ?? [];
            return filterMentionCandidates(currentCandidates, query, 6).map(
              (nickname) => ({
                id: nickname,
                label: nickname,
              })
            );
          },
          render: () => {
            let component: ReactRenderer<MentionSuggestionListHandle> | null =
              null;
            let unmount: (() => void) | null = null;

            const cleanup = () => {
              if (unmount) {
                unmount();
                unmount = null;
              }
              if (component) {
                component.destroy();
                component = null;
              }
            };

            const getListLabel = () =>
              mentionConfigRegistry.get(instanceId)?.mentionListLabel ?? "";

            return {
              onStart: (props: SuggestionProps<MentionSuggestionItem>) => {
                component = new ReactRenderer(MentionSuggestionList, {
                  props: {
                    items: props.items,
                    command: props.command,
                    mentionListLabel: getListLabel(),
                  },
                  editor: props.editor,
                });
                if (props.items.length > 0 && component.element) {
                  unmount = props.mount(component.element as HTMLElement);
                }
              },
              onUpdate: (props: SuggestionProps<MentionSuggestionItem>) => {
                if (!component) return;
                component.updateProps({
                  items: props.items,
                  command: props.command,
                  mentionListLabel: getListLabel(),
                });
                if (props.items.length > 0 && !unmount && component.element) {
                  unmount = props.mount(component.element as HTMLElement);
                } else if (props.items.length === 0 && unmount) {
                  unmount();
                  unmount = null;
                }
              },
              onKeyDown: (props) => {
                if (props.event.key === "Escape") {
                  cleanup();
                  return true;
                }
                return component?.ref?.onKeyDown(props) ?? false;
              },
              onExit: () => {
                cleanup();
              },
            };
          },
        },
      }),
    ],
    [instanceId, placeholder]
  );

  const editor = useEditor({
    extensions,
    content: markdownToTiptapDoc(value),
    immediatelyRender: false,
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": placeholder || "Post editor",
        class: `tiptap ${minHeightClassName} w-full rounded-xl border border-primary/15 bg-bg-light/60 dark:bg-bg-dark/60 p-3.5 text-sm leading-relaxed text-ink-light dark:text-ink-dark focus-within:border-primary transition-colors`,
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      const nextMarkdown = tiptapDocToMarkdown(activeEditor.getJSON());
      lastSerializedRef.current = nextMarkdown;
      onChangeRef.current(nextMarkdown);
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (value !== lastSerializedRef.current) {
      lastSerializedRef.current = value;
      editor.commands.setContent(markdownToTiptapDoc(value), {
        emitUpdate: false,
      });
    }
  }, [editor, value]);

  useImperativeHandle(
    forwardedRef,
    () => ({
      focus: () => {
        editor?.commands.focus("end");
      },
    }),
    [editor]
  );

  const activeMarks = useEditorState({
    editor,
    selector: (ctx) => ({
      isBold: ctx.editor?.isActive("bold") ?? false,
      isItalic: ctx.editor?.isActive("italic") ?? false,
      isLink: ctx.editor?.isActive("link") ?? false,
    }),
  });

  const openSnippetPopover = (mode: "link" | "image") => {
    if (snippetMode === mode) {
      setSnippetMode(null);
      setSnippetError("");
      return;
    }

    setSnippetMode(mode);
    setSnippetError("");
    setSnippetUrl("");

    if (mode === "link" && editor) {
      const { from, to } = editor.state.selection;
      const selectedText = editor.state.doc.textBetween(from, to, " ").trim();
      setSnippetLabel(selectedText);
      const currentHref = editor.getAttributes("link")?.href;
      if (typeof currentHref === "string" && isSafeHttpUrl(currentHref)) {
        setSnippetUrl(currentHref);
      }
    } else {
      setSnippetLabel("");
    }
  };

  const closeSnippetPopover = () => {
    setSnippetMode(null);
    setSnippetUrl("");
    setSnippetLabel("");
    setSnippetError("");
  };

  const handleInsertSnippet = () => {
    const trimmedUrl = sanitizeTextInput(snippetUrl, {
      maxLength: MAX_URL_LENGTH,
    });
    if (!isSafeHttpUrl(trimmedUrl)) {
      recordSecurityEvent({
        type: "unsafe_url",
        source: "rich-comment-editor",
        detail: `Blocked unsafe ${snippetMode ?? "snippet"} URL`,
      });
      setSnippetError(labels.invalidUrlHint);
      return;
    }

    const rawLabel = sanitizeTextInput(snippetLabel, { maxLength: 240 });
    if (detectInjectionAttempt(rawLabel)) {
      recordSecurityEvent({
        type: "injection_blocked",
        source: "rich-comment-editor",
        detail: "Blocked unsafe snippet label",
      });
      setSnippetError(labels.invalidUrlHint);
      return;
    }

    if (!editor) return;

    if (snippetMode === "link") {
      const { from, to, empty } = editor.state.selection;
      const chosenLabel = sanitizePlainOutput(rawLabel, 240).trim();

      if (!empty && !chosenLabel) {
        editor
          .chain()
          .focus()
          .extendMarkRange("link")
          .setLink({ href: trimmedUrl })
          .run();
      } else if (!empty && chosenLabel) {
        editor
          .chain()
          .focus()
          .deleteRange({ from, to })
          .insertContent([
            {
              type: "text",
              text: chosenLabel,
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: trimmedUrl,
                    target: "_blank",
                    rel: "noopener noreferrer",
                  },
                },
              ],
            },
            { type: "text", text: " " },
          ])
          .run();
      } else {
        const displayLabel = chosenLabel || trimmedUrl;
        editor
          .chain()
          .focus()
          .insertContent([
            {
              type: "text",
              text: displayLabel,
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: trimmedUrl,
                    target: "_blank",
                    rel: "noopener noreferrer",
                  },
                },
              ],
            },
            { type: "text", text: " " },
          ])
          .run();
      }
    } else if (snippetMode === "image") {
      const alt = sanitizePlainOutput(rawLabel, 240).trim() || "image";
      editor
        .chain()
        .focus()
        .setImage({ src: trimmedUrl, alt })
        .run();
    }

    closeSnippetPopover();
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl focus-within:ring-1 focus-within:ring-primary/60">
        <EditorContent editor={editor} />
      </div>

      {snippetMode && (
        <div className="rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="url"
              value={snippetUrl}
              onChange={(e) => {
                setSnippetUrl(e.target.value);
                setSnippetError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleInsertSnippet();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  closeSnippetPopover();
                }
              }}
              placeholder={
                snippetMode === "link"
                  ? labels.linkUrlPromptLabel
                  : labels.imageUrlPromptLabel
              }
              className="h-12 sm:h-9 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-3 text-xs focus:outline-none focus:border-primary"
            />
            <input
              type="text"
              value={snippetLabel}
              onChange={(e) => setSnippetLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleInsertSnippet();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  closeSnippetPopover();
                }
              }}
              placeholder={labels.linkTextPromptLabel}
              className="h-12 sm:h-9 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-3 text-xs focus:outline-none focus:border-primary"
            />
          </div>
          {snippetError && (
            <p className="text-xs text-red-600 dark:text-red-400">
              {snippetError}
            </p>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
            <button
              type="button"
              onClick={closeSnippetPopover}
              className="rounded-lg h-12 sm:h-8 w-full sm:w-auto px-3 text-xs font-semibold border border-primary/25 cursor-pointer"
            >
              {labels.cancel}
            </button>
            <button
              type="button"
              onClick={handleInsertSnippet}
              className="rounded-lg h-12 sm:h-8 w-full sm:w-auto px-3 text-xs font-bold bg-primary text-primary-foreground cursor-pointer"
            >
              {labels.insertSnippet}
            </button>
          </div>
        </div>
      )}

      {errorMessage && (
        <p
          role="alert"
          className="text-xs font-medium text-red-600 dark:text-red-400"
        >
          {errorMessage}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleBold().run()}
            aria-label={labels.formatBold}
            aria-pressed={Boolean(activeMarks?.isBold)}
            title={labels.formatBold}
            className={`inline-flex items-center justify-center rounded-xl sm:rounded-lg size-12 sm:size-9 hover:bg-primary/15 transition-colors cursor-pointer ${
              activeMarks?.isBold
                ? "bg-primary/20 text-amber-800 dark:text-primary"
                : "text-ink-light/70 dark:text-ink-dark/70"
            }`}
          >
            <Bold className="size-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
            aria-label={labels.formatItalic}
            aria-pressed={Boolean(activeMarks?.isItalic)}
            title={labels.formatItalic}
            className={`inline-flex items-center justify-center rounded-xl sm:rounded-lg size-12 sm:size-9 hover:bg-primary/15 transition-colors cursor-pointer ${
              activeMarks?.isItalic
                ? "bg-primary/20 text-amber-800 dark:text-primary"
                : "text-ink-light/70 dark:text-ink-dark/70"
            }`}
          >
            <Italic className="size-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => openSnippetPopover("link")}
            aria-label={labels.formatLink}
            aria-pressed={snippetMode === "link" || Boolean(activeMarks?.isLink)}
            title={labels.formatLink}
            className={`inline-flex items-center justify-center rounded-xl sm:rounded-lg size-12 sm:size-9 hover:bg-primary/15 transition-colors cursor-pointer ${
              snippetMode === "link" || activeMarks?.isLink
                ? "bg-primary/20 text-amber-800 dark:text-primary"
                : "text-ink-light/70 dark:text-ink-dark/70"
            }`}
          >
            <Link2 className="size-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => openSnippetPopover("image")}
            aria-label={labels.formatImage}
            aria-pressed={snippetMode === "image"}
            title={labels.formatImage}
            className={`inline-flex items-center justify-center rounded-xl sm:rounded-lg size-12 sm:size-9 hover:bg-primary/15 transition-colors cursor-pointer ${
              snippetMode === "image"
                ? "bg-primary/20 text-amber-800 dark:text-primary"
                : "text-ink-light/70 dark:text-ink-dark/70"
            }`}
          >
            <ImageIcon className="size-4" />
          </button>
          {labels.mentionHint && (
            <span className="ml-2 text-[11px] text-ink-light/55 dark:text-ink-dark/55">
              {labels.mentionHint}
            </span>
          )}
        </div>

        {footerRightSlot}
      </div>
    </div>
  );
});
