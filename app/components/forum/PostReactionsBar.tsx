"use client";

import React from "react";
import {
  CornerUpLeft,
  HeartHandshake,
  Lightbulb,
  PartyPopper,
  ThumbsUp,
} from "lucide-react";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { getPostReactionUsers } from "@/lib/forum/store";
import type { ForumPost, ForumReactionType } from "@/lib/types/domain";

interface PostReactionsBarProps {
  post: ForumPost;
  currentUserId?: string;
  isLocked: boolean;
  onToggleReaction: (postId: number, reactionType: ForumReactionType) => void;
  onReply: (postId: number) => void;
}

export function PostReactionsBar({
  post,
  currentUserId,
  isLocked,
  onToggleReaction,
  onReply,
}: PostReactionsBarProps) {
  const { t } = useI18n();

  const reactionItems: Array<{
    type: ForumReactionType;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { type: "like", label: t.forum.reactionLike, icon: ThumbsUp },
    { type: "helpful", label: t.forum.reactionHelpful, icon: HeartHandshake },
    { type: "insightful", label: t.forum.reactionInsightful, icon: Lightbulb },
    { type: "celebrate", label: t.forum.reactionCelebrate, icon: PartyPopper },
  ];

  return (
    <div className="mt-3.5 pt-3 border-t border-primary/12 flex flex-wrap items-center justify-between gap-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        {reactionItems.map(({ type, label, icon: Icon }) => {
          const users = getPostReactionUsers(post, type);
          const isActive = currentUserId ? users.includes(currentUserId) : false;
          return (
            <button
              key={type}
              type="button"
              onClick={() => onToggleReaction(post.id, type)}
              aria-pressed={isActive}
              aria-label={`${label} (${users.length})`}
              title={label}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg min-h-11 sm:min-h-8 min-w-11 sm:min-w-8 px-2.5 sm:px-2 py-1.5 sm:py-1 font-semibold border transition-colors cursor-pointer tabular-nums ${
                isActive
                  ? "border-primary/45 bg-primary/18 text-amber-800 dark:text-primary"
                  : "border-primary/15 bg-bg-light/60 dark:bg-bg-dark/50 text-ink-light/70 dark:text-ink-dark/70 hover:border-primary/35 hover:bg-primary/10"
              }`}
            >
              <Icon className="size-4 sm:size-3.5 shrink-0" />
              {users.length > 0 && (
                <span className="font-bold opacity-85">{users.length}</span>
              )}
            </button>
          );
        })}
      </div>

      {!isLocked && (
        <button
          type="button"
          onClick={() => onReply(post.id)}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg min-h-11 sm:min-h-8 px-3 sm:px-2.5 py-1.5 sm:py-1 font-semibold border border-primary/15 bg-bg-light/60 dark:bg-bg-dark/50 text-ink-light/70 dark:text-ink-dark/70 hover:border-primary/35 hover:bg-primary/10 hover:text-amber-700 dark:hover:text-primary transition-colors cursor-pointer"
        >
          <CornerUpLeft className="size-4 sm:size-3.5" />
          <span>{t.forum.replyButton}</span>
        </button>
      )}
    </div>
  );
}
