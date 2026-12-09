export interface ActiveMentionMatch {
  start: number;
  end: number;
  query: string;
}

/**
 * Detects an active @username mention immediately before the cursor position.
 * Ignores email-like strings where `@` is not at start-of-text or preceded by whitespace.
 */
export function findActiveMention(
  text: string,
  cursorPos: number
): ActiveMentionMatch | null {
  const safeCursor = Math.max(0, Math.min(cursorPos, text.length));
  const beforeCursor = text.slice(0, safeCursor);

  const atIndex = beforeCursor.lastIndexOf("@");
  if (atIndex === -1) return null;

  if (atIndex > 0 && !/\s/.test(beforeCursor[atIndex - 1])) {
    return null;
  }

  const fragment = beforeCursor.slice(atIndex + 1);
  if (/\s/.test(fragment)) return null;
  if (!/^[A-Za-z0-9_.-]*$/.test(fragment)) return null;

  return {
    start: atIndex,
    end: safeCursor,
    query: fragment,
  };
}

export function filterMentionCandidates(
  nicknames: string[],
  query: string,
  limit = 6
): string[] {
  const needle = query.trim().toLowerCase();
  const matches = nicknames.filter((nick) =>
    needle ? nick.toLowerCase().includes(needle) : true
  );

  // Rank prefix matches first, then alphabetical
  return matches
    .sort((a, b) => {
      const aStarts = needle && a.toLowerCase().startsWith(needle) ? 0 : 1;
      const bStarts = needle && b.toLowerCase().startsWith(needle) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.localeCompare(b);
    })
    .slice(0, limit);
}

export function applyMentionCompletion(
  text: string,
  match: ActiveMentionMatch,
  nickname: string
): { nextText: string; nextCursor: number } {
  const inserted = `@${nickname} `;
  const nextText =
    text.slice(0, match.start) + inserted + text.slice(match.end);
  return {
    nextText,
    nextCursor: match.start + inserted.length,
  };
}
