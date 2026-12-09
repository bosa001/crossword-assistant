"use client";

import React, { useState } from "react";
import { getInitials } from "@/lib/forum/store";
import { isSafeAvatarSource, sanitizePlainOutput } from "@/lib/security/validation";

type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: "size-6 text-[10px]",
  sm: "size-7 text-[11px]",
  md: "size-8 text-xs",
  lg: "size-11 text-sm",
  xl: "size-24 text-2xl",
};

interface UserAvatarProps {
  nickname: string;
  avatarUrl?: string;
  size?: AvatarSize;
  className?: string;
}

export function UserAvatar({
  nickname,
  avatarUrl,
  size = "md",
  className = "",
}: UserAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const cleanUrl = avatarUrl?.trim() || "";
  const safeAlt = sanitizePlainOutput(nickname, 40) || "User";
  const showImage =
    Boolean(cleanUrl) &&
    isSafeAvatarSource(cleanUrl) &&
    failedUrl !== cleanUrl;
  const sizeClass = SIZE_CLASSES[size];
  const borderClass = size === "xl" ? "border-2 border-primary/40" : "border border-primary/30";

  if (showImage) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={cleanUrl}
        alt={safeAlt}
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(cleanUrl)}
        className={`${sizeClass} shrink-0 rounded-full object-cover ${borderClass} bg-primary/15 ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full bg-primary/25 font-bold text-amber-900 dark:text-primary ${borderClass} ${className}`}
    >
      {getInitials(nickname)}
    </span>
  );
}
