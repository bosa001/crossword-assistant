"use client";

import React from "react";
import { Award, Crown, HeartHandshake, Lightbulb, Sparkles } from "lucide-react";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import type { ForumBadgeId } from "@/lib/types/domain";

const BADGE_ICON_MAP: Record<ForumBadgeId, React.ComponentType<{ className?: string }>> = {
  first_post: Sparkles,
  topic_starter: Award,
  helpful_contributor: HeartHandshake,
  insightful_voice: Lightbulb,
  community_pillar: Crown,
};

interface BadgePillProps {
  badgeId: ForumBadgeId;
  compact?: boolean;
}

export function BadgePill({ badgeId, compact = false }: BadgePillProps) {
  const { t } = useI18n();
  const Icon = BADGE_ICON_MAP[badgeId];
  const meta = t.dashboard.gamification.badges[badgeId];

  return (
    <span
      title={`${meta.name} — ${meta.desc}`}
      className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-primary whitespace-nowrap"
    >
      <Icon className="size-3 shrink-0" />
      {!compact && <span>{meta.name}</span>}
    </span>
  );
}
