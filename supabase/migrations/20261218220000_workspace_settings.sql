-- Ruta Limpia — ajustes por empresa/zona (2026-12-18)
-- Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778
-- Cada empresa que contrata la plataforma configura sus propios parámetros;
-- owner/admin escriben, member lee, nadie ve ajustes de otra empresa.

CREATE TABLE IF NOT EXISTS public.workspace_settings (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.default_workspace_settings()
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object(
    'cobranza_activa', true,
    'cobranza_niveles_max', 3,
    'cobranza_dias_entre_avisos', 7,
    'credito_dias_default', 30,
    'penalizacion_default', '',
    'riesgo_fiscal_activo', true,
    'gasto_tolerancia_pct', 0,
    'cadena_frio_activa', true,
    'temp_min_default', null,
    'temp_max_default', null,
    'sellado_activo', true,
    'extraccion_ia_activa', true,
    'validar_operador', true,
    'moneda', 'MXN',
    'zona_horaria', 'America/Mexico_City'
  );
$$;

CREATE OR REPLACE FUNCTION public.get_workspace_settings(p_workspace_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE v jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'sin acceso a la empresa';
  END IF;
  SELECT settings INTO v FROM workspace_settings WHERE workspace_id = p_workspace_id;
  RETURN public.default_workspace_settings() || coalesce(v, '{}'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.get_workspace_settings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_workspace_settings(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_workspace_settings(
  p_workspace_id uuid, p_patch jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_allowed text[] := ARRAY['cobranza_activa','cobranza_niveles_max',
    'cobranza_dias_entre_avisos','credito_dias_default','penalizacion_default',
    'riesgo_fiscal_activo','gasto_tolerancia_pct','cadena_frio_activa',
    'temp_min_default','temp_max_default','sellado_activo',
    'extraccion_ia_activa','validar_operador','moneda','zona_horaria'];
  v_key text;
BEGIN
  IF NOT public.is_workspace_admin(p_workspace_id) THEN
    RAISE EXCEPTION 'solo owner/admin pueden cambiar ajustes';
  END IF;
  FOR v_key IN SELECT jsonb_object_keys(coalesce(p_patch,'{}'::jsonb)) LOOP
    IF NOT (v_key = ANY (v_allowed)) THEN
      RAISE EXCEPTION 'ajuste no permitido: %', v_key;
    END IF;
  END LOOP;
  IF p_patch ? 'cobranza_niveles_max' AND
     (p_patch->>'cobranza_niveles_max')::int NOT BETWEEN 1 AND 3 THEN
    RAISE EXCEPTION 'cobranza_niveles_max debe ser 1..3';
  END IF;
  IF p_patch ? 'cobranza_dias_entre_avisos' AND
     (p_patch->>'cobranza_dias_entre_avisos')::int NOT BETWEEN 0 AND 60 THEN
    RAISE EXCEPTION 'cobranza_dias_entre_avisos debe ser 0..60';
  END IF;
  IF p_patch ? 'gasto_tolerancia_pct' AND
     (p_patch->>'gasto_tolerancia_pct')::numeric NOT BETWEEN 0 AND 100 THEN
    RAISE EXCEPTION 'gasto_tolerancia_pct debe ser 0..100';
  END IF;
  IF p_patch ? 'credito_dias_default' AND
     (p_patch->>'credito_dias_default')::int NOT BETWEEN 0 AND 365 THEN
    RAISE EXCEPTION 'credito_dias_default debe ser 0..365';
  END IF;
  INSERT INTO workspace_settings (workspace_id, settings, updated_by)
  VALUES (p_workspace_id, coalesce(p_patch,'{}'::jsonb), auth.uid())
  ON CONFLICT (workspace_id) DO UPDATE
    SET settings = workspace_settings.settings || EXCLUDED.settings,
        updated_by = auth.uid(), updated_at = now();
  RETURN public.get_workspace_settings(p_workspace_id);
END;
$$;
REVOKE ALL ON FUNCTION public.update_workspace_settings(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_workspace_settings(uuid,jsonb) TO authenticated;

-- Ajustes al crear empresa + backfill
CREATE OR REPLACE FUNCTION public.create_workspace_settings()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
BEGIN
  INSERT INTO workspace_settings (workspace_id) VALUES (NEW.id)
  ON CONFLICT (workspace_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.create_workspace_settings() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS on_workspace_settings ON workspaces;
CREATE TRIGGER on_workspace_settings AFTER INSERT ON workspaces
  FOR EACH ROW EXECUTE FUNCTION public.create_workspace_settings();
INSERT INTO workspace_settings (workspace_id)
SELECT id FROM workspaces ON CONFLICT (workspace_id) DO NOTHING;

ALTER TABLE workspace_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON workspace_settings FROM anon;
GRANT SELECT ON workspace_settings TO authenticated;
GRANT ALL ON workspace_settings TO service_role;
DROP POLICY IF EXISTS ws_settings_select ON workspace_settings;
CREATE POLICY ws_settings_select ON workspace_settings FOR SELECT
  TO authenticated USING (public.is_workspace_member(workspace_id));
-- Escritura solo vía update_workspace_settings (valida rol y claves).

-- Las funciones de negocio leen los ajustes de cada empresa ------------------

CREATE OR REPLACE FUNCTION public.seal_content(
  p_service_id uuid, p_kind text, p_content_sha256 text,
  p_evidence_id uuid DEFAULT NULL, p_whatsapp_message_id uuid DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE v_id uuid; v_ws uuid; v_settings jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  SELECT workspace_id INTO v_ws FROM services WHERE id = p_service_id;
  v_settings := public.get_workspace_settings(v_ws);
  IF NOT coalesce((v_settings->>'sellado_activo')::boolean, true) THEN
    RETURN NULL;
  END IF;
  INSERT INTO evidence_seals (service_id, kind, content_sha256, evidence_id,
    whatsapp_message_id, payload, sealed_by)
  VALUES (p_service_id, p_kind, lower(p_content_sha256), p_evidence_id,
    p_whatsapp_message_id, coalesce(p_payload,'{}'::jsonb), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_expense(
  p_service_id uuid, p_category text, p_amount numeric,
  p_evidence_id uuid DEFAULT NULL, p_station text DEFAULT NULL,
  p_spent_at timestamptz DEFAULT now())
RETURNS TABLE (expense_id uuid, risk text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_id uuid; v_dup uuid; v_risk text; v_service services%ROWTYPE;
        v_settings jsonb; v_tol numeric;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  SELECT * INTO v_service FROM services WHERE id = p_service_id;
  v_settings := public.get_workspace_settings(v_service.workspace_id);
  SELECT id INTO v_dup FROM expenses
  WHERE service_id = p_service_id AND category = p_category
    AND amount = p_amount AND spent_at::date = p_spent_at::date
  ORDER BY created_at LIMIT 1;
  INSERT INTO expenses (service_id, category, amount, evidence_id, station, spent_at, duplicate_of)
  VALUES (p_service_id, p_category, p_amount, p_evidence_id, p_station, p_spent_at, v_dup)
  RETURNING id INTO v_id;
  SELECT r.risk INTO v_risk FROM expense_risk r WHERE r.id = v_id;
  -- Tolerancia de la empresa: exceso dentro del % configurado no es riesgo.
  v_tol := coalesce((v_settings->>'gasto_tolerancia_pct')::numeric, 0);
  IF v_risk = 'excede_presupuesto' AND v_tol > 0 AND EXISTS (
    SELECT 1 FROM expense_risk r WHERE r.id = v_id
      AND r.category_total <= r.category_budget * (1 + v_tol / 100)) THEN
    v_risk := 'ok';
  END IF;
  IF v_risk <> 'ok'
     AND coalesce((v_settings->>'riesgo_fiscal_activo')::boolean, true) THEN
    INSERT INTO notifications (service_id, recipient_role, recipient_name, action_required, context)
    VALUES (p_service_id, 'admin', v_service.responsible,
      'Revisar gasto en riesgo fiscal',
      format('Gasto %s por $%s marcado: %s', p_category, p_amount, v_risk));
  END IF;
  RETURN QUERY SELECT v_id, v_risk;
END;
$$;

CREATE OR REPLACE FUNCTION public.run_collections(p_today date DEFAULT current_date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE r record; v_level integer; v_count integer := 0; v_msg text;
        v_settings jsonb; v_max integer; v_gap integer; v_last date;
BEGIN
  FOR r IN
    SELECT i.*, c.name AS client_name, c.workspace_id AS client_ws,
           s.workspace_id AS service_ws,
           (p_today - (i.issued_at + i.credit_days)) AS days_overdue
    FROM invoices i JOIN clients c ON c.id = i.client_id
    LEFT JOIN services s ON s.id = i.service_id
    WHERE i.status = 'open' AND i.issued_at + i.credit_days < p_today
  LOOP
    v_settings := public.get_workspace_settings(
      coalesce(r.service_ws, r.client_ws));
    IF NOT coalesce((v_settings->>'cobranza_activa')::boolean, true) THEN
      CONTINUE;
    END IF;
    v_max := coalesce((v_settings->>'cobranza_niveles_max')::int, 3);
    v_gap := coalesce((v_settings->>'cobranza_dias_entre_avisos')::int, 7);
    SELECT count(*) + 1, max(created_at::date) INTO v_level, v_last
    FROM collection_notices WHERE invoice_id = r.id;
    IF v_level > v_max THEN CONTINUE; END IF;
    IF v_last IS NOT NULL AND p_today - v_last < greatest(v_gap, 1) THEN
      CONTINUE;
    END IF;
    v_msg := format(
      'Estimado cliente %s: la factura %s por $%s %s venció hace %s día(s) '
      '(crédito de %s días). %s Favor de realizar el pago o enviar su '
      'comprobante por este medio para conciliación inmediata.',
      r.client_name, r.folio, r.amount,
      coalesce(v_settings->>'moneda', 'MXN'),
      r.days_overdue, r.credit_days,
      coalesce('Conforme a la cláusula contractual: ' ||
        coalesce(r.penalty_clause,
                 nullif(v_settings->>'penalizacion_default','')) || '. ', ''));
    INSERT INTO collection_notices (invoice_id, level, message)
    VALUES (r.id, v_level, v_msg);
    v_count := v_count + 1;
    IF v_level = v_max AND r.service_id IS NOT NULL THEN
      INSERT INTO notifications (service_id, recipient_role, recipient_name, action_required, context)
      VALUES (r.service_id, 'direccion_financiera', 'Dirección Financiera',
        'Escalar cobranza: posible bloqueo de servicio',
        format('Factura %s de %s con %s avisos sin pago',
               r.folio, r.client_name, v_max));
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.run_collections(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_collections(date) TO service_role;

CREATE OR REPLACE FUNCTION public.report_temperature(
  p_service_id uuid, p_celsius numeric, p_reported_by text DEFAULT NULL)
RETURNS TABLE (report_id uuid, out_of_range boolean, alerted boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_service services%ROWTYPE; v_out boolean; v_id uuid;
        v_settings jsonb; v_min numeric; v_max numeric;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  SELECT * INTO v_service FROM services WHERE id = p_service_id;
  v_settings := public.get_workspace_settings(v_service.workspace_id);
  v_min := coalesce(v_service.temp_min,
                    (v_settings->>'temp_min_default')::numeric);
  v_max := coalesce(v_service.temp_max,
                    (v_settings->>'temp_max_default')::numeric);
  v_out := (v_min IS NOT NULL AND p_celsius < v_min)
        OR (v_max IS NOT NULL AND p_celsius > v_max);
  INSERT INTO temperature_reports (service_id, celsius, reported_by, out_of_range)
  VALUES (p_service_id, p_celsius, p_reported_by, v_out) RETURNING id INTO v_id;
  IF v_out AND coalesce((v_settings->>'cadena_frio_activa')::boolean, true) THEN
    INSERT INTO incidents (service_id, incident_type, impact, responsible, pending_action)
    VALUES (p_service_id, 'cadena_de_frio',
      format('Temperatura %s °C fuera de rango [%s, %s]', p_celsius, v_min, v_max),
      coalesce(p_reported_by, v_service.operator_name),
      'Alertar a dueño de flota y cliente; revisar unidad');
    INSERT INTO notifications (service_id, recipient_role, recipient_name, action_required, context)
    VALUES (p_service_id, 'admin', v_service.responsible,
      'ALERTA cadena de frío',
      format('Servicio %s reportó %s °C fuera de rango', v_service.reference, p_celsius));
  END IF;
  PERFORM public.seal_content(p_service_id, 'temperature',
    encode(digest(p_service_id::text || '|' || p_celsius::text || '|' ||
                  now()::text, 'sha256'), 'hex'),
    NULL, NULL, jsonb_build_object('celsius', p_celsius, 'out_of_range', v_out));
  RETURN QUERY SELECT v_id, v_out,
    v_out AND coalesce((v_settings->>'cadena_frio_activa')::boolean, true);
END;
$$;
