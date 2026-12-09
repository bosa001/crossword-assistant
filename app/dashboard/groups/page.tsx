"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Pencil,
  Plus,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { PrivateMembersPicker } from "@/app/components/forum/PrivateMembersPicker";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  deleteUserGroupInList,
  getGroupsForUser,
  saveUserGroups,
  upsertUserGroupInList,
} from "@/lib/dashboard/groups";
import { useManagedUsersStore } from "@/lib/dashboard/useManagedUsersStore";
import { useUserGroupsStore } from "@/lib/dashboard/useUserGroupsStore";
import {
  getInitials,
  getSelectableForumMembers,
  type ForumMemberOption,
} from "@/lib/forum/store";
import { useForumStore } from "@/lib/forum/useForumStore";
import {
  MAX_GROUP_DESC_LENGTH,
  MAX_GROUP_NAME_LENGTH,
} from "@/lib/security/validation";
import type { UserGroup } from "@/lib/types/domain";

function UserGroupsContent() {
  const { user } = useAuth();
  const { t } = useI18n();
  const allGroups = useUserGroupsStore();
  const managedUsers = useManagedUsersStore();
  const forumState = useForumStore();

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | undefined>(
    undefined
  );
  const [fieldName, setFieldName] = useState("");
  const [fieldDescription, setFieldDescription] = useState("");
  const [selectedNicknames, setSelectedNicknames] = useState<string[]>([]);
  const [availableMembers, setAvailableMembers] = useState<ForumMemberOption[]>(
    []
  );
  const [modalError, setModalError] = useState<string | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<UserGroup | null>(null);

  const userGroups = useMemo(
    () => getGroupsForUser(allGroups, user),
    [allGroups, user]
  );

  if (!user) return null;

  const openCreateModal = () => {
    setEditingGroupId(undefined);
    setFieldName("");
    setFieldDescription("");
    setSelectedNicknames([]);
    setAvailableMembers(
      getSelectableForumMembers(forumState, managedUsers, user)
    );
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (group: UserGroup) => {
    setEditingGroupId(group.id);
    setFieldName(group.name);
    setFieldDescription(group.description);
    setSelectedNicknames([...group.memberNicknames]);
    setAvailableMembers(
      getSelectableForumMembers(forumState, managedUsers, user)
    );
    setModalError(null);
    setModalOpen(true);
  };

  const handleSaveGroup = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const res = upsertUserGroupInList(allGroups, {
      id: editingGroupId,
      name: fieldName,
      description: fieldDescription,
      owner: user,
      memberNicknames: selectedNicknames,
      availableMembers,
    });

    if (res.error) {
      switch (res.error) {
        case "invalid_fields":
          setModalError(t.dashboard.groups.errInvalidFields);
          return;
        case "too_long":
          setModalError(t.dashboard.groups.errTooLong);
          return;
        case "unsafe_input":
          setModalError(t.dashboard.groups.errUnsafeInput);
          return;
        case "empty_members":
          setModalError(t.dashboard.groups.errEmptyMembers);
          return;
        case "duplicate_name":
          setModalError(t.dashboard.groups.errDuplicateName);
          return;
        case "unauthorized":
          return;
      }
    }

    saveUserGroups(res.groups);
    setModalOpen(false);
    setError(null);
    setNotice(t.dashboard.groups.savedGroup);
  };

  const handleConfirmDelete = () => {
    if (!deletingGroup) return;
    const res = deleteUserGroupInList(allGroups, deletingGroup.id, user);
    if (!res.error) {
      saveUserGroups(res.groups);
      setNotice(t.dashboard.groups.deletedGroup);
      setError(null);
    }
    setDeletingGroup(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {t.dashboard.groups.title}
          </h1>
          <p className="mt-1 text-sm text-ink-light/70 dark:text-ink-dark/70 max-w-2xl">
            {t.dashboard.groups.subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex h-12 sm:h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm transition-all cursor-pointer whitespace-nowrap"
        >
          <Plus className="size-4" />
          <span>{t.dashboard.groups.addGroup}</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label={t.dashboard.groups.cancel}
            className="inline-flex size-12 sm:size-auto items-center justify-center opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-300"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label={t.dashboard.groups.cancel}
            className="inline-flex size-12 sm:size-auto items-center justify-center opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {userGroups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-primary/30 bg-surface-light/80 dark:bg-surface-dark/60 p-10 text-center">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-xl bg-primary/15 text-amber-800 dark:text-primary">
            <UsersRound className="size-6" />
          </div>
          <h2 className="text-base font-bold text-ink-light dark:text-ink-dark">
            {t.dashboard.groups.emptyTitle}
          </h2>
          <p className="mt-1.5 text-sm text-ink-light/65 dark:text-ink-dark/65 max-w-md mx-auto">
            {t.dashboard.groups.emptyDesc}
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-5 inline-flex h-12 sm:h-10 items-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer whitespace-nowrap"
          >
            <Plus className="size-4" />
            <span>{t.dashboard.groups.addGroup}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {userGroups.map((group) => {
            const countLabel =
              group.memberNicknames.length === 1
                ? t.dashboard.groups.memberCountSingular
                : t.dashboard.groups.membersCount.replace(
                    "{count}",
                    String(group.memberNicknames.length)
                  );
            return (
              <article
                key={group.id}
                className="flex flex-col justify-between rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-5 shadow-xs"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-ink-light dark:text-ink-dark truncate">
                          {group.name}
                        </h2>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-primary tabular-nums whitespace-nowrap">
                          <UsersRound className="size-3" />
                          <span>{countLabel}</span>
                        </span>
                      </div>
                      {group.description && (
                        <p className="mt-1.5 text-xs text-ink-light/70 dark:text-ink-dark/70 leading-relaxed">
                          {group.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(group)}
                        aria-label={t.dashboard.groups.editGroup}
                        title={t.dashboard.groups.editGroup}
                        className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg border border-primary/25 text-ink-light/70 dark:text-ink-dark/70 hover:border-primary hover:text-amber-800 dark:hover:text-primary cursor-pointer"
                      >
                        <Pencil className="size-4 sm:size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingGroup(group)}
                        aria-label={t.dashboard.groups.deleteGroup}
                        title={t.dashboard.groups.deleteGroup}
                        className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg border border-red-500/25 text-red-600/80 dark:text-red-400/80 hover:border-red-500/50 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="size-4 sm:size-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {group.memberNicknames.map((nick) => (
                      <span
                        key={nick}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-bg-light dark:bg-bg-dark px-2 py-1 text-xs font-semibold text-ink-light dark:text-ink-dark"
                      >
                        <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-primary/25 text-[9px] font-bold text-ink-light dark:text-primary">
                          {getInitials(nick)}
                        </span>
                        <span>@{nick}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Group Modal */}
      <ResponsiveDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        ariaLabelledBy="group-modal-title"
        maxWidthClassName="sm:max-w-lg"
        surfaceClassName="border-primary/25"
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <h2
            id="group-modal-title"
            className="text-lg font-bold text-ink-light dark:text-ink-dark"
          >
            {editingGroupId
              ? t.dashboard.groups.editGroup
              : t.dashboard.groups.addGroup}
          </h2>
          <button
            type="button"
            onClick={() => setModalOpen(false)}
            aria-label={t.dashboard.groups.cancel}
            className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <X className="size-4" />
          </button>
        </div>

        {modalError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
          >
            {modalError}
          </div>
        )}

        <form onSubmit={handleSaveGroup} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
              {t.dashboard.groups.fieldName}
            </label>
            <input
              type="text"
              maxLength={MAX_GROUP_NAME_LENGTH + 20}
              value={fieldName}
              onChange={(e) => {
                setFieldName(e.target.value);
                if (modalError) setModalError(null);
              }}
              placeholder={t.dashboard.groups.fieldNamePlaceholder}
              className="h-12 sm:h-11 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-ink-light dark:text-ink-dark mb-1.5">
              {t.dashboard.groups.fieldDescription}
            </label>
            <input
              type="text"
              maxLength={MAX_GROUP_DESC_LENGTH + 20}
              value={fieldDescription}
              onChange={(e) => setFieldDescription(e.target.value)}
              placeholder={t.dashboard.groups.fieldDescriptionPlaceholder}
              className="h-12 sm:h-11 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3.5 text-sm text-ink-light dark:text-ink-dark focus:outline-none focus:ring-2 focus:ring-primary/60"
            />
          </div>

          <PrivateMembersPicker
            availableMembers={availableMembers}
            selectedNicknames={selectedNicknames}
            onChangeSelected={(next) => {
              setSelectedNicknames(next);
              if (modalError) setModalError(null);
            }}
            excludeNickname={user.nickname}
            labelOverride={t.dashboard.groups.fieldMembers}
            hintOverride={t.dashboard.groups.fieldMembersHint}
          />

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 px-4 text-sm font-bold hover:bg-primary/10 cursor-pointer whitespace-nowrap"
            >
              {t.dashboard.groups.cancel}
            </button>
            <button
              type="submit"
              className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer whitespace-nowrap"
            >
              {t.dashboard.groups.saveGroup}
            </button>
          </div>
        </form>
      </ResponsiveDialog>

      {/* Delete Confirmation Modal */}
      <ResponsiveDialog
        open={Boolean(deletingGroup)}
        onClose={() => setDeletingGroup(null)}
        ariaLabelledBy="delete-group-title"
        maxWidthClassName="sm:max-w-md"
        surfaceClassName="border-red-500/35"
      >
        {deletingGroup && (
          <>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
                  <AlertTriangle className="size-5" />
                </div>
                <h2
                  id="delete-group-title"
                  className="text-lg font-bold text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.groups.confirmDeleteTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDeletingGroup(null)}
                aria-label={t.dashboard.groups.cancel}
                className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm leading-relaxed text-red-800 dark:text-red-200">
              {t.dashboard.groups.confirmDeleteWarning.replace(
                "{name}",
                deletingGroup.name
              )}
            </div>

            <div className="mt-5 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingGroup(null)}
                className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap"
              >
                {t.dashboard.groups.cancel}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center rounded-xl bg-red-600 hover:bg-red-700 px-5 text-sm font-bold text-white shadow-sm cursor-pointer whitespace-nowrap"
              >
                {t.dashboard.groups.confirmDeleteButton}
              </button>
            </div>
          </>
        )}
      </ResponsiveDialog>
    </div>
  );
}

export default function DashboardGroupsPage() {
  return (
    <DashboardShell>
      <UserGroupsContent />
    </DashboardShell>
  );
}
