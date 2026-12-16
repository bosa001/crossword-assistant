"use client";

import React, {
  forwardRef,
  useCallback,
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
import Image, { type ImageOptions } from "@tiptap/extension-image";
import Mention from "@tiptap/extension-mention";
import Placeholder from "@tiptap/extension-placeholder";
import type { SuggestionProps } from "@tiptap/suggestion";
import {
  Bold,
  Image as ImageIcon,
  Italic,
  Link2,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { isSafeForumImageUrl, isSafeHttpUrl } from "@/lib/forum/format";
import { uploadOrFallbackForumImage } from "@/lib/forum/imageAttachments";
import { filterMentionCandidates } from "@/lib/forum/mentions";
import { markdownToTiptapDoc, tiptapDocToMarkdown } from "@/lib/forum/rich-text";
import { recordSecurityEvent } from "@/lib/security/monitoring";
import {
  detectInjectionAttempt,
  MAX_FORUM_IMAGES_PER_POST,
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
  uploadImageTab?: string;
  imageUrlTab?: string;
  chooseImageFile?: string;
  uploadingImage?: string;
  dropImageHint?: string;
  imageTooManyError?: string;
  imageInvalidTypeError?: string;
  imageTooLargeError?: string;
  imageUploadFailedError?: string;
  imageAltPromptLabel?: string;
  removeImage?: string;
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
  topicId?: number;
  onUploadStateChange?: (isUploading: boolean) => void;
}

interface MentionRuntimeConfig {
  candidates: string[];
  mentionListLabel: string;
}

const mentionConfigRegistry = new Map<string, MentionRuntimeConfig>();

function InlineImagePreviewNode({
  node,
  deleteNode,
  extension,
}: NodeViewProps) {
  const rawSrc = typeof node.attrs.src === "string" ? node.attrs.src : "";
  const safeSrc = isSafeForumImageUrl(rawSrc) ? rawSrc.trim() : "";
  const alt =
    typeof node.attrs.alt === "string" && node.attrs.alt.trim()
      ? sanitizePlainOutput(node.attrs.alt.trim(), 240)
      : "Forum image attachment";
  const removeLabel =
    typeof extension.options?.removeLabel === "string"
      ? extension.options.removeLabel
      : "Remove image";

  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const hasFailed = !safeSrc || failedSrc === safeSrc;

  return (
    <NodeViewWrapper
      as="span"
      className="group relative my-2 inline-block align-middle max-w-full"
    >
      {hasFailed ? (
        <span className="inline-flex items-center gap-2 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 py-2 pr-8 text-xs text-ink-light/70 dark:text-ink-dark/70">
          <ImageIcon className="size-4 shrink-0 text-amber-700 dark:text-primary" />
          <span className="truncate max-w-[240px]">{alt}</span>
        </span>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={safeSrc}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(safeSrc)}
          className="max-h-56 max-w-full rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark object-contain"
        />
      )}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          deleteNode();
        }}
        aria-label={removeLabel}
        title={removeLabel}
        className="absolute top-1.5 right-1.5 inline-flex size-7 items-center justify-center rounded-lg bg-bg-dark/80 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:bg-red-600 transition-opacity cursor-pointer shadow-xs"
      >
        <X className="size-3.5" />
      </button>
    </NodeViewWrapper>
  );
}

