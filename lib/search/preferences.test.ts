import { describe, expect, it } from "vitest";
import {
  MAX_RECENT_SEARCHES,
  removeSearchHistoryItemFromList,
  upsertSearchHistoryItem,
} from "./preferences";
import type { SearchHistoryItem } from "@/lib/types/domain";

describe("recent search history store", () => {
  it("deduplicates identical search signatures and updates timestamp and count", () => {
    let list: SearchHistoryItem[] = [];
    list = upsertSearchHistoryItem(list, {
      query: "w?rd",
      languageCode: "en",
      exactLength: 4,
      excludeTerms: ["x", "y"],
      includeFuzzy: true,
      resultCount: 2,
      createdAt: "2026-12-02T10:00:00.000Z",
    });
    expect(list.length).toBe(1);

    // Re-running with different term order / spacing updates existing entry
    list = upsertSearchHistoryItem(list, {
      query: "  w?rd ",
      languageCode: "en",
      exactLength: 4,
      excludeTerms: ["y", "x"],
      includeFuzzy: true,
      resultCount: 3,
      createdAt: "2026-12-02T10:05:00.000Z",
    });

    expect(list.length).toBe(1);
    expect(list[0].resultCount).toBe(3);
  });

  it("caps recent searches at MAX_RECENT_SEARCHES and supports item removal", () => {
    let list: SearchHistoryItem[] = [];
    for (let i = 0; i < MAX_RECENT_SEARCHES + 5; i++) {
      list = upsertSearchHistoryItem(list, {
        query: `word_${i}`,
        languageCode: "en",
        excludeTerms: [],
        includeFuzzy: true,
        resultCount: i,
        createdAt: `2026-12-02T10:${String(i).padStart(2, "0")}:00.000Z`,
      });
    }

    expect(list.length).toBe(MAX_RECENT_SEARCHES);
    expect(list[0].query).toBe(`word_${MAX_RECENT_SEARCHES + 4}`);

    const removed = removeSearchHistoryItemFromList(list, list[0].id);
    expect(removed.length).toBe(MAX_RECENT_SEARCHES - 1);
  });
});
