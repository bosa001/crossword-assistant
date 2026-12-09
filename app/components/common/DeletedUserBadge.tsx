"use client";

import React from "react";
import { UserX } from "lucide-react";

interface DeletedUserBadgeProps {
  label: string;
  title?: string;
}

export function DeletedUserBadge({ label, title }: DeletedUserBadgeProps) {
  return (
    <span
      title={title ?? label}
      className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-300 whitespace-nowrap shrink-0 align-middle"
    >
      <UserX className="size-2.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