const SafeInlineImage = Image.extend<ImageOptions & { removeLabel?: string }>({
  addOptions() {
    return {
      inline: false,
      allowBase64: false,
      HTMLAttributes: {},
      resize: false,
      ...this.parent?.(),
      removeLabel: "Remove image",
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(InlineImagePreviewNode, { as: "span" });
  },
});

function extractClipboardImageFiles(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const files: File[] = [];
  if (clipboardData.items && clipboardData.items.length > 0) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }
  if (files.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
    for (const file of Array.from(clipboardData.files)) {
      if (file.type.startsWith("image/")) {
        files.push(file);
      }
    }
  }
  return files;
}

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
    topicId,
    onUploadStateChange,
  },
  forwardedRef
) {
  const instanceId = useId();
  const fileInputId = useId();
  const onChangeRef = useRef(onChange);
  const lastSerializedRef = useRef<string>(value);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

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
  const [imageTab, setImageTab] = useState<"upload" | "url">("upload");
  const [snippetUrl, setSnippetUrl] = useState("");
  const [snippetLabel, setSnippetLabel] = useState("");
  const [snippetError, setSnippetError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [uploadingCount, setUploadingCount] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);

  useEffect(() => {
    onUploadStateChange?.(uploadingCount > 0);
  }, [uploadingCount, onUploadStateChange]);

  const removeImageLabel = labels.removeImage ?? "Remove image";
  const uploadImageTabLabel = labels.uploadImageTab ?? "Upload Image";
  const imageUrlTabLabel = labels.imageUrlTab ?? "Image URL";
  const chooseImageFileLabel =
    labels.chooseImageFile ?? "Choose image (or paste / drop in editor)";
  const uploadingImageLabel = labels.uploadingImage ?? "Uploading image...";
  const dropImageHintLabel = labels.dropImageHint ?? "Drop image to attach";
  const imageTooManyErrorLabel =
    labels.imageTooManyError ??
    `You can attach up to ${MAX_FORUM_IMAGES_PER_POST} images per post.`;
  const imageInvalidTypeErrorLabel =
    labels.imageInvalidTypeError ??
    "Only PNG, JPEG, WebP, or GIF images are supported.";
  const imageTooLargeErrorLabel =
    labels.imageTooLargeError ?? "Image must be 5 MB or smaller.";
  const imageUploadFailedErrorLabel =
    labels.imageUploadFailedError ??
    "Could not attach image. Please try again.";
  const imageAltPromptLabel =
    labels.imageAltPromptLabel ?? "Image description (optional)";

  const handleImageFilesRef = useRef<
    (files: File[], customAlt?: string) => Promise<boolean>
  >(async () => false);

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
        allowBase64: true,
        removeLabel: removeImageLabel,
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
    [instanceId, placeholder, removeImageLabel]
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
      handlePaste: (_view, event) => {
        const imageFiles = extractClipboardImageFiles(event.clipboardData);
        if (imageFiles.length === 0) return false;
        const plainText = event.clipboardData?.getData("text/plain")?.trim();
        if (plainText) return false;
        event.preventDefault();
        void handleImageFilesRef.current(imageFiles);
        return true;
      },
      handleDrop: (_view, event) => {
        const droppedFiles = event.dataTransfer?.files
          ? Array.from(event.dataTransfer.files)
          : [];
        if (droppedFiles.length === 0) return false;
        event.preventDefault();
        dragDepthRef.current = 0;
        setIsDragOver(false);
        void handleImageFilesRef.current(droppedFiles);
        return true;
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      const nextMarkdown = tiptapDocToMarkdown(activeEditor.getJSON());
      lastSerializedRef.current = nextMarkdown;
      onChangeRef.current(nextMarkdown);
    },
  });

  const countImagesInEditor = useCallback(() => {
    if (!editor) return 0;
    let count = 0;
    editor.state.doc.descendants((node) => {
      if (node.type.name === "image") count += 1;
    });
    return count;
  }, [editor]);

  const handleAttachImageFiles = useCallback(
    async (files: File[], customAlt?: string): Promise<boolean> => {
      if (!editor || files.length === 0) return false;
      setUploadError("");
      setSnippetError("");

      let currentImageCount = countImagesInEditor();
      if (currentImageCount >= MAX_FORUM_IMAGES_PER_POST) {
        setUploadError(imageTooManyErrorLabel);
        return false;
      }

      const rawAlt = sanitizeTextInput(customAlt ?? "", { maxLength: 240 });
      if (rawAlt && detectInjectionAttempt(rawAlt)) {
        setSnippetError(labels.invalidUrlHint);
        return false;
      }

      let insertedAny = false;
      setUploadingCount((c) => c + 1);
      try {
        for (const file of files) {
          if (currentImageCount >= MAX_FORUM_IMAGES_PER_POST) {
            setUploadError(imageTooManyErrorLabel);
            break;
          }

          const res = await uploadOrFallbackForumImage(file, {
            topicId,
            customAlt: rawAlt || undefined,
          });

          if (!res.ok) {
            if (res.errorCode === "invalid_type") {
              setUploadError(imageInvalidTypeErrorLabel);
            } else if (res.errorCode === "too_large") {
              setUploadError(imageTooLargeErrorLabel);
            } else {
              setUploadError(imageUploadFailedErrorLabel);
            }
            continue;
          }

          editor
            .chain()
            .focus()
            .setImage({ src: res.url, alt: res.alt })
            .run();
          currentImageCount += 1;
          insertedAny = true;
        }
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1));
      }

      return insertedAny;
    },
    [
      editor,
      countImagesInEditor,
      topicId,
      labels.invalidUrlHint,
      imageTooManyErrorLabel,
      imageInvalidTypeErrorLabel,
      imageTooLargeErrorLabel,
      imageUploadFailedErrorLabel,
    ]
  );

  useEffect(() => {
    handleImageFilesRef.current = handleAttachImageFiles;
  }, [handleAttachImageFiles]);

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
    setUploadError("");
    setSnippetUrl("");

    if (mode === "image") {
      setImageTab("upload");
    }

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
      if (countImagesInEditor() >= MAX_FORUM_IMAGES_PER_POST) {
        setSnippetError(imageTooManyErrorLabel);
        return;
      }
      const alt = sanitizePlainOutput(rawLabel, 240).trim() || "image";
      editor
        .chain()
        .focus()
        .setImage({ src: trimmedUrl, alt })
        .run();
    }

    closeSnippetPopover();
  };

  const handleFileInputChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const selectedFiles = event.target.files
      ? Array.from(event.target.files)
      : [];
    event.target.value = "";
    if (selectedFiles.length === 0) return;

    const inserted = await handleAttachImageFiles(selectedFiles, snippetLabel);
    if (inserted) {
      closeSnippetPopover();
    }
  };

  const handleWrapperDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleWrapperDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleWrapperDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleWrapperDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.files?.length) {
      dragDepthRef.current = 0;
      setIsDragOver(false);
      return;
    }
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    void handleAttachImageFiles(files);
  };

  const visibleError = uploadError || errorMessage;

  return (
    <div className="space-y-3">
      <div
        onDragEnter={handleWrapperDragEnter}
        onDragOver={handleWrapperDragOver}
        onDragLeave={handleWrapperDragLeave}
        onDrop={handleWrapperDrop}
        className="relative rounded-xl focus-within:ring-1 focus-within:ring-primary/60"
      >
        <EditorContent editor={editor} />

        {isDragOver && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/12 backdrop-blur-[1px]">
            <div className="inline-flex items-center gap-2 rounded-lg bg-surface-light dark:bg-surface-dark border border-primary/30 px-3.5 py-2 text-xs font-bold text-amber-800 dark:text-primary shadow-sm">
              <Upload className="size-4" />
              <span>{dropImageHintLabel}</span>
            </div>
          </div>
        )}
      </div>

      {uploadingCount > 0 && (
        <div
          role="status"
          className="inline-flex items-center gap-2 text-xs font-medium text-amber-800 dark:text-primary"
        >
          <Loader2 className="size-3.5 animate-spin" />
          <span>{uploadingImageLabel}</span>
        </div>
      )}

      {snippetMode && (
        <div className="rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark p-3 space-y-2.5">
          {snippetMode === "image" && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-primary/20 bg-surface-light dark:bg-surface-dark p-1">
              <button
                type="button"
                onClick={() => {
                  setImageTab("upload");
                  setSnippetError("");
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  imageTab === "upload"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-ink-light/70 dark:text-ink-dark/70 hover:text-ink-light dark:hover:text-ink-dark"
                }`}
              >
                {uploadImageTabLabel}
              </button>
              <button
                type="button"
                onClick={() => {
                  setImageTab("url");
                  setSnippetError("");
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  imageTab === "url"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-ink-light/70 dark:text-ink-dark/70 hover:text-ink-light dark:hover:text-ink-dark"
                }`}
              >
                {imageUrlTabLabel}
              </button>
            </div>
          )}

          {snippetMode === "image" && imageTab === "upload" ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <input
                    ref={fileInputRef}
                    id={fileInputId}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleFileInputChange}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    disabled={uploadingCount > 0}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-12 sm:h-9 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-primary/40 bg-surface-light dark:bg-surface-dark px-3 text-xs font-bold text-amber-800 dark:text-primary hover:border-primary hover:bg-primary/10 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="size-3.5 shrink-0" />
                    <span className="truncate">{chooseImageFileLabel}</span>
                  </button>
                </div>

                <input
                  type="text"
                  value={snippetLabel}
                  onChange={(e) => setSnippetLabel(e.target.value)}
                  placeholder={imageAltPromptLabel}
                  className="h-12 sm:h-9 rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-3 text-xs focus:outline-none focus:border-primary"
                />
              </div>

              {snippetError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {snippetError}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={closeSnippetPopover}
                  className="rounded-lg h-11 sm:h-8 w-full sm:w-auto px-3 text-xs font-semibold border border-primary/25 cursor-pointer"
                >
                  {labels.cancel}
                </button>
              </div>
            </div>
          ) : (
            <>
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
                  placeholder={
                    snippetMode === "link"
                      ? labels.linkTextPromptLabel
                      : imageAltPromptLabel
                  }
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
            </>
          )}
        </div>
      )}

      {visibleError && (
        <p
          role="alert"
          className="text-xs font-medium text-red-600 dark:text-red-400"
        >
          {visibleError}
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
