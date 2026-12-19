-- Ruta Limpia — alta de empresa cliente: perfil, WhatsApp propio, ajustes suyos
-- Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778
-- Nada viene preconfigurado: cada empresa que contrata mete sus datos.

CREATE TABLE IF NOT EXISTS public.company_profiles (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  legal_name text, tax_id text, address text,
  contact_name text, contact_email text, contact_phone text,
  website text, updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE company_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON company_profiles FROM anon;
GRANT SELECT, INSERT, UPDATE ON company_profiles TO authenticated;
GRANT ALL ON company_profiles TO service_role;
DROP POLICY IF EXISTS company_profile_select ON company_profiles;
CREATE POLICY company_profile_select ON company_profiles FOR SELECT
  TO authenticated USING (public.is_workspace_member(workspace_id));
DROP POLICY IF EXISTS company_profile_write ON company_profiles;
CREATE POLICY company_profile_write ON company_profiles FOR ALL
  TO authenticated
  USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- WhatsApp propio de cada empresa (IDs de Meta; el token nunca va en tabla)
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS phone_number_id text,
  ADD COLUMN IF NOT EXISTS waba_id text,
  ADD COLUMN IF NOT EXISTS meta_app_id text;

-- Alta completa: empresa + dueño + perfil + ajustes vacíos + WhatsApp vacío
CREATE OR REPLACE FUNCTION public.create_company(
  p_name text, p_legal_name text DEFAULT NULL, p_tax_id text DEFAULT NULL,
  p_contact_name text DEFAULT NULL, p_contact_email text DEFAULT NULL,
  p_contact_phone text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE v_ws uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'inicia sesión primero'; END IF;
  IF coalesce(trim(p_name),'') = '' THEN RAISE EXCEPTION 'nombre de empresa requerido'; END IF;
  INSERT INTO workspaces(name) VALUES (trim(p_name)) RETURNING id INTO v_ws;
  INSERT INTO workspace_members(workspace_id,user_id,role)
  VALUES (v_ws, auth.uid(), 'owner') ON CONFLICT DO NOTHING;
  INSERT INTO company_profiles(workspace_id,legal_name,tax_id,contact_name,
    contact_email,contact_phone)
  VALUES (v_ws,p_legal_name,p_tax_id,p_contact_name,p_contact_email,p_contact_phone);
  INSERT INTO workspace_settings(workspace_id,settings) VALUES (v_ws,'{}'::jsonb)
  ON CONFLICT (workspace_id) DO NOTHING;
  INSERT INTO whatsapp_config(workspace_id,status) VALUES (v_ws,'disconnected');
  RETURN v_ws;
END;
$$;
REVOKE ALL ON FUNCTION public.create_company(text,text,text,text,text,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_company(text,text,text,text,text,text)
  TO authenticated;

-- Los ajustes que ve la empresa son SOLO los que ella puso (sin defaults
-- disfrazados); las funciones internas conservan fallbacks seguros.
CREATE OR REPLACE FUNCTION public.get_my_workspace_settings(p_workspace_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'sin acceso a la empresa';
  END IF;
  SELECT settings INTO v FROM workspace_settings WHERE workspace_id = p_workspace_id;
  RETURN coalesce(v,'{}'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_workspace_settings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_workspace_settings(uuid) TO authenticated;
