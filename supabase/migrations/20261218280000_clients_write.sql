-- Clientes: la empresa crea y edita los suyos (faltaba política de escritura)
-- Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778
GRANT INSERT, UPDATE ON clients TO authenticated;
DROP POLICY IF EXISTS clients_insert_member ON clients;
CREATE POLICY clients_insert_member ON clients FOR INSERT TO authenticated
  WITH CHECK (workspace_id IS NOT NULL AND public.is_workspace_member(workspace_id));
DROP POLICY IF EXISTS clients_update_member ON clients;
CREATE POLICY clients_update_member ON clients FOR UPDATE TO authenticated
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));
