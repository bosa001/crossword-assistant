import { describe, expect, it } from "vitest";
import {
  executeAdminUserMutation,
  isValidProfileUuid,
  mapPgProfileError,
  mapSupabaseProfileToManagedUser,
  validateAdminUserUpdatePayload,
} from "./users";

describe("lib/supabase/users validation and mapping", () => {
  it("validates strict profile UUIDs", () => {
    expect(isValidProfileUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(
      true
    );
    expect(isValidProfileUuid("mock-user-1")).toBe(false);
    expect(isValidProfileUuid("")).toBe(false);
    expect(isValidProfileUuid(null)).toBe(false);
  });

  it("validates admin user permission payloads strictly", () => {
    expect(
      validateAdminUserUpdatePayload({
        planTier: "free",
        forumRole: "editor",
        dictionaryRole: "user",
        isSuperadmin: true,
      })
    ).toEqual({
      ok: true,
      value: {
        planTier: "free",
        forumRole: "editor",
        dictionaryRole: "user",
        isSuperadmin: true,
      },
    });

    expect(
      validateAdminUserUpdatePayload({
        planTier: "enterprise",
        forumRole: "user",
        dictionaryRole: "user",
        isSuperadmin: false,
      })
    ).toEqual({ ok: false, error: "invalid_input" });

    expect(
      validateAdminUserUpdatePayload({
        planTier: "paid",
        forumRole: "supermoderator",
        dictionaryRole: "user",
        isSuperadmin: false,
      })
    ).toEqual({ ok: false, error: "invalid_input" });

    expect(
      validateAdminUserUpdatePayload({
        planTier: "paid",
        forumRole: "user",
        dictionaryRole: "owner",
        isSuperadmin: false,
      })
    ).toEqual({ ok: false, error: "invalid_input" });

    expect(
      validateAdminUserUpdatePayload({
        planTier: "paid",
        forumRole: "user",
        dictionaryRole: "user",
        isSuperadmin: "true",
      })
    ).toEqual({ ok: false, error: "invalid_input" });
  });

  it("maps Supabase profile rows cleanly", () => {
    const mapped = mapSupabaseProfileToManagedUser({
      id: "22222222-2222-2222-2222-222222222222",
      nickname: "member2",
      email: "member2@example.com",
      avatar_url: null,
      plan_tier: "paid",
      forum_role: "admin",
      dictionary_role: "user",
      is_superadmin: false,
      created_at: "2026-01-01T00:00:00Z",
      deleted_at: "2026-02-01T00:00:00Z",
    });

    expect(mapped).toEqual({
      id: "22222222-2222-2222-2222-222222222222",
      nickname: "member2",
      email: "member2@example.com",
      planTier: "paid",
      forumRole: "admin",
      dictionaryRole: "user",
      isSuperadmin: false,
      createdAt: "2026-01-01T00:00:00Z",
      deletedAt: "2026-02-01T00:00:00Z",
    });
  });

  it("maps PostgreSQL profile errors to actionable error codes", () => {
    expect(
      mapPgProfileError({
        code: "42501",
        message: 'new row violates row-level security policy for table "profiles"',
      })
    ).toEqual({ error: "rls_denied", status: 403, detail: "pg_42501" });

    expect(
      mapPgProfileError({
        code: "42P17",
        message: 'infinite recursion detected in policy for relation "profiles"',
      })
    ).toEqual({ error: "rls_denied", status: 403, detail: "pg_42P17" });

    expect(
      mapPgProfileError({
        code: "42703",
        message: "column profiles.deleted_by_id does not exist",
      })
    ).toEqual({ error: "schema_mismatch", status: 500, detail: "pg_42703" });

    expect(
      mapPgProfileError({
        code: "XX000",
        message: "unexpected error",
      })
    ).toEqual({ error: "database_error", status: 500, detail: "pg_XX000" });
  });

  it("validates UUID and action before querying Supabase in executeAdminUserMutation", async () => {
    const unusedClient = {} as Parameters<
      typeof executeAdminUserMutation
    >[0]["supabase"];

    expect(
      await executeAdminUserMutation({
        supabase: unusedClient,
        actorUserId: "11111111-1111-1111-1111-111111111111",
        targetUserId: "not-a-uuid",
        body: { action: "update" },
      })
    ).toEqual({
      ok: false,
      status: 400,
      error: "invalid_input",
      detail: "invalid_uuid",
    });

    expect(
      await executeAdminUserMutation({
        supabase: unusedClient,
        actorUserId: "11111111-1111-1111-1111-111111111111",
        targetUserId: "11111111-1111-1111-1111-111111111111",
        body: { action: "grant_all" },
      })
    ).toEqual({
      ok: false,
      status: 400,
      error: "invalid_input",
      detail: "invalid_action",
    });
  });

  it("falls back to admin_update_user_profile RPC when direct profile update hits RLS denial", async () => {
    const actorId = "11111111-1111-1111-1111-111111111111";
    let currentDictRole = "editor";
    let rpcArgs: Record<string, unknown> | null = null;

    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: actorId,
                nickname: "bosa001",
                email: "bosa@example.com",
                avatar_url: null,
                plan_tier: "free",
                forum_role: "user",
                dictionary_role: currentDictRole,
                is_superadmin: true,
                deleted_at: null,
              },
              error: null,
            }),
          }),
          order: async () => ({
            data: [
              {
                id: actorId,
                nickname: "bosa001",
                email: "bosa@example.com",
                avatar_url: null,
                plan_tier: "free",
                forum_role: "user",
                dictionary_role: currentDictRole,
                is_superadmin: true,
                deleted_at: null,
              },
            ],
            error: null,
          }),
        }),
        update: () => ({
          eq: () => ({
            select: async () => ({
              data: null,
              error: {
                code: "42501",
                message: 'new row violates row-level security policy for table "profiles"',
              },
            }),
          }),
        }),
      }),
      rpc: async (fnName: string, args: Record<string, unknown>) => {
        expect(fnName).toBe("admin_update_user_profile");
        rpcArgs = args;
        currentDictRole = String(args.p_dictionary_role);
        return { error: null };
      },
    } as unknown as Parameters<typeof executeAdminUserMutation>[0]["supabase"];

    const res = await executeAdminUserMutation({
      supabase: fakeSupabase,
      actorUserId: actorId,
      targetUserId: actorId,
      body: {
        action: "update",
        planTier: "free",
        forumRole: "user",
        dictionaryRole: "user",
        isSuperadmin: true,
      },
    });

    expect(rpcArgs).toEqual({
      p_target_user_id: actorId,
      p_action: "update",
      p_plan_tier: "free",
      p_forum_role: "user",
      p_dictionary_role: "user",
      p_is_superadmin: true,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.user?.dictionaryRole).toBe("user");
    }
  });

  it("preserves original rls_denied detail when RPC function is not installed yet", async () => {
    const actorId = "11111111-1111-1111-1111-111111111111";

    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: actorId,
                nickname: "bosa001",
                email: "bosa@example.com",
                avatar_url: null,
                plan_tier: "free",
                forum_role: "user",
                dictionary_role: "editor",
                is_superadmin: true,
                deleted_at: null,
              },
              error: null,
            }),
          }),
        }),
        update: () => ({
          eq: () => ({
            select: async () => ({
              data: [],
              error: null,
            }),
          }),
        }),
      }),
      rpc: async () => ({
        error: {
          code: "PGRST202",
          message: "Could not find the function public.admin_update_user_profile in the schema cache",
        },
      }),
    } as unknown as Parameters<typeof executeAdminUserMutation>[0]["supabase"];

    const res = await executeAdminUserMutation({
      supabase: fakeSupabase,
      actorUserId: actorId,
      targetUserId: actorId,
      body: {
        action: "update",
        planTier: "free",
        forumRole: "user",
        dictionaryRole: "user",
        isSuperadmin: true,
      },
    });

    expect(res).toEqual({
      ok: false,
      status: 403,
      error: "rls_denied",
      detail: "update_0_rows",
    });
  });

  it("falls back to admin_update_user_profile RPC when direct update hits 42P17 policy recursion", async () => {
    const actorId = "11111111-1111-1111-1111-111111111111";
    let currentDictRole = "editor";

    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: actorId,
                nickname: "bosa001",
                email: "bosa@example.com",
                avatar_url: null,
                plan_tier: "free",
                forum_role: "user",
                dictionary_role: currentDictRole,
                is_superadmin: true,
                deleted_at: null,
              },
              error: null,
            }),
          }),
          order: async () => ({
            data: [
              {
                id: actorId,
                nickname: "bosa001",
                email: "bosa@example.com",
                avatar_url: null,
                plan_tier: "free",
                forum_role: "user",
                dictionary_role: currentDictRole,
                is_superadmin: true,
                deleted_at: null,
              },
            ],
            error: null,
          }),
        }),
        update: () => ({
          eq: () => ({
            select: async () => ({
              data: null,
              error: {
                code: "42P17",
                message: 'infinite recursion detected in policy for relation "profiles"',
              },
            }),
          }),
        }),
      }),
      rpc: async (_fnName: string, args: Record<string, unknown>) => {
        currentDictRole = String(args.p_dictionary_role);
        return { error: null };
      },
    } as unknown as Parameters<typeof executeAdminUserMutation>[0]["supabase"];

    const res = await executeAdminUserMutation({
      supabase: fakeSupabase,
      actorUserId: actorId,
      targetUserId: actorId,
      body: {
        action: "update",
        planTier: "free",
        forumRole: "user",
        dictionaryRole: "user",
        isSuperadmin: true,
      },
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.user?.dictionaryRole).toBe("user");
    }
  });
});
