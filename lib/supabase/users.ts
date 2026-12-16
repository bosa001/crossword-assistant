import type {
  DictionaryRole,
  ForumRole,
  ManagedUserRecord,
  PlanTier,
} from "@/lib/types/domain";
import type { createClient } from "@/lib/supabase/server";

type SupabaseClientInstance = Awaited<ReturnType<typeof createClient>>;

export interface SupabaseManagedProfileRow {
  id: string;
  nickname: string;
  email: string;
  avatar_url: string | null;
  plan_tier: string;
  forum_role: string;
  dictionary_role: string;
  is_superadmin: boolean;
  deleted_at: string | null;
  created_at?: string | null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidProfileUuid(raw: unknown): raw is string {
  return typeof raw === "string" && UUID_REGEX.test(raw.trim());
}

export function isValidPlanTier(raw: unknown): raw is PlanTier {
  return raw === "free" || raw === "paid";
}

export function isValidRole(raw: unknown): raw is DictionaryRole & ForumRole {
  return raw === "user" || raw === "editor" || raw === "admin";
}

export interface AdminUserUpdateInput {
  planTier: PlanTier;
  forumRole: ForumRole;
  dictionaryRole: DictionaryRole;
  isSuperadmin: boolean;
}

export function validateAdminUserUpdatePayload(input: {
  planTier?: unknown;
  forumRole?: unknown;
  dictionaryRole?: unknown;
  isSuperadmin?: unknown;
}):
  | { ok: true; value: AdminUserUpdateInput }
  | { ok: false; error: "invalid_input" } {
  if (
    !isValidPlanTier(input.planTier) ||
    !isValidRole(input.forumRole) ||
    !isValidRole(input.dictionaryRole) ||
    typeof input.isSuperadmin !== "boolean"
  ) {
    return { ok: false, error: "invalid_input" };
  }

  return {
    ok: true,
    value: {
      planTier: input.planTier,
      forumRole: input.forumRole,
      dictionaryRole: input.dictionaryRole,
      isSuperadmin: input.isSuperadmin,
    },
  };
}

export function mapSupabaseProfileToManagedUser(
  row: SupabaseManagedProfileRow
): ManagedUserRecord {
  return {
    id: row.id,
    nickname: row.nickname,
    email: row.email,
    ...(row.avatar_url ? { avatarUrl: row.avatar_url } : {}),
    planTier: isValidPlanTier(row.plan_tier) ? row.plan_tier : "free",
    forumRole: isValidRole(row.forum_role) ? row.forum_role : "user",
    dictionaryRole: isValidRole(row.dictionary_role)
      ? row.dictionary_role
      : "user",
    isSuperadmin: Boolean(row.is_superadmin),
    createdAt: row.created_at ?? "",
    ...(row.deleted_at ? { deletedAt: row.deleted_at } : {}),
  };
}

export type MappedPgProfileErrorCode =
  | "rls_denied"
  | "schema_mismatch"
  | "database_error";

export function sanitizePgDetailCode(
  err: { code?: string; message?: string } | null | undefined
): string {
  const rawCode = typeof err?.code === "string" ? err.code.trim() : "";
  if (/^[A-Za-z0-9_:-]{2,24}$/.test(rawCode)) {
    return `pg_${rawCode}`;
  }
  const msg = typeof err?.message === "string" ? err.message.toLowerCase() : "";
  if (msg.includes("infinite recursion")) return "pg_42P17";
  if (msg.includes("fetch failed") || msg.includes("network")) return "pg_network";
  if (msg.includes("jwt") || msg.includes("token")) return "pg_jwt";
  return "pg_unknown";
}

export function mapPgProfileError(
  err: { code?: string; message?: string } | null | undefined
): { error: MappedPgProfileErrorCode; status: number; detail: string } {
  const code = (err?.code ?? "").toUpperCase();
  const message = (err?.message ?? "").toLowerCase();
  const detail = sanitizePgDetailCode(err);

  if (
    code === "42501" ||
    code === "42P17" ||
    message.includes("row-level security") ||
    message.includes("permission denied") ||
    message.includes("infinite recursion")
  ) {
    return { error: "rls_denied", status: 403, detail };
  }

  if (
    code === "42703" ||
    code === "PGRST204" ||
    message.includes("does not exist") ||
    message.includes("schema cache")
  ) {
    return { error: "schema_mismatch", status: 500, detail };
  }

  return { error: "database_error", status: 500, detail };
}

// Match the exact core columns queried by /api/auth/login and /api/auth/session
export const MANAGED_PROFILE_SELECT_COLUMNS =
  "id, nickname, email, avatar_url, plan_tier, forum_role, dictionary_role, is_superadmin, deleted_at";

export async function fetchAdminManagedUsers(
  supabase: SupabaseClientInstance
): Promise<ManagedUserRecord[]> {
  const { data, error } = await supabase
    .from("profiles")
    .select(MANAGED_PROFILE_SELECT_COLUMNS)
    .order("nickname", { ascending: true });

  if (error) {
    throw error;
  }

  const rows = (data ?? []) as SupabaseManagedProfileRow[];
  return rows.map((row) => mapSupabaseProfileToManagedUser(row));
}

export type AdminUserMutationResult =
  | {
      ok: true;
      status: 200;
      user: ManagedUserRecord | null;
      users: ManagedUserRecord[];
    }
  | {
      ok: false;
      status: number;
      error: string;
      detail?: string;
    };

async function tryAdminProfileRpcFallback(params: {
  supabase: SupabaseClientInstance;
  targetUserId: string;
  action: "update" | "soft_delete" | "restore";
  next?: AdminUserUpdateInput;
}): Promise<
  | { handled: true; ok: true }
  | {
      handled: true;
      ok: false;
      status: number;
      error: string;
      detail?: string;
    }
  | { handled: false }
> {
  if (typeof params.supabase.rpc !== "function") {
    return { handled: false };
  }

  const { error: rpcErr } = await params.supabase.rpc(
    "admin_update_user_profile",
    {
      p_target_user_id: params.targetUserId,
      p_action: params.action,
      p_plan_tier: params.next?.planTier ?? null,
      p_forum_role: params.next?.forumRole ?? null,
      p_dictionary_role: params.next?.dictionaryRole ?? null,
      p_is_superadmin: params.next?.isSuperadmin ?? null,
    }
  );

  if (!rpcErr) {
    return { handled: true, ok: true };
  }

  const code = (rpcErr.code ?? "").toUpperCase();
  const msg = (rpcErr.message ?? "").toLowerCase();

  // If the RPC migration hasn't been applied yet, fall back to the original RLS error
  if (
    code === "PGRST202" ||
    code === "42883" ||
    msg.includes("could not find the function") ||
    (msg.includes("admin_update_user_profile") && msg.includes("does not exist"))
  ) {
    return { handled: false };
  }

  if (msg.includes("self_superadmin_required")) {
    return {
      handled: true,
      ok: false,
      status: 409,
      error: "self_superadmin_required",
    };
  }
  if (msg.includes("last_superadmin")) {
    return { handled: true, ok: false, status: 409, error: "last_superadmin" };
  }
  if (msg.includes("self_delete")) {
    return { handled: true, ok: false, status: 409, error: "self_delete" };
  }
  if (msg.includes("not_found")) {
    return {
      handled: true,
      ok: false,
      status: 404,
      error: "not_found",
      detail: "not_found",
    };
  }

  const mapped = mapPgProfileError(rpcErr);
  return {
    handled: true,
    ok: false,
    status: mapped.status,
    error: mapped.error,
    detail: `rpc_${mapped.detail}`,
  };
}

export async function executeAdminUserMutation(params: {
  supabase: SupabaseClientInstance;
  actorUserId: string;
  targetUserId: unknown;
  body: Record<string, unknown>;
}): Promise<AdminUserMutationResult> {
  const targetUserId =
    typeof params.targetUserId === "string" ? params.targetUserId.trim() : "";

  if (!isValidProfileUuid(targetUserId)) {
    return {
      ok: false,
      status: 400,
      error: "invalid_input",
      detail: "invalid_uuid",
    };
  }

  const action =
    params.body.action === undefined ? "update" : String(params.body.action).trim();
  if (action !== "update" && action !== "soft_delete" && action !== "restore") {
    return {
      ok: false,
      status: 400,
      error: "invalid_input",
      detail: "invalid_action",
    };
  }

  try {
    const { data: targetRow, error: targetErr } = await params.supabase
      .from("profiles")
      .select(MANAGED_PROFILE_SELECT_COLUMNS)
      .eq("id", targetUserId)
      .maybeSingle<SupabaseManagedProfileRow>();

    if (targetErr) {
      console.error(
        "[api/admin/users] target lookup failed:",
        targetErr.code,
        targetErr.message
      );
      const mapped = mapPgProfileError(targetErr);
      return {
        ok: false,
        status: mapped.status,
        error: mapped.error,
        detail: `lookup_${mapped.detail}`,
      };
    }

    if (!targetRow) {
      return {
        ok: false,
        status: 404,
        error: "not_found",
        detail: "not_found",
      };
    }

    if (action === "soft_delete") {
      if (targetUserId === params.actorUserId) {
        return { ok: false, status: 409, error: "self_delete" };
      }
      if (targetRow.deleted_at !== null) {
        return { ok: false, status: 404, error: "not_found" };
      }
      if (targetRow.is_superadmin) {
        const { count: otherSuperadmins, error: countErr } =
          await params.supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .neq("id", targetUserId)
            .eq("is_superadmin", true)
            .is("deleted_at", null);

        if (countErr) {
          console.error(
            "[api/admin/users] superadmin count failed:",
            countErr.code,
            countErr.message
          );
          const mapped = mapPgProfileError(countErr);
          return {
            ok: false,
            status: mapped.status,
            error: mapped.error,
            detail: `count_${mapped.detail}`,
          };
        }

        if ((otherSuperadmins ?? 0) === 0) {
          return { ok: false, status: 409, error: "last_superadmin" };
        }
      }

      const { data: deletedRows, error: deleteErr } = await params.supabase
        .from("profiles")
        .update({
          deleted_at: new Date().toISOString(),
        })
        .eq("id", targetUserId)
        .is("deleted_at", null)
        .select("id");

      if (deleteErr) {
        const mapped = mapPgProfileError(deleteErr);
        if (mapped.error === "rls_denied") {
          const rpcResult = await tryAdminProfileRpcFallback({
            supabase: params.supabase,
            targetUserId,
            action: "soft_delete",
          });
          if (rpcResult.handled && !rpcResult.ok) {
            return {
              ok: false,
              status: rpcResult.status,
              error: rpcResult.error,
              detail: rpcResult.detail,
            };
          }
          if (!rpcResult.handled) {
            console.warn(
              "[api/admin/users] soft_delete blocked by RLS:",
              deleteErr.code,
              deleteErr.message
            );
            return {
              ok: false,
              status: mapped.status,
              error: mapped.error,
              detail: `delete_${mapped.detail}`,
            };
          }
        } else {
          console.error(
            "[api/admin/users] soft_delete failed:",
            deleteErr.code,
            deleteErr.message
          );
          return {
            ok: false,
            status: mapped.status,
            error: mapped.error,
            detail: `delete_${mapped.detail}`,
          };
        }
      } else if (!deletedRows || deletedRows.length === 0) {
        const rpcResult = await tryAdminProfileRpcFallback({
          supabase: params.supabase,
          targetUserId,
          action: "soft_delete",
        });
        if (rpcResult.handled && !rpcResult.ok) {
          return {
            ok: false,
            status: rpcResult.status,
            error: rpcResult.error,
            detail: rpcResult.detail,
          };
        }
        if (!rpcResult.handled) {
          return {
            ok: false,
            status: 403,
            error: "rls_denied",
            detail: "delete_0_rows",
          };
        }
      }
    } else if (action === "restore") {
      const { data: restoredRows, error: restoreErr } = await params.supabase
        .from("profiles")
        .update({
          deleted_at: null,
        })
        .eq("id", targetUserId)
        .select("id");

      if (restoreErr) {
        const mapped = mapPgProfileError(restoreErr);
        if (mapped.error === "rls_denied") {
          const rpcResult = await tryAdminProfileRpcFallback({
            supabase: params.supabase,
            targetUserId,
            action: "restore",
          });
          if (rpcResult.handled && !rpcResult.ok) {
            return {
              ok: false,
              status: rpcResult.status,
              error: rpcResult.error,
              detail: rpcResult.detail,
            };
          }
          if (!rpcResult.handled) {
            console.warn(
              "[api/admin/users] restore blocked by RLS:",
              restoreErr.code,
              restoreErr.message
            );
            return {
              ok: false,
              status: mapped.status,
              error: mapped.error,
              detail: `restore_${mapped.detail}`,
            };
          }
        } else {
          console.error(
            "[api/admin/users] restore failed:",
            restoreErr.code,
            restoreErr.message
          );
          return {
            ok: false,
            status: mapped.status,
            error: mapped.error,
            detail: `restore_${mapped.detail}`,
          };
        }
      } else if (!restoredRows || restoredRows.length === 0) {
        const rpcResult = await tryAdminProfileRpcFallback({
          supabase: params.supabase,
          targetUserId,
          action: "restore",
        });
        if (rpcResult.handled && !rpcResult.ok) {
          return {
            ok: false,
            status: rpcResult.status,
            error: rpcResult.error,
            detail: rpcResult.detail,
          };
        }
        if (!rpcResult.handled) {
          return {
            ok: false,
            status: 403,
            error: "rls_denied",
            detail: "restore_0_rows",
          };
        }
      }
    } else {
      const validated = validateAdminUserUpdatePayload({
        planTier: params.body.planTier,
        forumRole: params.body.forumRole,
        dictionaryRole: params.body.dictionaryRole,
        isSuperadmin: params.body.isSuperadmin,
      });

      if (!validated.ok) {
        return {
          ok: false,
          status: 400,
          error: validated.error,
          detail: "invalid_payload",
        };
      }

      const next = validated.value;

      if (targetUserId === params.actorUserId && !next.isSuperadmin) {
        return { ok: false, status: 409, error: "self_superadmin_required" };
      }

      if (targetRow.is_superadmin && !next.isSuperadmin) {
        const { count: otherSuperadmins, error: countErr } =
          await params.supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .neq("id", targetUserId)
            .eq("is_superadmin", true)
            .is("deleted_at", null);

        if (countErr) {
          console.error(
            "[api/admin/users] superadmin count failed:",
            countErr.code,
            countErr.message
          );
          const mapped = mapPgProfileError(countErr);
          return {
            ok: false,
            status: mapped.status,
            error: mapped.error,
            detail: `count_${mapped.detail}`,
          };
        }

        if ((otherSuperadmins ?? 0) === 0) {
          return { ok: false, status: 409, error: "last_superadmin" };
        }
      }

      const { data: updatedRows, error: updateErr } = await params.supabase
        .from("profiles")
        .update({
          plan_tier: next.planTier,
          forum_role: next.forumRole,
          dictionary_role: next.dictionaryRole,
          is_superadmin: next.isSuperadmin,
        })
        .eq("id", targetUserId)
        .select("id");

      if (updateErr) {
        const mapped = mapPgProfileError(updateErr);
        if (mapped.error === "rls_denied") {
          const rpcResult = await tryAdminProfileRpcFallback({
            supabase: params.supabase,
            targetUserId,
            action: "update",
            next,
          });
          if (rpcResult.handled && !rpcResult.ok) {
            return {
              ok: false,
              status: rpcResult.status,
              error: rpcResult.error,
              detail: rpcResult.detail,
            };
          }
          if (!rpcResult.handled) {
            console.warn(
              "[api/admin/users] update blocked by RLS:",
              updateErr.code,
              updateErr.message
            );
            return {
              ok: false,
              status: mapped.status,
              error: mapped.error,
              detail: `update_${mapped.detail}`,
            };
          }
        } else {
          console.error(
            "[api/admin/users] update failed:",
            updateErr.code,
            updateErr.message
          );
          return {
            ok: false,
            status: mapped.status,
            error: mapped.error,
            detail: `update_${mapped.detail}`,
          };
        }
      } else if (!updatedRows || updatedRows.length === 0) {
        const rpcResult = await tryAdminProfileRpcFallback({
          supabase: params.supabase,
          targetUserId,
          action: "update",
          next,
        });
        if (rpcResult.handled && !rpcResult.ok) {
          return {
            ok: false,
            status: rpcResult.status,
            error: rpcResult.error,
            detail: rpcResult.detail,
          };
        }
        if (!rpcResult.handled) {
          return {
            ok: false,
            status: 403,
            error: "rls_denied",
            detail: "update_0_rows",
          };
        }
      }
    }

    const users = await fetchAdminManagedUsers(params.supabase);
    const updatedUser = users.find((u) => u.id === targetUserId) ?? null;

    return {
      ok: true,
      status: 200,
      user: updatedUser,
      users,
    };
  } catch (err) {
    const pgErr = err as { code?: string; message?: string } | null;
    console.error(
      "[api/admin/users] unexpected error:",
      pgErr?.code,
      pgErr?.message
    );
    const mapped = mapPgProfileError(pgErr);
    return {
      ok: false,
      status: mapped.status,
      error: mapped.error,
      detail: `catch_${mapped.detail}`,
    };
  }
}
