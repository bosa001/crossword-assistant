import type { ForumCategory } from "@/lib/types/domain";

export interface CategoryAccent {
  borderLeftClass: string;
  badgeClass: string;
  dotClass: string;
}

const SLUG_ACCENTS: Record<string, CategoryAccent> = {
  crossword: {
    borderLeftClass: "border-l-amber-500",
    badgeClass:
      "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300",
    dotClass: "bg-amber-500",
  },
  "puzzles-help": {
    borderLeftClass: "border-l-sky-500",
    badgeClass:
      "border-sky-500/30 bg-sky-500/12 text-sky-800 dark:text-sky-300",
    dotClass: "bg-sky-500",
  },
  feedback: {
    borderLeftClass: "border-l-emerald-500",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
  },
  lounge: {
    borderLeftClass: "border-l-violet-500",
    badgeClass:
      "border-violet-500/30 bg-violet-500/12 text-violet-800 dark:text-violet-300",
    dotClass: "bg-violet-500",
  },
  "general-discussion": {
    borderLeftClass: "border-l-indigo-500",
    badgeClass:
      "border-indigo-500/30 bg-indigo-500/12 text-indigo-800 dark:text-indigo-300",
    dotClass: "bg-indigo-500",
  },
};

const FALLBACK_ACCENTS: CategoryAccent[] = [
  SLUG_ACCENTS.crossword,
  SLUG_ACCENTS["puzzles-help"],
  SLUG_ACCENTS.feedback,
  SLUG_ACCENTS.lounge,
  SLUG_ACCENTS["general-discussion"],
];

export function getCategoryAccent(
  category: Pick<ForumCategory, "id" | "slug"> | undefined,
  fallbackCategoryId = 0
): CategoryAccent {
  if (category?.slug && SLUG_ACCENTS[category.slug]) {
    return SLUG_ACCENTS[category.slug];
  }
  const id = Math.abs(category?.id ?? fallbackCategoryId);
  return FALLBACK_ACCENTS[id % FALLBACK_ACCENTS.length];
}
