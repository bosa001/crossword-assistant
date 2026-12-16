export type PlanTier = "free" | "paid";
export type DictionaryRole = "user" | "editor" | "admin";
export type ForumRole = "user" | "editor" | "admin";
export type SubmissionStatus = "pending" | "approved" | "declined";

export type MatchReason =
  | "pattern"
  | "word"
  | "meaning"
  | "word_and_meaning"
  | "fuzzy";

export type FrequencyTier = "high" | "med" | "low";

export interface Language {
  id: number;
  code: string;
  name: string;
  nativeName: string;
  isActive: boolean;
  freqMedThreshold: number;
  freqHighThreshold: number;
  fuzzyThreshold: number;
}

export interface DictionarySystemConfig {
  languages: Language[];
  rollingWindowDays: number;
  deletedLanguageCodes?: string[];
}

export interface WordMeaning {
  id: number;
  wordId: number;
  meaning: string;
  status: SubmissionStatus;
  createdById?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface WordEntry {
  id: number;
  word: string;
  length: number;
  languageCode: string;
  status: SubmissionStatus;
  rollingHits30d: number;
  createdById?: string;
  createdBy?: string;
  createdAt?: string;
  meanings: WordMeaning[];
}

export interface SearchResultItem {
  id: number;
  word: string;
  length: number;
  languageCode: string;
  rollingHits30d: number;
  frequencyTier: FrequencyTier;
  matchReason: MatchReason;
  similarityScore?: number;
  meanings: string[];
}

export interface SearchParams {
  query: string;
  languageCode?: string;
  minLength?: number;
  maxLength?: number;
  exactLength?: number;
  minFreq?: number;
  maxFreq?: number;
  excludeTerms?: string[];
  includeFuzzy?: boolean;
  rollingWindowDays?: number;
}

export interface RecentForumPost {
  id: number;
  topicId: number;
  topicTitle: string;
  authorId?: string;
  authorName: string;
  authorInitials: string;
  timeAgoEn: string;
  timeAgoSl: string;
  excerpt: string;
}

export interface DictionaryPulseStats {
  languageCode?: string;
  totalWords: number;
  wordsAdded30d: number;
  searches30d: number;
  rollingWindowDays: number;
}

export interface WordOfTheDay {
  word: string;
  languageCode: string;
  meaningEn: string;
  meaningSl: string;
}

export interface UserProfile {
  id: string;
  nickname: string;
  email: string;
  avatarUrl?: string;
  defaultLanguageCode: string;
  planTier: PlanTier;
  dictionaryRole: DictionaryRole;
  forumRole: ForumRole;
  isSuperadmin: boolean;
}

export type SubmissionType =
  | "WORD"
  | "MEANING"
  | "EDIT_WORD"
  | "DELETE_WORD"
  | "EDIT_MEANING"
  | "DELETE_MEANING";

export interface DictionarySubmission {
  id: number;
  type: SubmissionType;
  word: string;
  languageCode: string;
  meaning: string;
  status: SubmissionStatus;
  submittedBy: string;
  submittedById: string;
  createdAt: string;
  existingWordId?: number;
  targetMeaningId?: number;
  previousWord?: string;
  previousMeaning?: string;
}

export interface ManagedUserRecord {
  id: string;
  nickname: string;
  email: string;
  avatarUrl?: string;
  planTier: PlanTier;
  forumRole: ForumRole;
  dictionaryRole: DictionaryRole;
  isSuperadmin: boolean;
  createdAt: string;
  deletedAt?: string;
  deletedBy?: string;
}

export interface UserSearchMetrics {
  todayCount: number;
  monthCount: number;
  totalCount: number;
}

export type ForumTopicSort = "newest" | "active" | "popular" | "relevance";
export type ForumPostSort = "newest" | "oldest" | "most_liked";
export type ForumTopicVisibility = "public" | "private";
export type ForumReactionType = "like" | "helpful" | "insightful" | "celebrate";
export type ForumPostReactionsMap = Partial<Record<ForumReactionType, string[]>>;

export type ForumModerationAction =
  | "pin"
  | "unpin"
  | "lock"
  | "unlock"
  | "edit_topic"
  | "delete_topic"
  | "edit_post"
  | "delete_post"
  | "visibility_change"
  | "flag_post"
  | "resolve_flag"
  | "dismiss_flag"
  | "revoke_invite";

export type ForumBadgeId =
  | "first_post"
  | "topic_starter"
  | "helpful_contributor"
  | "insightful_voice"
  | "community_pillar";

export type ForumNotificationType =
  | "reply"
  | "mention"
  | "private_invite"
  | "badge_awarded";

export type ForumPostFlagReason =
  | "spam"
  | "harassment"
  | "off_topic"
  | "inappropriate";

export type ForumPostFlagStatus = "open" | "resolved" | "dismissed";

export type ForumBackgroundJobType =
  | "recompute_gamification"
  | "sync_search_index"
  | "dispatch_notifications";

export interface ForumCategory {
  id: number;
  slug: string;
  languageCode: string;
  nameEn: string;
  nameSl: string;
  descriptionEn: string;
  descriptionSl: string;
  sortOrder?: number;
}

export interface ForumTopic {
  id: number;
  categoryId: number;
  title: string;
  description: string;
  createdBy: string;
  createdById: string;
  visibility?: ForumTopicVisibility;
  allowedUserIds?: string[];
  allowedNicknames?: string[];
  allowedGroupIds?: string[];
  allowedGroupNames?: string[];
  isPinned: boolean;
  isLocked: boolean;
  postCount: number;
  lastPostAt: string;
  createdAt: string;
  deletedAt?: string;
}

export interface UserGroup {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  ownerNickname: string;
  memberUserIds: string[];
  memberNicknames: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ForumPost {
  id: number;
  topicId: number;
  createdBy: string;
  createdById: string;
  content: string;
  replyToPostId?: number;
  likedByUserIds: string[];
  reactions?: ForumPostReactionsMap;
  isEdited: boolean;
  createdAt: string;
  deletedAt?: string;
}

export interface ForumUserBadge {
  id: string;
  userId: string;
  userNickname: string;
  badgeId: ForumBadgeId;
  awardedAt: string;
}

export interface ForumUserStats {
  userId: string;
  userNickname: string;
  topicsCount: number;
  postsCount: number;
  reactionsReceived: number;
  helpfulReceived: number;
  bookmarksReceived: number;
  points: number;
  updatedAt: string;
}

export interface ForumNotification {
  id: string;
  recipientUserId: string;
  recipientNickname: string;
  type: ForumNotificationType;
  actorId?: string;
  actorName?: string;
  topicId?: number;
  topicTitle?: string;
  postId?: number;
  badgeId?: ForumBadgeId;
  excerpt?: string;
  isRead: boolean;
  createdAt: string;
}

export interface ForumPostFlag {
  id: number;
  postId: number;
  topicId: number;
  topicTitle: string;
  postAuthorName: string;
  postExcerpt: string;
  reportedById: string;
  reportedByName: string;
  reason: ForumPostFlagReason;
  details?: string;
  status: ForumPostFlagStatus;
  resolvedById?: string;
  resolvedByName?: string;
  resolvedAt?: string;
  resolutionNote?: string;
  postDeletedByReport?: boolean;
  createdAt: string;
}

export interface ForumBackgroundJob {
  id: string;
  type: ForumBackgroundJobType;
  status: "queued" | "completed";
  payloadSummary: string;
  createdAt: string;
  completedAt?: string;
}

export interface ForumSearchFilters {
  query?: string;
  categoryId?: number | "all";
  languageCode?: string | "all";
  author?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: ForumTopicSort;
  bookmarkedOnly?: boolean;
}

export interface ForumSearchHit {
  topic: ForumTopic;
  score: number;
  matchedIn: ("title" | "description" | "post")[];
  matchedPostId?: number;
  matchedPostExcerpt?: string;
  matchedPostAuthor?: string;
}

export interface ForumModerationLogEntry {
  id: number;
  action: ForumModerationAction;
  actorName: string;
  actorId: string;
  topicId: number;
  topicTitle: string;
  postId?: number;
  details?: string;
  createdAt: string;
}

export interface SearchFilterPreferences {
  exactLength: string;
  minFreq: string;
  maxFreq: string;
  excludeInput: string;
  includeFuzzy: boolean;
}

export interface SearchHistoryItem {
  id: string;
  query: string;
  languageCode: string;
  exactLength?: number;
  minFreq?: number;
  maxFreq?: number;
  excludeTerms: string[];
  includeFuzzy: boolean;
  resultCount: number;
  createdAt: string;
}
