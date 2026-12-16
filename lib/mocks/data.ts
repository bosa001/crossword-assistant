import type {
  DictionaryPulseStats,
  DictionarySubmission,
  ForumCategory,
  ForumModerationLogEntry,
  ForumPost,
  ForumTopic,
  Language,
  ManagedUserRecord,
  RecentForumPost,
  UserGroup,
  WordEntry,
  WordOfTheDay,
} from "@/lib/types/domain";

export const MOCK_LANGUAGES: Language[] = [];

export const MOCK_WORDS: WordEntry[] = [];

export const MOCK_DICTIONARY_STATS: DictionaryPulseStats = {
  totalWords: 0,
  wordsAdded30d: 0,
  searches30d: 0,
  rollingWindowDays: 30,
};

export const MOCK_WORD_OF_THE_DAY: WordOfTheDay = {
  word: "",
  languageCode: "en",
  meaningEn: "",
  meaningSl: "",
};

export const MOCK_SUBMISSIONS: DictionarySubmission[] = [];


export const MOCK_MANAGED_USERS: ManagedUserRecord[] = [];

export const MOCK_FORUM_CATEGORIES: ForumCategory[] = [
  {
    id: 1,
    slug: "crossword",
    languageCode: "en",
    nameEn: "Crossword",
    nameSl: "Križanke",
    descriptionEn: "General crossword strategies, grids, and daily challenges.",
    descriptionSl: "Splošne strategije reševanja križank in dnevni izzivi.",
    sortOrder: 1,
  },
  {
    id: 2,
    slug: "puzzles-help",
    languageCode: "en",
    nameEn: "Puzzles Help",
    nameSl: "Pomoč pri ugankah",
    descriptionEn: "Stuck on a clue? Ask the community for hints and patterns.",
    descriptionSl: "Se ti je zataknilo pri namigu? Vprašaj skupnost za pomoč.",
    sortOrder: 2,
  },
  {
    id: 3,
    slug: "feedback",
    languageCode: "en",
    nameEn: "Feedback",
    nameSl: "Predlogi in mnenja",
    descriptionEn: "Feature requests, bug reports, and dictionary suggestions.",
    descriptionSl: "Predlogi za izboljšave, prijave napak in predlogi za slovar.",
    sortOrder: 3,
  },
  {
    id: 4,
    slug: "lounge",
    languageCode: "en",
    nameEn: "Lounge",
    nameSl: "Sproščeni kotiček",
    descriptionEn: "Off-topic chats about books, wordplay, and hobbies.",
    descriptionSl: "Sproščeni pogovori o knjigah, besednih igrah in hobijih.",
    sortOrder: 4,
  },
  {
    id: 5,
    slug: "general-discussion",
    languageCode: "en",
    nameEn: "General Discussion",
    nameSl: "Splošna razprava",
    descriptionEn: "Announcements and community conversations.",
    descriptionSl: "Obvestila in splošne razprave skupnosti.",
    sortOrder: 5,
  },
  {
    id: 6,
    slug: "crossword",
    languageCode: "sl",
    nameEn: "Crossword (SL)",
    nameSl: "Križanke (SL)",
    descriptionEn: "Slovenian crossword strategies, grids, and daily challenges.",
    descriptionSl: "Slovenske strategije reševanja križank in dnevni izzivi.",
    sortOrder: 6,
  },
  {
    id: 7,
    slug: "puzzles-help",
    languageCode: "sl",
    nameEn: "Puzzles Help (SL)",
    nameSl: "Pomoč pri ugankah (SL)",
    descriptionEn: "Ask for hints on Slovenian clues and crossword patterns.",
    descriptionSl: "Vprašaj skupnost za namige pri slovenskih ugankah.",
    sortOrder: 7,
  },
];

