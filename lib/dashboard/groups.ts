import { MOCK_USER_GROUPS } from "@/lib/mocks/data";
import type { ForumMemberOption } from "@/lib/forum/store";
import { safeJsonParse, validateGroupInput } from "@/lib/security/validation";
import type { UserGroup, UserProfile } from "@/lib/types/domain";

export const USER_GROUPS_STORAGE_KEY = "ca-mock-user-groups-v1";
export const USER_GROUPS_UPDATED_EVENT = "ca-user-groups-updated";

export function getInitialUserGroups(): UserGroup[] {
  return MOCK_USER_GROUPS;
}

export function loadUserGroups(): UserGroup[] {
  if (typeof window === "undefined") return getInitialUserGroups();
  try {
    const raw = window.localStorage.getItem(USER_GROUPS_STORAGE_KEY);
    if (raw) {
      const parsed = safeJsonParse<unknown>(raw, "user-groups-storage");
      if (Array.isArray(parsed)) return parsed as UserGroup[];
    }
  } catch {
    // ignore storage errors
  }
  return getInitialUserGroups();
}

export function saveUserGroups(groups: UserGroup[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(USER_GROUPS_STORAGE_KEY, JSON.stringify(groups));
    window.dispatchEvent(new Event(USER_GROUPS_UPDATED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function getGroupsForUser(
  groups: UserGroup[],
  user: UserProfile | null
): UserGroup[] {
  if (!user) return [];
  const lowerNick = user.nickname.trim().toLowerCase();
  return groups
    .filter(
      (g) =>
        g.ownerId === user.id ||
        g.ownerNickname.trim().toLowerCase() === lowerNick
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function isUserInGroup(
  group: UserGroup,
  user: UserProfile | null
): boolean {
  if (!user) return false;
  if (group.memberUserIds.includes(user.id)) return true;
  const lowerNick = user.nickname.trim().toLowerCase();
  return group.memberNicknames.some(
    (nick) => nick.trim().toLowerCase() === lowerNick
  );
}

export function upsertUserGroupInList(
  groups: UserGroup[],
  input: {
    id?: string;
    name: string;
    description: string;
    owner: UserProfile | null;
    memberNicknames: string[];
    availableMembers: ForumMemberOption[];
    nowIso?: string;
  }
): {
  groups: UserGroup[];
  group?: UserGroup;
  error?:
    | "unauthorized"
    | "invalid_fields"
    | "too_long"
    | "unsafe_input"
    | "empty_members"
    | "duplicate_name";
} {
  if (!input.owner) {
    return { groups, error: "unauthorized" };
  }

  const check = validateGroupInput(
    { name: input.name, description: input.description },
    "user-groups"
  );
  if (!check.ok) {
    if (check.errorCode === "unsafe_input") {
      return { groups, error: "unsafe_input" };
    }
    if (check.errorCode === "too_long") {
      return { groups, error: "too_long" };
    }
    return { groups, error: "invalid_fields" };
  }

  const cleanName = check.value.name;
  const cleanDescription = check.value.description;

  const ownerLower = input.owner.nickname.trim().toLowerCase();
  const seenNick = new Set<string>();
  const cleanMemberNicknames: string[] = [];
  for (const rawNick of input.memberNicknames) {
    const clean = rawNick.trim();
    const lower = clean.toLowerCase();
    if (!clean || lower === ownerLower || seenNick.has(lower)) continue;
    seenNick.add(lower);
    cleanMemberNicknames.push(clean);
  }

  if (cleanMemberNicknames.length === 0) {
    return { groups, error: "empty_members" };
  }

  const lowerName = cleanName.toLowerCase();
  const duplicate = groups.find((g) => {
    if (input.id && g.id === input.id) return false;
    const sameOwner =
      g.ownerId === input.owner!.id ||
      g.ownerNickname.trim().toLowerCase() === ownerLower;
    return sameOwner && g.name.trim().toLowerCase() === lowerName;
  });
  if (duplicate) {
    return { groups, error: "duplicate_name" };
  }

  const memberUserIds = Array.from(
    new Set(
      input.availableMembers
        .filter((m) => seenNick.has(m.nickname.trim().toLowerCase()) && m.id)
        .map((m) => m.id!)
    )
  );

  const nowIso = input.nowIso ?? new Date().toISOString();

  if (input.id) {
    const target = groups.find((g) => g.id === input.id);
    if (!target) {
      return { groups, error: "invalid_fields" };
    }
    const isOwner =
      target.ownerId === input.owner.id ||
      target.ownerNickname.trim().toLowerCase() === ownerLower;
    if (!isOwner) {
      return { groups, error: "unauthorized" };
    }
    const updatedGroup: UserGroup = {
      ...target,
      name: cleanName,
      description: cleanDescription,
      memberNicknames: cleanMemberNicknames,
      memberUserIds,
      updatedAt: nowIso,
    };
    return {
      groups: groups.map((g) => (g.id === input.id ? updatedGroup : g)),
      group: updatedGroup,
    };
  }

  const newGroup: UserGroup = {
    id: `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    description: cleanDescription,
    ownerId: input.owner.id,
    ownerNickname: input.owner.nickname,
    memberUserIds,
    memberNicknames: cleanMemberNicknames,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    groups: [newGroup, ...groups],
    group: newGroup,
  };
}

export function deleteUserGroupInList(
  groups: UserGroup[],
  groupId: string,
  actor: UserProfile | null
): { groups: UserGroup[]; error?: "not_found" | "unauthorized" } {
  const target = groups.find((g) => g.id === groupId);
  if (!target) return { groups, error: "not_found" };
  if (!actor) return { groups, error: "unauthorized" };

  const isOwner =
    target.ownerId === actor.id ||
    target.ownerNickname.trim().toLowerCase() === actor.nickname.trim().toLowerCase();
  if (!isOwner) {
    return { groups, error: "unauthorized" };
  }

  return {
    groups: groups.filter((g) => g.id !== groupId),
  };
}

export function resolvePrivateTopicParticipants(input: {
  individualNicknames: string[];
  selectedGroupIds: string[];
  availableGroups: UserGroup[];
  availableMembers: ForumMemberOption[];
  excludeNickname?: string;
}): {
  allowedNicknames: string[];
  allowedUserIds: string[];
  allowedGroupIds: string[];
  allowedGroupNames: string[];
} {
  const excludeLower = input.excludeNickname?.trim().toLowerCase();
  const nickSet = new Set<string>();
  const allowedNicknames: string[] = [];
  const userIdSet = new Set<string>();

  const addNickname = (raw: string) => {
    const clean = raw.trim();
    const lower = clean.toLowerCase();
    if (!clean || (excludeLower && lower === excludeLower) || nickSet.has(lower)) {
      return;
    }
    nickSet.add(lower);
    allowedNicknames.push(clean);
  };

  for (const nick of input.individualNicknames) {
    addNickname(nick);
  }

  const matchedGroups = input.availableGroups.filter((g) =>
    input.selectedGroupIds.includes(g.id)
  );

  for (const group of matchedGroups) {
    for (const nick of group.memberNicknames) {
      addNickname(nick);
    }
    for (const uid of group.memberUserIds) {
      if (uid) userIdSet.add(uid);
    }
  }

  for (const member of input.availableMembers) {
    if (member.id && nickSet.has(member.nickname.trim().toLowerCase())) {
      userIdSet.add(member.id);
    }
  }

  return {
    allowedNicknames,
    allowedUserIds: Array.from(userIdSet),
    allowedGroupIds: matchedGroups.map((g) => g.id),
    allowedGroupNames: matchedGroups.map((g) => g.name),
  };
}

export function removeMemberFromAllGroups(
  groups: UserGroup[],
  target: { id?: string; nickname: string },
  nowIso = new Date().toISOString()
): { groups: UserGroup[]; changed: boolean } {
  const targetId = target.id?.trim();
  const targetNickLower = target.nickname.trim().toLowerCase();
  let changed = false;

  const nextGroups = groups.map((group) => {
    const nextIds = targetId
      ? group.memberUserIds.filter((uid) => uid !== targetId)
      : group.memberUserIds;
    const nextNicks = targetNickLower
      ? group.memberNicknames.filter(
          (nick) => nick.trim().toLowerCase() !== targetNickLower
        )
      : group.memberNicknames;

    if (
      nextIds.length !== group.memberUserIds.length ||
      nextNicks.length !== group.memberNicknames.length
    ) {
      changed = true;
      return {
        ...group,
        memberUserIds: nextIds,
        memberNicknames: nextNicks,
        updatedAt: nowIso,
      };
    }
    return group;
  });

  return { groups: nextGroups, changed };
}
