import { describe, expect, it } from "vitest";
import {
  deleteUserGroupInList,
  getGroupsForUser,
  removeMemberFromAllGroups,
  resolvePrivateTopicParticipants,
  upsertUserGroupInList,
} from "./groups";
import { canUserAccessTopic } from "@/lib/forum/store";
import { MOCK_USER_GROUPS } from "@/lib/mocks/testFixtures";
import type { ForumTopic, UserProfile } from "@/lib/types/domain";

function getTestUserGroups() {
  return MOCK_USER_GROUPS.map((g) => ({
    ...g,
    memberNicknames: [...g.memberNicknames],
  }));
}

const OWNER_USER: UserProfile = {
  id: "mock-user-1",
  nickname: "Sam_WordNerd",
  email: "sam@crossword-assistant.app",
  defaultLanguageCode: "en",
  planTier: "free",
  dictionaryRole: "user",
  forumRole: "user",
  isSuperadmin: false,
};

const OTHER_USER: UserProfile = {
  id: "user-ninja",
  nickname: "SynonymNinja",
  email: "ninja.synonym@example.com",
  defaultLanguageCode: "en",
  planTier: "free",
  dictionaryRole: "user",
  forumRole: "user",
  isSuperadmin: false,
};

const AVAILABLE_MEMBERS = [
  { id: "user-lexicon", nickname: "LexiconWizard" },
  { id: "user-vocab", nickname: "VocabPro" },
  { id: "user-guru", nickname: "PuzzleGuru" },
  { id: "user-ninja", nickname: "SynonymNinja" },
];

describe("user groups store & private forum resolution", () => {
  it("lists groups scoped to owner and validates create/edit/delete", () => {
    const initial = getTestUserGroups();
    const samGroups = getGroupsForUser(initial, OWNER_USER);
    expect(samGroups.some((g) => g.id === "group-crossword-club")).toBe(true);
    expect(samGroups.some((g) => g.id === "group-editorial-team")).toBe(false);

    // Reject empty members
    const emptyRes = upsertUserGroupInList(initial, {
      name: "Empty Group",
      description: "",
      owner: OWNER_USER,
      memberNicknames: [],
      availableMembers: AVAILABLE_MEMBERS,
    });
    expect(emptyRes.error).toBe("empty_members");

    // Reject duplicate group name for same owner
    const dupRes = upsertUserGroupInList(initial, {
      name: "crossword club",
      description: "",
      owner: OWNER_USER,
      memberNicknames: ["SynonymNinja"],
      availableMembers: AVAILABLE_MEMBERS,
    });
    expect(dupRes.error).toBe("duplicate_name");

    // Create valid new group
    const created = upsertUserGroupInList(initial, {
      name: "Weekend Cryptics",
      description: "Friday night clue testers",
      owner: OWNER_USER,
      memberNicknames: ["LexiconWizard", "SynonymNinja"],
      availableMembers: AVAILABLE_MEMBERS,
    });
    expect(created.error).toBeUndefined();
    expect(created.group?.memberUserIds).toEqual(["user-lexicon", "user-ninja"]);

    // Non-owner cannot delete
    const blockedDelete = deleteUserGroupInList(
      created.groups,
      created.group!.id,
      OTHER_USER
    );
    expect(blockedDelete.error).toBe("unauthorized");

    // Owner can delete
    const deleted = deleteUserGroupInList(
      created.groups,
      created.group!.id,
      OWNER_USER
    );
    expect(deleted.error).toBeUndefined();
    expect(deleted.groups.some((g) => g.id === created.group!.id)).toBe(false);
  });

  it("expands selected groups and individual members without duplicates and grants access", () => {
    const groups = getGroupsForUser(getTestUserGroups(), OWNER_USER);
    const resolved = resolvePrivateTopicParticipants({
      individualNicknames: ["VocabPro", "SynonymNinja"],
      selectedGroupIds: ["group-crossword-club"],
      availableGroups: groups,
      availableMembers: AVAILABLE_MEMBERS,
      excludeNickname: OWNER_USER.nickname,
    });

    expect(resolved.allowedNicknames).toEqual([
      "VocabPro",
      "SynonymNinja",
      "LexiconWizard",
      "PuzzleGuru",
    ]);
    expect(resolved.allowedGroupIds).toEqual(["group-crossword-club"]);
    expect(resolved.allowedGroupNames).toEqual(["Crossword Club"]);

    const groupOnlyTopic: ForumTopic = {
      id: 999,
      categoryId: 1,
      title: "Group Test",
      description: "Private group discussion",
      createdBy: OWNER_USER.nickname,
      createdById: OWNER_USER.id,
      visibility: "private",
      allowedGroupIds: ["group-crossword-club"],
      allowedGroupNames: ["Crossword Club"],
      isPinned: false,
      isLocked: false,
      postCount: 0,
      lastPostAt: "2026-12-03T00:00:00.000Z",
      createdAt: "2026-12-03T00:00:00.000Z",
    };

    expect(canUserAccessTopic(groupOnlyTopic, OTHER_USER, groups)).toBe(false);
    expect(
      canUserAccessTopic(
        groupOnlyTopic,
        {
          ...OTHER_USER,
          id: "user-guru",
          nickname: "PuzzleGuru",
        },
        groups
      )
    ).toBe(true);
  });

  it("removes a soft-deleted user from all groups while keeping other members", () => {
    const initial = getTestUserGroups();
    const res = removeMemberFromAllGroups(
      initial,
      { id: "user-guru", nickname: "puzzleguru" },
      "2026-12-03T15:00:00.000Z"
    );
    expect(res.changed).toBe(true);

    const club = res.groups.find((g) => g.id === "group-crossword-club")!;
    expect(club.memberUserIds).not.toContain("user-guru");
    expect(club.memberNicknames).not.toContain("PuzzleGuru");
    expect(club.memberNicknames).toContain("LexiconWizard");

    const noOp = removeMemberFromAllGroups(res.groups, {
      id: "non-existent",
      nickname: "Nobody",
    });
    expect(noOp.changed).toBe(false);
  });
});
