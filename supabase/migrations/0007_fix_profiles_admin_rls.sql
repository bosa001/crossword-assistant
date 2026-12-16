-- =============================================================================
-- Migration 0007: Recursion-Safe Profiles RLS & Superadmin Profile Update RPC
-- Depends on: 0001_phase1_foundation_identity_dictionary.sql
-- =============================================================================

BEGIN;

-- Ensure authenticated role has table privileges governed by RLS
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;

-- Re-assert SECURITY DEFINER superadmin helper
CREATE OR REPLACE FUNCTION public.is_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.deleted_at IS NULL
      AND p.is_superadmin = TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.is_superadmin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_superadmin() TO anon, authenticated;

-- Helper for self-update RLS policy without inline subqueries on public.profiles
-- (prevents 42P17 policy recursion when owners/superadmins update their own row)
CREATE OR REPLACE FUNCTION public.current_user_roles_unchanged(
  p_plan_tier       TEXT,
  p_dictionary_role TEXT,
  p_forum_role      TEXT,
  p_is_superadmin   BOOLEAN
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.deleted_at IS NULL
      AND p.plan_tier = p_plan_tier
      AND p.dictionary_role = p_dictionary_role
      AND p.forum_role = p_forum_role
      AND p.is_superadmin = p_is_superadmin
  );
$$;

REVOKE ALL ON FUNCTION public.current_user_roles_unchanged(TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_roles_unchanged(TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

-- Recreate profiles RLS policies cleanly and idempotently
DROP POLICY IF EXISTS "profiles_select_active_or_superadmin" ON public.profiles;
CREATE POLICY "profiles_select_active_or_superadmin"
  ON public.profiles FOR SELECT
  USING (deleted_at IS NULL OR public.is_superadmin() OR id = auth.uid());

DROP POLICY IF EXISTS "profiles_update_self_safe" ON public.profiles;
CREATE POLICY "profiles_update_self_safe"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() AND deleted_at IS NULL)
  WITH CHECK (
    id = auth.uid()
    AND deleted_at IS NULL
    AND public.current_user_roles_unchanged(
      plan_tier,
      dictionary_role,
      forum_role,
      is_superadmin
    )
  );

DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;
CREATE POLICY "profiles_admin_all"
  ON public.profiles FOR ALL
  TO authenticated
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

-- Server-verified SECURITY DEFINER RPC for superadmin user management mutations
CREATE OR REPLACE FUNCTION public.admin_update_user_profile(
  p_target_user_id  UUID,
  p_action          TEXT,
  p_plan_tier       TEXT DEFAULT NULL,
  p_forum_role      TEXT DEFAULT NULL,
  p_dictionary_role TEXT DEFAULT NULL,
  p_is_superadmin   BOOLEAN DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id          UUID;
  v_target_superadmin BOOLEAN;
  v_target_deleted_at TIMESTAMPTZ;
  v_other_superadmins INTEGER;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL OR NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'superadmin_required'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.is_superadmin, p.deleted_at
  INTO v_target_superadmin, v_target_deleted_at
  FROM public.profiles p
  WHERE p.id = p_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found'
      USING ERRCODE = 'P0002';
  END IF;

  IF p_action = 'soft_delete' THEN
    IF p_target_user_id = v_actor_id THEN
      RAISE EXCEPTION 'self_delete'
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_target_deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'not_found'
        USING ERRCODE = 'P0002';
    END IF;

    IF v_target_superadmin THEN
      SELECT COUNT(*) INTO v_other_superadmins
      FROM public.profiles
      WHERE id <> p_target_user_id
        AND is_superadmin = TRUE
        AND deleted_at IS NULL;

      IF COALESCE(v_other_superadmins, 0) = 0 THEN
        RAISE EXCEPTION 'last_superadmin'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    UPDATE public.profiles
    SET deleted_at = NOW()
    WHERE id = p_target_user_id
      AND deleted_at IS NULL;

  ELSIF p_action = 'restore' THEN
    UPDATE public.profiles
    SET deleted_at = NULL
    WHERE id = p_target_user_id;

  ELSIF p_action = 'update' THEN
    IF p_plan_tier NOT IN ('free', 'paid')
       OR p_forum_role NOT IN ('user', 'editor', 'admin')
       OR p_dictionary_role NOT IN ('user', 'editor', 'admin')
       OR p_is_superadmin IS NULL THEN
      RAISE EXCEPTION 'invalid_input'
        USING ERRCODE = 'check_violation';
    END IF;

    IF p_target_user_id = v_actor_id AND NOT p_is_superadmin THEN
      RAISE EXCEPTION 'self_superadmin_required'
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_target_superadmin AND NOT p_is_superadmin THEN
      SELECT COUNT(*) INTO v_other_superadmins
      FROM public.profiles
      WHERE id <> p_target_user_id
        AND is_superadmin = TRUE
        AND deleted_at IS NULL;

      IF COALESCE(v_other_superadmins, 0) = 0 THEN
        RAISE EXCEPTION 'last_superadmin'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    UPDATE public.profiles
    SET
      plan_tier = p_plan_tier,
      forum_role = p_forum_role,
      dictionary_role = p_dictionary_role,
      is_superadmin = p_is_superadmin
    WHERE id = p_target_user_id;

  ELSE
    RAISE EXCEPTION 'invalid_action'
      USING ERRCODE = 'check_violation';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_user_profile(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_user_profile(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

COMMIT;