export const MOCK_FORUM_TOPICS: ForumTopic[] = [
  {
    id: 101,
    categoryId: 1,
    title: "General Crossword Discussion",
    description:
      "A place to discuss anything related to crossword puzzles, solving strategies, and daily challenges.",
    createdBy: "AlexMorgan",
    createdById: "user-alex",
    isPinned: true,
    isLocked: false,
    postCount: 6,
    lastPostAt: "2026-12-02T10:15:00.000Z",
    createdAt: "2026-11-20T09:00:00.000Z",
  },
  {
    id: 102,
    categoryId: 3,
    title: "Bug Report & Search Tips",
    description:
      "Share observations about wildcard patterns, Word of the Day clues, or anything unexpected in search.",
    createdBy: "JaneDoe",
    createdById: "user-jane",
    isPinned: false,
    isLocked: false,
    postCount: 2,
    lastPostAt: "2026-12-02T07:30:00.000Z",
    createdAt: "2026-11-24T11:20:00.000Z",
  },
  {
    id: 103,
    categoryId: 2,
    title: "Tips for Advanced Filters",
    description:
      "How do you combine excluded letters with word length and 30-day frequency filters?",
    createdBy: "ChrisP",
    createdById: "user-chris",
    isPinned: false,
    isLocked: false,
    postCount: 2,
    lastPostAt: "2026-12-01T19:45:00.000Z",
    createdAt: "2026-11-25T15:10:00.000Z",
  },
  {
    id: 104,
    categoryId: 5,
    title: "Community Word Suggestions",
    description:
      "Coordinate bilingual Slovenian and English crossword staples to expand the community dictionary.",
    createdBy: "Sam_WordNerd",
    createdById: "mock-user-1",
    isPinned: false,
    isLocked: false,
    postCount: 2,
    lastPostAt: "2026-12-01T14:00:00.000Z",
    createdAt: "2026-11-26T08:40:00.000Z",
  },
  {
    id: 105,
    categoryId: 3,
    title: "Dark Mode & UI Feedback",
    description:
      "Share thoughts on readability, warm gold contrast in dark mode, and upcoming workspace tools.",
    createdBy: "PuzzleMaster",
    createdById: "user-puzzle",
    isPinned: false,
    isLocked: false,
    postCount: 2,
    lastPostAt: "2026-11-30T16:10:00.000Z",
    createdAt: "2026-11-22T13:05:00.000Z",
  },
  {
    id: 106,
    categoryId: 2,
    title: "Weekly Sunday Crossword Help",
    description:
      "Need a second pair of eyes on tricky Sunday themes or cryptic wordplay? Drop your pattern here.",
    createdBy: "VocabPro",
    createdById: "user-vocab",
    isPinned: false,
    isLocked: false,
    postCount: 1,
    lastPostAt: "2026-11-29T18:00:00.000Z",
    createdAt: "2026-11-28T10:00:00.000Z",
  },
  {
    id: 107,
    categoryId: 4,
    title: "Off-Topic Lounge",
    description:
      "Chat about books, word games, etymology trivia, or anything outside the crossword grid.",
    createdBy: "LexiconWizard",
    createdById: "user-lexicon",
    visibility: "public",
    isPinned: false,
    isLocked: true,
    postCount: 1,
    lastPostAt: "2026-11-27T12:00:00.000Z",
    createdAt: "2026-11-21T17:30:00.000Z",
  },
  {
    id: 108,
    categoryId: 5,
    title: "Editorial Wordpack Planning",
    description:
      "Private invitation-only thread for reviewing upcoming bilingual crossword packs with selected contributors.",
    createdBy: "LexiconWizard",
    createdById: "user-lexicon",
    visibility: "private",
    allowedUserIds: ["user-vocab", "mock-user-1"],
    allowedNicknames: ["VocabPro", "Sam_WordNerd"],
    isPinned: false,
    isLocked: false,
    postCount: 1,
    lastPostAt: "2026-11-30T09:15:00.000Z",
    createdAt: "2026-11-29T08:00:00.000Z",
  },
];

