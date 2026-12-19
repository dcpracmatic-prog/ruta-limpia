-- Ruta Limpia — matriz de roles de la lección + expediente exportable
-- Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778
-- Operador: solo WhatsApp, sin acceso web. Auxiliar: monitorea.
-- Contador: finanzas. Admin/Dirección: control total de su empresa.

ALTER TABLE workspace_members DROP CONSTRAINT IF EXISTS workspace_members_role_check;
ALTER TABLE workspace_members ADD CONSTRAINT workspace_members_role_check
  CHECK (role IN ('owner','admin','member','auxiliar','contador','operador'));

-- El operador no entra a la web: no es miembro a efectos de datos
CREATE OR REPLACE FUNCTION public.is_workspace_member(target_workspace uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT EXISTS (SELECT 1 FROM workspace_members
    WHERE workspace_id = target_workspace AND user_id = auth.uid()
      AND role <> 'operador');
$$;

CREATE OR REPLACE FUNCTION public.workspace_role(target_workspace uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT role FROM workspace_members
  WHERE workspace_id = target_workspace AND user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.can_see_finance(target_workspace uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT coalesce(public.workspace_role(target_workspace)
    IN ('owner','admin','contador'), false);
$$;

-- Finanzas: contador y dirección sí; auxiliar/member no
DROP POLICY IF EXISTS invoices_select ON invoices;
CREATE POLICY invoices_select ON invoices FOR SELECT TO authenticated
  USING (public.can_see_finance(coalesce(
    (SELECT workspace_id FROM services WHERE id = service_id),
    (SELECT workspace_id FROM clients WHERE id = client_id))));
DROP POLICY IF EXISTS expenses_select ON expenses;
CREATE POLICY expenses_select ON expenses FOR SELECT TO authenticated
  USING (public.can_see_finance(
    (SELECT workspace_id FROM services WHERE id = service_id))
    OR public.is_workspace_member(
    (SELECT workspace_id FROM services WHERE id = service_id))
       AND public.workspace_role(
    (SELECT workspace_id FROM services WHERE id = service_id)) = 'member');

-- Expediente completo exportable en un clic (JSON listo para auditoría)
CREATE OR REPLACE FUNCTION public.export_service_file(p_service_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE v jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  SELECT jsonb_build_object(
    'servicio', to_jsonb(s),
    'evidencias', coalesce((SELECT jsonb_agg(to_jsonb(e)) FROM evidences e
      WHERE e.service_id = s.id), '[]'::jsonb),
    'gastos', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM expense_risk x
      WHERE x.service_id = s.id), '[]'::jsonb),
    'presupuesto', (SELECT to_jsonb(b) FROM service_budgets b
      WHERE b.service_id = s.id),
    'sellos', coalesce((SELECT jsonb_agg(to_jsonb(es) ORDER BY es.seq)
      FROM evidence_seals es WHERE es.service_id = s.id), '[]'::jsonb),
    'cadena', (SELECT to_jsonb(c) FROM verify_seal_chain(s.id) c),
    'incidencias', coalesce((SELECT jsonb_agg(to_jsonb(i)) FROM incidents i
      WHERE i.service_id = s.id), '[]'::jsonb),
    'temperaturas', coalesce((SELECT jsonb_agg(to_jsonb(t))
      FROM temperature_reports t WHERE t.service_id = s.id), '[]'::jsonb),
    'aduana', coalesce((SELECT jsonb_agg(to_jsonb(ce)) FROM customs_events ce
      WHERE ce.service_id = s.id), '[]'::jsonb),
    'facturas', coalesce((SELECT jsonb_agg(to_jsonb(inv)) FROM invoices inv
      WHERE inv.service_id = s.id), '[]'::jsonb),
    'exportado_en', now())
  INTO v FROM services s WHERE s.id = p_service_id;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.export_service_file(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.export_service_file(uuid) TO authenticated, service_role;
