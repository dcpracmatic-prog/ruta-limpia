-- Ruta Limpia — aplicación real: equipo, finanzas, GPS, plan
-- Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778

CREATE TABLE IF NOT EXISTS public.workspace_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','member','auxiliar','contador','operador')),
  invited_by uuid, accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, email)
);
ALTER TABLE workspace_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON workspace_invites FROM anon;
GRANT SELECT, INSERT, DELETE ON workspace_invites TO authenticated;
GRANT ALL ON workspace_invites TO service_role;
DROP POLICY IF EXISTS invites_admin ON workspace_invites;
CREATE POLICY invites_admin ON workspace_invites FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- Al registrarse, quien tenga invitación entra a su empresa con su rol
CREATE OR REPLACE FUNCTION public.accept_my_invites()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE v_email text; v_count integer;
BEGIN
  SELECT email INTO v_email FROM auth.users WHERE id = auth.uid();
  IF v_email IS NULL THEN RETURN 0; END IF;
  INSERT INTO workspace_members(workspace_id,user_id,role)
  SELECT workspace_id, auth.uid(), role FROM workspace_invites
  WHERE lower(email) = lower(v_email) AND accepted_at IS NULL
  ON CONFLICT (workspace_id,user_id) DO NOTHING;
  UPDATE workspace_invites SET accepted_at = now()
  WHERE lower(email) = lower(v_email) AND accepted_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.accept_my_invites() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_my_invites() TO authenticated;

-- GPS del chofer para cruzar gasto con ruta
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS latitude numeric,
  ADD COLUMN IF NOT EXISTS longitude numeric;
ALTER TABLE evidences ADD COLUMN IF NOT EXISTS latitude numeric,
  ADD COLUMN IF NOT EXISTS longitude numeric;

-- Plan de la empresa (cobro externo; la plataforma respeta el estado)
ALTER TABLE company_profiles ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'piloto',
  ADD COLUMN IF NOT EXISTS plan_status text NOT NULL DEFAULT 'activo';

-- Salud del sistema para monitoreo
CREATE OR REPLACE FUNCTION public.system_health()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT jsonb_build_object(
    'ok', true, 'empresas', (SELECT count(*) FROM workspaces),
    'avisos_en_cola', (SELECT count(*) FROM collection_notices WHERE status='queued'),
    'extraccion_pendiente', (SELECT count(*) FROM extraction_jobs
      WHERE status IN ('pending','pending_config')),
    'mensajes_necesitan_humano', (SELECT count(*) FROM whatsapp_messages
      WHERE needs_human), 'en', now());
$$;
REVOKE ALL ON FUNCTION public.system_health() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.system_health() TO authenticated, service_role;