export const MOCK_FORUM_POSTS: ForumPost[] = [
  {
    id: 5001,
    topicId: 101,
    createdBy: "JaneDoe",
    createdById: "user-jane",
    content:
      "For weekend grids, I usually scan all the clues first for fill-in-the-blank entries or proper nouns. Building one corner early helps unlock tricky crossings!",
    likedByUserIds: ["user-alex", "user-chris", "user-vocab"],
    reactions: {
      like: ["user-alex", "user-chris", "user-vocab"],
      helpful: ["mock-user-1", "user-alex"],
    },
    isEdited: false,
    createdAt: "2026-11-21T10:00:00.000Z",
  },
  {
    id: 5002,
    topicId: 101,
    createdBy: "ChrisP",
    createdById: "user-chris",
    content:
      "Taking a short break and returning with fresh eyes always works wonders when two crossing clues feel impossible.",
    likedByUserIds: ["user-jane", "mock-user-1"],
    reactions: {
      like: ["user-jane", "mock-user-1"],
      celebrate: ["user-alex"],
    },
    isEdited: false,
    createdAt: "2026-11-23T14:15:00.000Z",
  },
  {
    id: 5003,
    topicId: 101,
    createdBy: "PuzzleMaster",
    createdById: "user-puzzle",
    content:
      "I also love searching **meaning keywords** alongside exact word length when I have zero letters filled in yet.",
    likedByUserIds: ["user-alex", "user-jane", "user-chris", "user-lexicon"],
    reactions: {
      like: ["user-alex", "user-jane", "user-chris", "user-lexicon"],
      helpful: ["user-vocab", "mock-user-1"],
      insightful: ["user-lexicon", "user-vocab"],
    },
    isEdited: false,
    createdAt: "2026-11-26T09:45:00.000Z",
  },
  {
    id: 5004,
    topicId: 101,
    createdBy: "Sam_WordNerd",
    createdById: "mock-user-1",
    content:
      "Completely agree with @PuzzleMaster! Combining `?` wildcards with excluded letters makes narrowing 5-letter clues effortless.",
    replyToPostId: 5003,
    likedByUserIds: ["user-puzzle"],
    reactions: {
      like: ["user-puzzle"],
      helpful: ["user-vocab", "user-lexicon"],
      insightful: ["user-puzzle", "user-alex"],
      celebrate: ["user-vocab"],
    },
    isEdited: false,
    createdAt: "2026-11-29T16:20:00.000Z",
  },
  {
    id: 5005,
    topicId: 101,
    createdBy: "LexiconWizard",
    createdById: "user-lexicon",
    content:
      "Has anyone tried solving from the bottom-right corner upwards? Surprisingly effective for breaking habitual blind spots.",
    likedByUserIds: ["user-vocab"],
    reactions: {
      like: ["user-vocab"],
      insightful: ["mock-user-1"],
    },
    isEdited: false,
    createdAt: "2026-12-01T11:30:00.000Z",
  },
  {
    id: 5006,
    topicId: 101,
    createdBy: "AlexMorgan",
    createdById: "user-alex",
    content:
      "Can anyone find a 7-letter word with 'q' but no 'u' for today's bonus clue?",
    likedByUserIds: ["user-jane", "user-vocab"],
    isEdited: false,
    createdAt: "2026-12-02T10:15:00.000Z",
  },
  {
    id: 5007,
    topicId: 102,
    createdBy: "AlexMorgan",
    createdById: "user-alex",
    content:
      "Tip: when you include `*` or `?`, search intentionally matches *words only* so clue descriptions don't pollute pattern results.",
    likedByUserIds: ["user-jane"],
    reactions: {
      like: ["user-jane"],
      helpful: ["user-chris", "mock-user-1"],
    },
    isEdited: false,
    createdAt: "2026-11-25T09:00:00.000Z",
  },
  {
    id: 5008,
    topicId: 102,
    createdBy: "JaneDoe",
    createdById: "user-jane",
    content: "The Word of the Day was a tough one today, great pick!",
    likedByUserIds: ["user-alex", "mock-user-1"],
    isEdited: false,
    createdAt: "2026-12-02T07:30:00.000Z",
  },
  {
    id: 5009,
    topicId: 103,
    createdBy: "VocabPro",
    createdById: "user-vocab",
    content:
      "Enter comma-separated letters in *Excluded words or letters* (e.g. `x, y, z`) and pair it with **Word Length**.",
    likedByUserIds: ["user-chris"],
    reactions: {
      like: ["user-chris"],
      helpful: ["user-alex", "mock-user-1"],
    },
    isEdited: false,
    createdAt: "2026-11-27T12:10:00.000Z",
  },
  {
    id: 5010,
    topicId: 103,
    createdBy: "ChrisP",
    createdById: "user-chris",
    content: "How do you combine excluded letters with length when using fuzzy suggestions?",
    likedByUserIds: [],
    isEdited: false,
    createdAt: "2026-12-01T19:45:00.000Z",
  },
  {
    id: 5011,
    topicId: 104,
    createdBy: "VocabPro",
    createdById: "user-vocab",
    content:
      "Remember that if a word already exists in **Manage Dictionary**, you can submit an extra meaning directly without creating a duplicate entry.",
    likedByUserIds: ["mock-user-1"],
    reactions: {
      like: ["mock-user-1"],
      helpful: ["user-lexicon"],
      insightful: ["user-lexicon", "mock-user-1"],
    },
    isEdited: false,
    createdAt: "2026-11-28T10:30:00.000Z",
  },
  {
    id: 5012,
    topicId: 104,
    createdBy: "Sam_WordNerd",
    createdById: "mock-user-1",
    content: "Added 5 new Slovenian crossword staples today!",
    likedByUserIds: ["user-lexicon", "user-vocab"],
    reactions: {
      like: ["user-lexicon", "user-vocab"],
      celebrate: ["user-lexicon"],
    },
    isEdited: false,
    createdAt: "2026-12-01T14:00:00.000Z",
  },
  {
    id: 5013,
    topicId: 105,
    createdBy: "WordExplorer",
    createdById: "user-explorer",
    content:
      "Switching between EN and SL while keeping dark mode active works super smoothly.",
    likedByUserIds: ["user-puzzle"],
    isEdited: false,
    createdAt: "2026-11-24T18:00:00.000Z",
  },
  {
    id: 5014,
    topicId: 105,
    createdBy: "PuzzleMaster",
    createdById: "user-puzzle",
    content: "Love the warm gold contrast in dark mode.",
    likedByUserIds: ["user-lexicon"],
    isEdited: false,
    createdAt: "2026-11-30T16:10:00.000Z",
  },
  {
    id: 5015,
    topicId: 106,
    createdBy: "WordExplorer",
    createdById: "user-explorer",
    content:
      "Looking for a 9-letter English word meaning *happy chance discovery* — found `Serendipity`? Wait, that's 11 letters, turns out my grid had two words merged!",
    likedByUserIds: ["user-vocab"],
    isEdited: false,
    createdAt: "2026-11-29T18:00:00.000Z",
  },
  {
    id: 5016,
    topicId: 107,
    createdBy: "LexiconWizard",
    createdById: "user-lexicon",
    content:
      "This archive lounge thread is locked as a reference example of locked-topic behavior.",
    likedByUserIds: [],
    isEdited: false,
    createdAt: "2026-11-27T12:00:00.000Z",
  },
  {
    id: 5017,
    topicId: 108,
    createdBy: "VocabPro",
    createdById: "user-vocab",
    content:
      "Welcome @Sam_WordNerd! Let's review the December Slovenian theme words here before publishing.",
    likedByUserIds: ["user-lexicon"],
    isEdited: false,
    createdAt: "2026-11-30T09:15:00.000Z",
  },
];

