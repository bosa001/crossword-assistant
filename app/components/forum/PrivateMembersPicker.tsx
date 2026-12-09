"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AtSign, Users, UsersRound, X } from "lucide-react";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { filterMentionCandidates } from "@/lib/forum/mentions";
import { getInitials, type ForumMemberOption } from "@/lib/forum/store";
import type { UserGroup } from "@/lib/types/domain";

type SuggestionItem =
  | { kind: "group"; group: UserGroup }
  | { kind: "user"; nickname: string };

interface PrivateMembersPickerProps {
  availableMembers: ForumMemberOption[];
  selectedNicknames: string[];
  onChangeSelected: (nextNicknames: string[]) => void;
  availableGroups?: UserGroup[];
  selectedGroupIds?: string[];
  onChangeSelectedGroups?: (nextGroupIds: string[]) => void;
  excludeNickname?: string;
  labelOverride?: string;
  hintOverride?: string;
  showManageGroupsLink?: boolean;
}

export function PrivateMembersPicker({
  availableMembers,
  selectedNicknames,
  onChangeSelected,
  availableGroups = [],
  selectedGroupIds = [],
  onChangeSelectedGroups,
  excludeNickname,
  labelOverride,
  hintOverride,
  showManageGroupsLink = false,
}: PrivateMembersPickerProps) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const supportsGroups = Boolean(onChangeSelectedGroups);

  const selectedGroups = useMemo(
    () => availableGroups.filter((g) => selectedGroupIds.includes(g.id)),
    [availableGroups, selectedGroupIds]
  );

  const unselectedGroups = useMemo(
    () => availableGroups.filter((g) => !selectedGroupIds.includes(g.id)),
    [availableGroups, selectedGroupIds]
  );

  const remainingNicknames = useMemo(() => {
    const selectedLower = new Set(
      selectedNicknames.map((n) => n.trim().toLowerCase())
    );
    const excludeLower = excludeNickname?.trim().toLowerCase();
    return availableMembers
      .map((m) => m.nickname)
      .filter((nick) => {
        const lower = nick.trim().toLowerCase();
        if (excludeLower && lower === excludeLower) return false;
        return !selectedLower.has(lower);
      });
  }, [availableMembers, selectedNicknames, excludeNickname]);

  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.replace(/^@+/, "").toLowerCase();

  const matchingGroups = useMemo(() => {
    if (!trimmedQuery || !supportsGroups) return [];
    return unselectedGroups
      .filter((g) =>
        normalizedQuery
          ? g.name.toLowerCase().includes(normalizedQuery)
          : true
      )
      .slice(0, 4);
  }, [trimmedQuery, supportsGroups, unselectedGroups, normalizedQuery]);

  const matchingNicknames = useMemo(() => {
    if (!trimmedQuery) return [];
    return filterMentionCandidates(remainingNicknames, normalizedQuery, 6);
  }, [trimmedQuery, remainingNicknames, normalizedQuery]);

  const suggestions: SuggestionItem[] = useMemo(() => {
    const items: SuggestionItem[] = [];
    for (const group of matchingGroups) {
      items.push({ kind: "group", group });
    }
    for (const nickname of matchingNicknames) {
      items.push({ kind: "user", nickname });
    }
    return items;
  }, [matchingGroups, matchingNicknames]);

  const showPopover = isFocused && trimmedQuery.length > 0;

  const totalUniqueMembersCount = useMemo(() => {
    const unique = new Set(
      selectedNicknames.map((n) => n.trim().toLowerCase())
    );
    const excludeLower = excludeNickname?.trim().toLowerCase();
    for (const g of selectedGroups) {
      for (const nick of g.memberNicknames) {
        const lower = nick.trim().toLowerCase();
        if (excludeLower && lower === excludeLower) continue;
        unique.add(lower);
      }
    }
    return unique.size;
  }, [selectedNicknames, selectedGroups, excludeNickname]);

  const addNickname = (nickname: string) => {
    if (
      !selectedNicknames.some(
        (existing) => existing.toLowerCase() === nickname.toLowerCase()
      )
    ) {
      onChangeSelected([...selectedNicknames, nickname]);
    }
    setQuery("");
    setHighlightedIndex(0);
    setIsFocused(true);
  };

  const removeNickname = (nickname: string) => {
    onChangeSelected(selectedNicknames.filter((item) => item !== nickname));
  };

  const addGroup = (groupId: string) => {
    if (!onChangeSelectedGroups || !groupId) return;
    if (!selectedGroupIds.includes(groupId)) {
      onChangeSelectedGroups([...selectedGroupIds, groupId]);
    }
    setQuery("");
    setHighlightedIndex(0);
    setIsFocused(true);
  };

  const removeGroup = (groupId: string) => {
    if (!onChangeSelectedGroups) return;
    onChangeSelectedGroups(selectedGroupIds.filter((id) => id !== groupId));
  };

  const selectSuggestion = (item: SuggestionItem) => {
    if (item.kind === "group") {
      addGroup(item.group.id);
    } else {
      addNickname(item.nickname);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (showPopover && suggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIndex(
          (prev) => (prev - 1 + suggestions.length) % suggestions.length
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        const safeIdx = Math.min(highlightedIndex, suggestions.length - 1);
        const picked = suggestions[safeIdx];
        if (picked) {
          e.preventDefault();
          selectSuggestion(picked);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setIsFocused(false);
        return;
      }
    }

    if (e.key === "Escape" && trimmedQuery.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      setQuery("");
      setIsFocused(false);
    } else if (e.key === "Enter" && trimmedQuery.length > 0) {
      e.preventDefault();
    }
  };

  const headerLabel = labelOverride ?? t.forum.allowedMembersLabel;
  const helperLabel =
    hintOverride ??
    (supportsGroups && availableGroups.length > 0
      ? t.forum.allowedMembersHintWithGroups
      : t.forum.allowedMembersHint);
  const inputPlaceholder =
    supportsGroups && availableGroups.length > 0
      ? t.forum.allowedMembersSearchWithGroupsPlaceholder
      : t.forum.allowedMembersSearchPlaceholder;

  return (
    <div className="rounded-xl border border-primary/25 bg-bg-light/70 dark:bg-bg-dark/60 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-light dark:text-ink-dark">
          <Users className="size-3.5 text-primary" />
          <span>{headerLabel}</span>
        </span>

        <div className="flex items-center gap-3">
          {showManageGroupsLink && (
            <Link
              href="/dashboard/groups"
              className="inline-flex items-center min-h-12 sm:min-h-0 text-[11px] font-bold text-amber-700 dark:text-primary hover:underline whitespace-nowrap"
            >
              {t.forum.allowedGroupsManageLink}
            </Link>
          )}
          <span className="text-xs font-bold text-amber-700 dark:text-primary tabular-nums">
            {t.forum.allowedMembersSelectedCount.replace(
              "{count}",
              String(totalUniqueMembersCount)
            )}
          </span>
        </div>
      </div>

      <p className="text-[11px] text-ink-light/65 dark:text-ink-dark/65">
        {helperLabel}
      </p>

      {(selectedGroups.length > 0 || selectedNicknames.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {selectedGroups.map((group) => (
            <button
              key={group.id}
              type="button"
              onClick={() => removeGroup(group.id)}
              title={group.memberNicknames.map((n) => `@${n}`).join(", ")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 min-h-12 sm:min-h-0 px-3 py-2 sm:pl-2 sm:pr-2 sm:py-1 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-500/25 cursor-pointer whitespace-nowrap"
            >
              <UsersRound className="size-3.5 shrink-0" />
              <span>{group.name}</span>
              <span className="text-[10px] opacity-75 tabular-nums">
                ({group.memberNicknames.length})
              </span>
              <X className="size-3 opacity-75" />
            </button>
          ))}

          {selectedNicknames.map((nick) => (
            <button
              key={nick}
              type="button"
              onClick={() => removeNickname(nick)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/15 min-h-12 sm:min-h-0 px-3 py-2 sm:pl-1.5 sm:pr-2 sm:py-1 text-xs font-semibold text-ink-light dark:text-ink-dark hover:bg-primary/25 cursor-pointer whitespace-nowrap"
            >
              <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-primary/30 text-[9px] font-bold text-ink-light dark:text-primary">
                {getInitials(nick)}
              </span>
              <span>@{nick}</span>
              <X className="size-3 opacity-75" />
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 min-w-0">
          <AtSign className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-primary" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsFocused(true);
              setHighlightedIndex(0);
            }}
            onFocus={() => setIsFocused(true)}
            onBlur={() => {
              window.setTimeout(() => setIsFocused(false), 150);
            }}
            onKeyDown={handleKeyDown}
            placeholder={inputPlaceholder}
            autoComplete="off"
            aria-autocomplete="list"
            className="h-12 sm:h-10 w-full rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark pl-8 pr-3 text-xs text-ink-light dark:text-ink-dark placeholder:text-ink-light/45 dark:placeholder:text-ink-dark/45 focus:outline-none focus:ring-2 focus:ring-primary/60"
          />

          {showPopover && (
            <div
              role="listbox"
              aria-label={t.forum.mentionListLabel}
              className="absolute left-0 right-0 sm:right-auto sm:w-80 top-full mt-1.5 z-30 rounded-xl border border-primary/30 bg-surface-light dark:bg-surface-dark shadow-lg overflow-hidden py-1"
            >
              {suggestions.length === 0 ? (
                <p className="px-3 py-2 text-xs text-ink-light/60 dark:text-ink-dark/60">
                  {t.forum.allowedMembersEmpty}
                </p>
              ) : (
                suggestions.map((item, idx) => {
                  const isSelected =
                    idx === Math.min(highlightedIndex, suggestions.length - 1);
                  if (item.kind === "group") {
                    const showGroupHeading = idx === 0;
                    return (
                      <React.Fragment key={`group-${item.group.id}`}>
                        {showGroupHeading && (
                          <div className="px-3 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-ink-light/50 dark:text-ink-dark/50">
                            {t.forum.allowedGroupsSectionLabel}
                          </div>
                        )}
                        <button
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            selectSuggestion(item);
                            inputRef.current?.focus();
                          }}
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          className={`w-full flex items-center justify-between gap-2 min-h-12 sm:min-h-0 px-3 py-2.5 sm:py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                            isSelected
                              ? "bg-primary/20 text-amber-900 dark:text-primary"
                              : "text-ink-light dark:text-ink-dark hover:bg-primary/10"
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-200">
                              <UsersRound className="size-3.5" />
                            </span>
                            <span className="truncate">{item.group.name}</span>
                          </span>
                          <span className="text-[11px] opacity-70 shrink-0 tabular-nums">
                            {t.dashboard.groups.membersCount.replace(
                              "{count}",
                              String(item.group.memberNicknames.length)
                            )}
                          </span>
                        </button>
                      </React.Fragment>
                    );
                  }

                  const showUsersHeading =
                    matchingGroups.length > 0 && idx === matchingGroups.length;
                  return (
                    <React.Fragment key={`user-${item.nickname}`}>
                      {showUsersHeading && (
                        <div className="mt-1 border-t border-primary/10 px-3 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-ink-light/50 dark:text-ink-dark/50">
                          {t.forum.allowedUsersSectionLabel}
                        </div>
                      )}
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectSuggestion(item);
                          inputRef.current?.focus();
                        }}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        className={`w-full flex items-center gap-2.5 min-h-12 sm:min-h-0 px-3 py-2.5 sm:py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-primary/20 text-amber-900 dark:text-primary"
                            : "text-ink-light dark:text-ink-dark hover:bg-primary/10"
                        }`}
                      >
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/25 text-[10px] font-bold text-ink-light dark:text-primary">
                          {getInitials(item.nickname)}
                        </span>
                        <span className="truncate">@{item.nickname}</span>
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          )}
        </div>

        {supportsGroups && unselectedGroups.length > 0 && (
          <select
            aria-label={t.forum.allowedGroupsQuickPickPlaceholder}
            value=""
            onChange={(e) => {
              if (e.target.value) {
                addGroup(e.target.value);
              }
            }}
            className="h-12 sm:h-10 w-full rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark px-2.5 text-xs font-semibold text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60 sm:w-44 shrink-0 cursor-pointer"
          >
            <option value="">
              {t.forum.allowedGroupsQuickPickPlaceholder}
            </option>
            {unselectedGroups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name} ({group.memberNicknames.length})
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
