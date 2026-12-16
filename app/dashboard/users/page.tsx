"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Pencil,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { DeletedUserBadge } from "@/app/components/common/DeletedUserBadge";
import { ResponsiveDialog } from "@/app/components/common/ResponsiveDialog";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  loadUserGroups,
  removeMemberFromAllGroups,
  saveUserGroups,
} from "@/lib/dashboard/groups";
import {
  ensureUserInManagedList,
  formatSubmissionDateTooltip,
  isManagedUserDeleted,
  saveManagedUsers,
} from "@/lib/dashboard/store";
import {
  loadForumState,
  removeUserFromPrivateTopicsInState,
  saveForumState,
} from "@/lib/forum/store";
import type {
  DictionaryRole,
  ForumRole,
  ManagedUserRecord,
  PlanTier,
} from "@/lib/types/domain";

type UserStatusFilter = "active" | "deleted" | "all";

interface AdminUsersApiResponse {
  ok?: boolean;
  users?: ManagedUserRecord[];
  user?: ManagedUserRecord | null;
  error?: string;
  detail?: string;
}

function UsersContent() {
  const { user, updateMockRoles } = useAuth();
  const { locale, t } = useI18n();

  const [remoteUsers, setRemoteUsers] = useState<ManagedUserRecord[]>([]);
  const [hasLoaded, setHasLoaded] = useState<boolean>(false);
  const [isMutating, setIsMutating] = useState<boolean>(false);

  const [statusFilter, setStatusFilter] = useState<UserStatusFilter>("active");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [pageSize] = useState<number>(8);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editingUser, setEditingUser] = useState<ManagedUserRecord | null>(null);
  const [editPlan, setEditPlan] = useState<PlanTier>("free");
  const [editForumRole, setEditForumRole] = useState<ForumRole>("user");
  const [editDictRole, setEditDictRole] = useState<DictionaryRole>("user");
  const [editSuperadmin, setEditSuperadmin] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [deletingUser, setDeletingUser] = useState<ManagedUserRecord | null>(
    null
  );

  const mapApiError = useCallback(
    (code?: string, detail?: string): string => {
      switch (code) {
        case "self_superadmin_required":
          return t.dashboard.users.errSelfSuperadmin;
        case "last_superadmin":
          return t.dashboard.users.errLastSuperadmin;
        case "self_delete":
          return t.dashboard.users.selfDeleteDisabled;
        case "rls_denied":
          return detail
            ? `${t.dashboard.users.errRlsDenied} (${detail})`
            : t.dashboard.users.errRlsDenied;
        case "schema_mismatch":
          return detail
            ? `${t.dashboard.users.errSchemaMismatch} (${detail})`
            : t.dashboard.users.errSchemaMismatch;
        case "invalid_input":
          return detail
            ? `${t.dashboard.users.errInvalidInput} (${detail})`
            : t.dashboard.users.errInvalidInput;
        case "not_found":
          return t.dashboard.users.errNotFound;
        case "forbidden_origin":
          return `${t.dashboard.users.errDatabase} (forbidden_origin)`;
        case "unauthorized":
        case "superadmin_required":
          return t.dashboard.users.accessDeniedDesc;
        case "supabase_not_configured":
          return t.auth.validation.supabaseNotConfigured;
        default:
          return detail
            ? `${t.dashboard.users.errDatabase} (${detail})`
            : t.dashboard.users.errDatabase;
      }
    },
    [t]
  );

  const syncUsersList = useCallback(
    (nextList: ManagedUserRecord[]) => {
      const synced = user
        ? ensureUserInManagedList(nextList, user)
        : nextList;
      setRemoteUsers(synced);
      saveManagedUsers(synced);
    },
    [user]
  );

  useEffect(() => {
    if (!user?.isSuperadmin) return;
    let active = true;

    fetch("/api/admin/users", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (res) => {
        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("application/json")) {
          return {
            ok: false,
            error: "database_error",
            detail: `get_http_${res.status}`,
          } as AdminUsersApiResponse;
        }
        return (await res.json()) as AdminUsersApiResponse;
      })
      .then((data) => {
        if (!active) return;
        if (!data.ok || !Array.isArray(data.users)) {
          setError(mapApiError(data.error, data.detail));
          return;
        }
        setError(null);
        setRemoteUsers(data.users);
        saveManagedUsers(data.users);
      })
      .catch((err: unknown) => {
        if (!active) return;
        const detail =
          err instanceof Error && err.name ? `get_${err.name}` : "get_network";
        setError(mapApiError("database_error", detail));
      })
      .finally(() => {
        if (active) setHasLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [user?.isSuperadmin, mapApiError]);

  const users = useMemo(
    () =>
      remoteUsers.length > 0
        ? remoteUsers
        : user && hasLoaded
          ? ensureUserInManagedList([], user)
          : [],
    [remoteUsers, user, hasLoaded]
  );

  const counts = useMemo(() => {
    let active = 0;
    let deleted = 0;
    for (const u of users) {
      if (isManagedUserDeleted(u)) deleted += 1;
      else active += 1;
    }
    return { active, deleted, all: users.length };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      const deleted = isManagedUserDeleted(u);
      if (statusFilter === "active" && deleted) return false;
      if (statusFilter === "deleted" && !deleted) return false;
      if (!q) return true;
      return (
        u.nickname.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [users, statusFilter, searchQuery]);

  if (!user) return null;

  if (!user.isSuperadmin) {
    return (
      <div className="max-w-lg rounded-2xl border border-red-500/30 bg-surface-light dark:bg-surface-dark p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
          <ShieldAlert className="size-6" />
        </div>
        <h1 className="text-xl font-bold text-ink-light dark:text-ink-dark">
          {t.dashboard.users.accessDeniedTitle}
        </h1>
        <p className="mt-2 text-sm text-ink-light/70 dark:text-ink-dark/70">
          {t.dashboard.users.accessDeniedDesc}
        </p>
      </div>
    );
  }

  const isLoading = !hasLoaded;
  const totalResults = filteredUsers.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedUsers = filteredUsers.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const openEditModal = (row: ManagedUserRecord) => {
    setEditingUser(row);
    setEditPlan(row.planTier);
    setEditForumRole(row.forumRole);
    setEditDictRole(row.dictionaryRole);
    setEditSuperadmin(row.isSuperadmin);
    setModalError(null);
  };

  const editingIsSelf = Boolean(
    editingUser &&
      (editingUser.id === user.id ||
        editingUser.email.toLowerCase() === user.email.toLowerCase())
  );

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || isMutating) return;

    setModalError(null);
    setError(null);
    setIsMutating(true);

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          userId: editingUser.id,
          action: "update",
          planTier: editPlan,
          forumRole: editForumRole,
          dictionaryRole: editDictRole,
          isSuperadmin: editSuperadmin,
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      const data = contentType.includes("application/json")
        ? ((await res.json()) as AdminUsersApiResponse)
        : ({
            ok: false,
            error: "database_error",
            detail: `http_${res.status}`,
          } as AdminUsersApiResponse);

      if (!res.ok || !data.ok || !Array.isArray(data.users)) {
        setModalError(mapApiError(data.error, data.detail ?? `http_${res.status}`));
        return;
      }

      setRemoteUsers(data.users);
      saveManagedUsers(data.users);

      const savedRow =
        data.user ??
        data.users.find((u) => u.id === editingUser.id) ??
        null;

      if (editingIsSelf && savedRow) {
        updateMockRoles({
          planTier: savedRow.planTier,
          forumRole: savedRow.forumRole,
          dictionaryRole: savedRow.dictionaryRole,
          isSuperadmin: savedRow.isSuperadmin,
        });
      } else if (editingIsSelf) {
        updateMockRoles({
          planTier: editPlan,
          forumRole: editForumRole,
          dictionaryRole: editDictRole,
          isSuperadmin: editSuperadmin,
        });
      }

      setNotice(
        t.dashboard.users.noticeUpdated.replace("{name}", editingUser.nickname)
      );
      setEditingUser(null);
    } catch (err: unknown) {
      const detail =
        err instanceof Error && err.name ? `client_${err.name}` : "client_error";
      setModalError(mapApiError("database_error", detail));
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmSoftDelete = async () => {
    if (!deletingUser || isMutating) return;

    setError(null);
    setIsMutating(true);

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          userId: deletingUser.id,
          action: "soft_delete",
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      const data = contentType.includes("application/json")
        ? ((await res.json()) as AdminUsersApiResponse)
        : ({
            ok: false,
            error: "database_error",
            detail: `http_${res.status}`,
          } as AdminUsersApiResponse);

      if (!res.ok || !data.ok || !Array.isArray(data.users)) {
        setError(mapApiError(data.error, data.detail ?? `http_${res.status}`));
        setDeletingUser(null);
        return;
      }

      syncUsersList(data.users);

      const groupResult = removeMemberFromAllGroups(loadUserGroups(), {
        id: deletingUser.id,
        nickname: deletingUser.nickname,
      });
      if (groupResult.changed) {
        saveUserGroups(groupResult.groups);
      }

      const forumResult = removeUserFromPrivateTopicsInState(loadForumState(), {
        id: deletingUser.id,
        nickname: deletingUser.nickname,
      });
      if (forumResult.changed) {
        saveForumState(forumResult.state);
      }

      setNotice(
        t.dashboard.users.noticeDeleted.replace("{name}", deletingUser.nickname)
      );
      setDeletingUser(null);
    } catch (err: unknown) {
      const detail =
        err instanceof Error && err.name ? `client_${err.name}` : "client_error";
      setError(mapApiError("database_error", detail));
      setDeletingUser(null);
    } finally {
      setIsMutating(false);
    }
  };

  const handleRestoreUser = async (row: ManagedUserRecord) => {
    if (isMutating) return;
    setError(null);
    setIsMutating(true);

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          userId: row.id,
          action: "restore",
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      const data = contentType.includes("application/json")
        ? ((await res.json()) as AdminUsersApiResponse)
        : ({
            ok: false,
            error: "database_error",
            detail: `http_${res.status}`,
          } as AdminUsersApiResponse);

      if (!res.ok || !data.ok || !Array.isArray(data.users)) {
        setError(mapApiError(data.error, data.detail ?? `http_${res.status}`));
        return;
      }

      syncUsersList(data.users);
      setNotice(t.dashboard.users.noticeRestored.replace("{name}", row.nickname));
    } catch (err: unknown) {
      const detail =
        err instanceof Error && err.name ? `client_${err.name}` : "client_error";
      setError(mapApiError("database_error", detail));
    } finally {
      setIsMutating(false);
    }
  };

  const fromIdx = totalResults === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const toIdx = Math.min(safePage * pageSize, totalResults);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {t.dashboard.users.title}
          </h1>
          <p className="mt-1 text-sm text-ink-light/70 dark:text-ink-dark/70">
            {t.dashboard.users.subtitle}
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-ink-light/40 dark:text-ink-dark/40" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder={t.dashboard.users.searchPlaceholder}
            className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-surface-light dark:bg-surface-dark pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/60"
          />
        </div>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-1">
          {(
            [
              { key: "active", label: t.dashboard.users.filterActive, count: counts.active },
              { key: "deleted", label: t.dashboard.users.filterDeleted, count: counts.deleted },
              { key: "all", label: t.dashboard.users.filterAll, count: counts.all },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.key);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg min-h-12 sm:min-h-0 px-3.5 py-2 sm:px-3 sm:py-1.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-ink-light/70 dark:text-ink-dark/70 hover:text-ink-light dark:hover:text-ink-dark"
                }`}
              >
                <span>{tab.label}</span>
                <span className="opacity-75">({tab.count})</span>
              </button>
            );
          })}
        </div>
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
            aria-label={t.dashboard.users.cancel}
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
            aria-label={t.dashboard.users.cancel}
            className="inline-flex size-12 sm:size-auto items-center justify-center opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-10 text-center text-sm text-ink-light/65 dark:text-ink-dark/65">
          {t.dashboard.users.loadingUsers}
        </div>
      ) : totalResults === 0 ? (
        <div className="rounded-2xl border border-dashed border-primary/30 bg-surface-light dark:bg-surface-dark p-10 text-center text-sm text-ink-light/65 dark:text-ink-dark/65 space-y-3">
          <p>
            {statusFilter === "deleted" && !searchQuery.trim()
              ? t.dashboard.users.noDeletedUsers
              : t.dashboard.users.noUsersFound}
          </p>
          {statusFilter !== "active" && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter("active");
                setSearchQuery("");
                setPage(1);
              }}
              className="inline-flex h-12 sm:h-9 items-center justify-center rounded-xl border border-primary/30 px-4 text-xs font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer"
            >
              {t.dashboard.users.showActiveUsers}
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider">
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.users.colNickname}
                  </th>
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.users.colEmail}
                  </th>
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.users.colPlan}
                  </th>
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.users.colForumRole}
                  </th>
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.users.colDictRole}
                  </th>
                  <th className="px-4 py-3.5 whitespace-nowrap">
                    {t.dashboard.users.colSuperadmin}
                  </th>
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">
                    {t.dashboard.users.colAction}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-primary/15 text-sm">
                {pagedUsers.map((row) => {
                  const isSelf =
                    row.id === user.id ||
                    row.email.toLowerCase() === user.email.toLowerCase();
                  const rowDeleted = isManagedUserDeleted(row);
                  const deletedTooltip = row.deletedAt
                    ? t.dashboard.users.deletedAtTooltip.replace(
                        "{date}",
                        formatSubmissionDateTooltip(row.deletedAt, locale)
                      )
                    : t.dashboard.users.deletedBadge;

                  return (
                    <tr
                      key={row.id}
                      className={`hover:bg-primary/5 transition-colors ${
                        rowDeleted ? "opacity-80" : ""
                      }`}
                    >
                      <td className="px-4 py-3.5 font-bold text-ink-light dark:text-ink-dark whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <span>{row.nickname}</span>
                          {rowDeleted && (
                            <DeletedUserBadge
                              label={t.dashboard.users.deletedBadge}
                              title={deletedTooltip}
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-ink-light/80 dark:text-ink-dark/80 whitespace-nowrap">
                        {row.email}
                      </td>
                      <td className="px-4 py-3.5 capitalize font-semibold whitespace-nowrap">
                        {row.planTier}
                      </td>
                      <td className="px-4 py-3.5 capitalize whitespace-nowrap">
                        {row.forumRole}
                      </td>
                      <td className="px-4 py-3.5 capitalize whitespace-nowrap">
                        {row.dictionaryRole}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap font-semibold">
                        {row.isSuperadmin
                          ? t.dashboard.users.yes
                          : t.dashboard.users.no}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {rowDeleted ? (
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => handleRestoreUser(row)}
                              title={t.dashboard.users.restoreUser}
                              aria-label={`${t.dashboard.users.restoreUser} ${row.nickname}`}
                              className="inline-flex h-12 sm:h-8 items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 sm:px-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="size-3.5" />
                              <span>{t.dashboard.users.restoreUser}</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => openEditModal(row)}
                                title={t.dashboard.manageDictionary.edit}
                                aria-label={`Edit ${row.nickname}`}
                                className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-amber-700 dark:text-primary hover:bg-primary/15 disabled:opacity-50 cursor-pointer"
                              >
                                <Pencil className="size-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingUser(row)}
                                disabled={isSelf || isMutating}
                                title={
                                  isSelf
                                    ? t.dashboard.users.selfDeleteDisabled
                                    : t.dashboard.manageDictionary.delete
                                }
                                aria-label={`Delete ${row.nickname}`}
                                className="inline-flex size-12 sm:size-8 items-center justify-center rounded-lg text-ink-light/65 dark:text-ink-dark/65 hover:text-red-600 hover:bg-red-500/15 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Trash2 className="size-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-primary/15 px-5 py-3.5 bg-bg-light/50 dark:bg-bg-dark/40 text-xs tabular-nums">
            <span className="text-ink-light/70 dark:text-ink-dark/70">
              {t.searchPage.showingResults
                .replace("{from}", String(fromIdx))
                .replace("{to}", String(toIdx))
                .replace("{total}", String(totalResults))}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                aria-label={t.searchPage.previous}
                className="inline-flex size-12 sm:size-9 items-center justify-center rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="px-2 text-xs font-semibold text-ink-light/75 dark:text-ink-dark/75 tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                aria-label={t.searchPage.next}
                className="inline-flex size-12 sm:size-9 items-center justify-center rounded-lg border border-primary/25 bg-surface-light dark:bg-surface-dark disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit User Permissions Modal */}
      <ResponsiveDialog
        open={Boolean(editingUser)}
        onClose={() => {
          if (!isMutating) setEditingUser(null);
        }}
        ariaLabelledBy="edit-user-modal-title"
        maxWidthClassName="sm:max-w-md"
      >
        {editingUser && (
          <>
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2
                id="edit-user-modal-title"
                className="text-lg font-bold text-ink-light dark:text-ink-dark"
              >
                {t.dashboard.users.editUserTitle}
              </h2>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => setEditingUser(null)}
                aria-label="Close"
                className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <X className="size-4" />
              </button>
            </div>

            <p className="text-xs text-ink-light/70 dark:text-ink-dark/70 mb-4">
              {editingUser.nickname} · {editingUser.email}
            </p>

            {modalError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {modalError}
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold mb-1">
                  {t.dashboard.settings.planTier}
                </label>
                <select
                  value={editPlan}
                  disabled={isMutating}
                  onChange={(e) => setEditPlan(e.target.value as PlanTier)}
                  className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary/60"
                >
                  <option value="free">free</option>
                  <option value="paid">paid</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  {t.dashboard.settings.forumRole}
                </label>
                <select
                  value={editForumRole}
                  disabled={isMutating}
                  onChange={(e) => setEditForumRole(e.target.value as ForumRole)}
                  className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary/60"
                >
                  <option value="user">user</option>
                  <option value="editor">editor</option>
                  <option value="admin">admin</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  {t.dashboard.settings.dictRole}
                </label>
                <select
                  value={editDictRole}
                  disabled={isMutating}
                  onChange={(e) =>
                    setEditDictRole(e.target.value as DictionaryRole)
                  }
                  className="w-full h-12 sm:h-11 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary/60"
                >
                  <option value="user">user</option>
                  <option value="editor">editor</option>
                  <option value="admin">admin</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  className={`flex h-12 sm:h-11 items-center gap-2.5 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark px-3.5 text-sm font-semibold ${
                    editingIsSelf
                      ? "opacity-75 cursor-not-allowed"
                      : "cursor-pointer"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={editSuperadmin}
                    disabled={isMutating || editingIsSelf}
                    onChange={(e) => setEditSuperadmin(e.target.checked)}
                    className="size-5 sm:size-4 rounded border-primary/40 text-primary focus:ring-primary disabled:cursor-not-allowed"
                  />
                  <span>{t.dashboard.settings.superadminAccess}</span>
                </label>
                {editingIsSelf && (
                  <p className="text-[11px] text-ink-light/60 dark:text-ink-dark/60 px-1">
                    {t.dashboard.users.selfSuperadminHint}
                  </p>
                )}
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={() => setEditingUser(null)}
                  className="h-12 sm:h-11 w-full sm:w-auto rounded-xl border border-primary/30 px-4 text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {t.dashboard.users.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isMutating}
                  className="h-12 sm:h-11 w-full sm:w-auto rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm cursor-pointer disabled:opacity-60"
                >
                  {isMutating
                    ? t.dashboard.users.savingUser
                    : t.dashboard.users.saveUser}
                </button>
              </div>
            </form>
          </>
        )}
      </ResponsiveDialog>

      {/* Soft Delete Confirmation Modal */}
      <ResponsiveDialog
        open={Boolean(deletingUser)}
        onClose={() => {
          if (!isMutating) setDeletingUser(null);
        }}
        ariaLabelledBy="soft-delete-user-title"
        maxWidthClassName="sm:max-w-md"
        surfaceClassName="border-red-500/35"
      >
        {deletingUser && (
          <>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
                  <AlertTriangle className="size-5" />
                </div>
                <h2
                  id="soft-delete-user-title"
                  className="text-lg font-bold text-ink-light dark:text-ink-dark"
                >
                  {t.dashboard.users.confirmDeleteTitle}
                </h2>
              </div>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => setDeletingUser(null)}
                aria-label={t.dashboard.users.cancel}
                className="inline-flex size-11 sm:size-9 items-center justify-center rounded-xl hover:bg-primary/15 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm leading-relaxed text-red-800 dark:text-red-200">
              {t.dashboard.users.confirmDeleteDesc.replace(
                "{name}",
                deletingUser.nickname
              )}
            </div>

            <div className="mt-5 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
              <button
                type="button"
                disabled={isMutating}
                onClick={() => setDeletingUser(null)}
                className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center rounded-xl border border-primary/30 px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {t.dashboard.users.cancel}
              </button>
              <button
                type="button"
                disabled={isMutating}
                onClick={handleConfirmSoftDelete}
                className="inline-flex h-12 sm:h-10 w-full sm:w-auto items-center justify-center rounded-xl bg-red-600 hover:bg-red-700 px-5 text-sm font-bold text-white shadow-sm cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {isMutating
                  ? t.dashboard.users.savingUser
                  : t.dashboard.users.confirmDeleteButton}
              </button>
            </div>
          </>
        )}
      </ResponsiveDialog>
    </div>
  );
}

export default function UsersPage() {
  return (
    <DashboardShell>
      <UsersContent />
    </DashboardShell>
  );
}