export const MOCK_FORUM_DEFAULT_FAVORITES: number[] = [101, 103];

export const MOCK_FORUM_DEFAULT_BOOKMARKS: Record<string, number[]> = {
  "mock-user-1": [5003, 5009],
  "user-lexicon": [5004],
};

export const MOCK_FORUM_DEFAULT_NOTIFICATIONS = [
  {
    id: "notif-seed-1",
    recipientUserId: "mock-user-1",
    recipientNickname: "Sam_WordNerd",
    type: "mention" as const,
    actorId: "user-vocab",
    actorName: "VocabPro",
    topicId: 108,
    topicTitle: "Editorial Wordpack Planning",
    postId: 5017,
    excerpt: "Welcome @Sam_WordNerd! Let's review the December Slovenian theme words here before publishing.",
    isRead: false,
    createdAt: "2026-11-30T09:15:00.000Z",
  },
  {
    id: "notif-seed-2",
    recipientUserId: "mock-user-1",
    recipientNickname: "Sam_WordNerd",
    type: "private_invite" as const,
    actorId: "user-lexicon",
    actorName: "LexiconWizard",
    topicId: 108,
    topicTitle: "Editorial Wordpack Planning",
    isRead: false,
    createdAt: "2026-11-29T08:05:00.000Z",
  },
  {
    id: "notif-seed-3",
    recipientUserId: "user-puzzle",
    recipientNickname: "PuzzleMaster",
    type: "reply" as const,
    actorId: "mock-user-1",
    actorName: "Sam_WordNerd",
    topicId: 101,
    topicTitle: "General Crossword Discussion",
    postId: 5004,
    excerpt: "Completely agree with @PuzzleMaster! Combining `?` wildcards with excluded letters makes narrowing 5-letter clues effortless.",
    isRead: false,
    createdAt: "2026-11-29T16:20:00.000Z",
  },
];

export const MOCK_FORUM_DEFAULT_FLAGS = [
  {
    id: 7001,
    postId: 5015,
    topicId: 106,
    topicTitle: "Weekly Sunday Crossword Help",
    postAuthorName: "WordExplorer",
    postExcerpt:
      "Looking for a 9-letter English word meaning happy chance discovery — found Serendipity?",
    reportedById: "mock-user-1",
    reportedByName: "Sam_WordNerd",
    reason: "off_topic" as const,
    details: "Check if this clue belongs in Crossword category instead.",
    status: "open" as const,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
];

export const MOCK_FORUM_MODERATION_LOGS: ForumModerationLogEntry[] = [
  {
    id: 9001,
    action: "pin",
    actorName: "VocabPro",
    actorId: "user-vocab",
    topicId: 101,
    topicTitle: "General Crossword Discussion",
    details: "Pinned community welcome thread to the top of the topic list.",
    createdAt: "2026-11-21T08:30:00.000Z",
  },
  {
    id: 9002,
    action: "lock",
    actorName: "LexiconWizard",
    actorId: "user-lexicon",
    topicId: 107,
    topicTitle: "Off-Topic Lounge",
    details: "Locked archive thread for reference.",
    createdAt: "2026-11-27T12:05:00.000Z",
  },
];

export const MOCK_USER_GROUPS: UserGroup[] = [];
