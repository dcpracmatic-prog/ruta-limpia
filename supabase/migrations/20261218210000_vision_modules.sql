-- Ruta Limpia — módulos de la visión (2026-12-18)
-- Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778
--
-- Implementa, sobre la base ya asegurada por membresía:
--  1. Cadena de custodia criptográfica (evidence_seals, append-only).
--  2. Presupuestos por servicio, gastos y marca de riesgo fiscal.
--  3. Facturas y cobranza autónoma (avisos en cola; el envío por WhatsApp
--     requiere plantilla aprobada y número publicado: no se finge envío).
--  4. Cadena de frío (reportes de temperatura con alerta) y aduanas
--     (sellos/demoras sellados en la cadena).
--  5. Validación de teléfono de operador y cola de extracción IA.
--  6. Roles con efecto real: owner/admin escriben finanzas; member lee.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Rol del usuario en un workspace ------------------------------------------
CREATE OR REPLACE FUNCTION public.workspace_role(target_workspace uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT role FROM workspace_members
  WHERE workspace_id = target_workspace AND user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.workspace_role(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_role(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_workspace_admin(target_workspace uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT public.workspace_role(target_workspace) IN ('owner','admin');
$$;
REVOKE ALL ON FUNCTION public.is_workspace_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_workspace_admin(uuid) TO authenticated;

-- 1. Cadena de custodia ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.evidence_seals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
  evidence_id uuid REFERENCES evidences(id) ON DELETE RESTRICT,
  whatsapp_message_id uuid REFERENCES whatsapp_messages(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('evidence','message','customs','temperature','incident','note')),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  prev_seal_hash text,
  seal_hash text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  sealed_by uuid,
  sealed_at timestamptz NOT NULL DEFAULT now(),
  seq bigint GENERATED ALWAYS AS IDENTITY
);
CREATE INDEX IF NOT EXISTS evidence_seals_service_idx
  ON public.evidence_seals (service_id, seq);

CREATE OR REPLACE FUNCTION public.compute_seal_hash()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  SELECT seal_hash INTO NEW.prev_seal_hash
  FROM evidence_seals WHERE service_id = NEW.service_id
  ORDER BY seq DESC LIMIT 1;
  NEW.seal_hash := encode(digest(
    coalesce(NEW.prev_seal_hash,'GENESIS') || '|' || NEW.content_sha256 || '|' ||
    NEW.service_id::text || '|' || NEW.kind || '|' || NEW.payload::text,
    'sha256'), 'hex');
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.compute_seal_hash() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS evidence_seals_hash ON public.evidence_seals;
CREATE TRIGGER evidence_seals_hash BEFORE INSERT ON public.evidence_seals
  FOR EACH ROW EXECUTE FUNCTION public.compute_seal_hash();

ALTER TABLE public.evidence_seals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.evidence_seals FROM anon, authenticated, service_role;
GRANT SELECT ON public.evidence_seals TO authenticated;
GRANT SELECT, INSERT ON public.evidence_seals TO service_role;
DROP POLICY IF EXISTS evidence_seals_select ON public.evidence_seals;
CREATE POLICY evidence_seals_select ON public.evidence_seals FOR SELECT
  TO authenticated USING (public.can_access_service(service_id));
-- Sin políticas de INSERT/UPDATE/DELETE para authenticated y sin grants de
-- UPDATE/DELETE para nadie: append-only también para administradores.

CREATE OR REPLACE FUNCTION public.seal_content(
  p_service_id uuid, p_kind text, p_content_sha256 text,
  p_evidence_id uuid DEFAULT NULL, p_whatsapp_message_id uuid DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  INSERT INTO evidence_seals (service_id, kind, content_sha256, evidence_id,
    whatsapp_message_id, payload, sealed_by)
  VALUES (p_service_id, p_kind, lower(p_content_sha256), p_evidence_id,
    p_whatsapp_message_id, coalesce(p_payload,'{}'::jsonb), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.seal_content(uuid,text,text,uuid,uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seal_content(uuid,text,text,uuid,uuid,jsonb)
  TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.verify_seal_chain(p_service_id uuid)
RETURNS TABLE (seals bigint, ok boolean, first_broken uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE r record; v_prev text := NULL; v_expected text; v_count bigint := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  FOR r IN SELECT * FROM evidence_seals WHERE service_id = p_service_id
           ORDER BY seq LOOP
    v_count := v_count + 1;
    v_expected := encode(digest(
      coalesce(v_prev,'GENESIS') || '|' || r.content_sha256 || '|' ||
      r.service_id::text || '|' || r.kind || '|' || r.payload::text,
      'sha256'), 'hex');
    IF r.prev_seal_hash IS DISTINCT FROM v_prev OR r.seal_hash <> v_expected THEN
      RETURN QUERY SELECT v_count, false, r.id; RETURN;
    END IF;
    v_prev := r.seal_hash;
  END LOOP;
  RETURN QUERY SELECT v_count, true, NULL::uuid;
END;
$$;
REVOKE ALL ON FUNCTION public.verify_seal_chain(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_seal_chain(uuid) TO authenticated, service_role;

-- 2. Presupuestos, gastos y riesgo fiscal ------------------------------------
CREATE TABLE IF NOT EXISTS public.service_budgets (
  service_id uuid PRIMARY KEY REFERENCES services(id) ON DELETE CASCADE,
  diesel numeric(12,2) NOT NULL DEFAULT 0,
  tolls numeric(12,2) NOT NULL DEFAULT 0,
  per_diem numeric(12,2) NOT NULL DEFAULT 0,
  other numeric(12,2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('diesel','tolls','per_diem','other')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  spent_at timestamptz NOT NULL DEFAULT now(),
  station text,
  evidence_id uuid REFERENCES evidences(id) ON DELETE SET NULL,
  duplicate_of uuid REFERENCES expenses(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expenses_service_idx ON public.expenses (service_id, category);

CREATE OR REPLACE VIEW public.expense_risk AS
SELECT e.*,
  CASE
    WHEN e.duplicate_of IS NOT NULL THEN 'duplicado'
    WHEN e.evidence_id IS NULL THEN 'sin_evidencia'
    WHEN spent.total > budget.limit_amount THEN 'excede_presupuesto'
    ELSE 'ok'
  END AS risk,
  spent.total AS category_total,
  budget.limit_amount AS category_budget
FROM expenses e
JOIN LATERAL (
  SELECT sum(amount) AS total FROM expenses x
  WHERE x.service_id = e.service_id AND x.category = e.category
    AND x.created_at <= e.created_at
) spent ON true
JOIN LATERAL (
  SELECT CASE e.category
    WHEN 'diesel' THEN b.diesel WHEN 'tolls' THEN b.tolls
    WHEN 'per_diem' THEN b.per_diem ELSE b.other END AS limit_amount
  FROM service_budgets b WHERE b.service_id = e.service_id
  UNION ALL SELECT 0 WHERE NOT EXISTS
    (SELECT 1 FROM service_budgets b WHERE b.service_id = e.service_id)
  LIMIT 1
) budget ON true;

CREATE OR REPLACE FUNCTION public.register_expense(
  p_service_id uuid, p_category text, p_amount numeric,
  p_evidence_id uuid DEFAULT NULL, p_station text DEFAULT NULL,
  p_spent_at timestamptz DEFAULT now())
RETURNS TABLE (expense_id uuid, risk text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_id uuid; v_dup uuid; v_risk text; v_service services%ROWTYPE;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  SELECT id INTO v_dup FROM expenses
  WHERE service_id = p_service_id AND category = p_category
    AND amount = p_amount AND spent_at::date = p_spent_at::date
  ORDER BY created_at LIMIT 1;
  INSERT INTO expenses (service_id, category, amount, evidence_id, station, spent_at, duplicate_of)
  VALUES (p_service_id, p_category, p_amount, p_evidence_id, p_station, p_spent_at, v_dup)
  RETURNING id INTO v_id;
  SELECT r.risk INTO v_risk FROM expense_risk r WHERE r.id = v_id;
  IF v_risk <> 'ok' THEN
    SELECT * INTO v_service FROM services WHERE id = p_service_id;
    INSERT INTO notifications (service_id, recipient_role, recipient_name, action_required, context)
    VALUES (p_service_id, 'admin', v_service.responsible,
      'Revisar gasto en riesgo fiscal',
      format('Gasto %s por $%s marcado: %s', p_category, p_amount, v_risk));
  END IF;
  RETURN QUERY SELECT v_id, v_risk;
END;
$$;
REVOKE ALL ON FUNCTION public.register_expense(uuid,text,numeric,uuid,text,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_expense(uuid,text,numeric,uuid,text,timestamptz)
  TO authenticated, service_role;

-- 3. Facturas y cobranza autónoma ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  folio text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  issued_at date NOT NULL DEFAULT current_date,
  credit_days integer NOT NULL DEFAULT 30 CHECK (credit_days >= 0),
  penalty_clause text,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','paid','cancelled','disputed')),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, folio)
);

CREATE TABLE IF NOT EXISTS public.collection_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  level integer NOT NULL CHECK (level BETWEEN 1 AND 3),
  channel text NOT NULL DEFAULT 'whatsapp+email',
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','sent','failed','answered')),
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS collection_notices_invoice_idx
  ON public.collection_notices (invoice_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.run_collections(p_today date DEFAULT current_date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE r record; v_level integer; v_count integer := 0; v_msg text;
BEGIN
  FOR r IN
    SELECT i.*, c.name AS client_name,
           (p_today - (i.issued_at + i.credit_days)) AS days_overdue
    FROM invoices i JOIN clients c ON c.id = i.client_id
    WHERE i.status = 'open' AND i.issued_at + i.credit_days < p_today
  LOOP
    SELECT count(*) + 1 INTO v_level FROM collection_notices
    WHERE invoice_id = r.id;
    IF v_level > 3 THEN CONTINUE; END IF;
    -- No repetir aviso el mismo día.
    IF EXISTS (SELECT 1 FROM collection_notices
               WHERE invoice_id = r.id AND created_at::date = p_today) THEN
      CONTINUE;
    END IF;
    v_msg := format(
      'Estimado cliente %s: la factura %s por $%s venció hace %s día(s) '
      '(crédito de %s días). %s Favor de realizar el pago o enviar su '
      'comprobante por este medio para conciliación inmediata.',
      r.client_name, r.folio, r.amount, r.days_overdue, r.credit_days,
      coalesce('Conforme a la cláusula contractual: ' || r.penalty_clause || '. ', ''));
    INSERT INTO collection_notices (invoice_id, level, message)
    VALUES (r.id, v_level, v_msg);
    v_count := v_count + 1;
    IF v_level = 3 AND r.service_id IS NOT NULL THEN
      INSERT INTO notifications (service_id, recipient_role, recipient_name, action_required, context)
      SELECT r.service_id, 'direccion_financiera', 'Dirección Financiera',
             'Escalar cobranza: posible bloqueo de servicio',
             format('Factura %s de %s con 3 avisos sin pago', r.folio, r.client_name);
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.run_collections(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_collections(date) TO service_role;

-- 4. Cadena de frío y aduanas --------------------------------------------------
ALTER TABLE services
  ADD COLUMN IF NOT EXISTS temp_min numeric(5,2),
  ADD COLUMN IF NOT EXISTS temp_max numeric(5,2),
  ADD COLUMN IF NOT EXISTS operator_phone text;

CREATE TABLE IF NOT EXISTS public.temperature_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  celsius numeric(5,2) NOT NULL,
  reported_by text,
  reported_at timestamptz NOT NULL DEFAULT now(),
  out_of_range boolean NOT NULL DEFAULT false
);

CREATE OR REPLACE FUNCTION public.report_temperature(
  p_service_id uuid, p_celsius numeric, p_reported_by text DEFAULT NULL)
RETURNS TABLE (report_id uuid, out_of_range boolean, alerted boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_service services%ROWTYPE; v_out boolean; v_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  SELECT * INTO v_service FROM services WHERE id = p_service_id;
  v_out := (v_service.temp_min IS NOT NULL AND p_celsius < v_service.temp_min)
        OR (v_service.temp_max IS NOT NULL AND p_celsius > v_service.temp_max);
  INSERT INTO temperature_reports (service_id, celsius, reported_by, out_of_range)
  VALUES (p_service_id, p_celsius, p_reported_by, v_out) RETURNING id INTO v_id;
  IF v_out THEN
    INSERT INTO incidents (service_id, incident_type, impact, responsible, pending_action)
    VALUES (p_service_id, 'cadena_de_frio',
      format('Temperatura %s °C fuera de rango [%s, %s]', p_celsius,
             v_service.temp_min, v_service.temp_max),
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
  RETURN QUERY SELECT v_id, v_out, v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.report_temperature(uuid,numeric,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_temperature(uuid,numeric,text)
  TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.customs_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('seal','demurrage_start','demurrage_end','inspection')),
  seal_number text,
  detail text,
  reported_by text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.report_customs_event(
  p_service_id uuid, p_event_type text, p_seal_number text DEFAULT NULL,
  p_detail text DEFAULT NULL, p_reported_by text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  INSERT INTO customs_events (service_id, event_type, seal_number, detail, reported_by)
  VALUES (p_service_id, p_event_type, p_seal_number, p_detail, p_reported_by)
  RETURNING id INTO v_id;
  PERFORM public.seal_content(p_service_id, 'customs',
    encode(digest(v_id::text || '|' || coalesce(p_seal_number,'') || '|' ||
                  coalesce(p_detail,''), 'sha256'), 'hex'),
    NULL, NULL, jsonb_build_object('event_type', p_event_type,
      'seal_number', p_seal_number, 'detail', p_detail));
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.report_customs_event(uuid,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_customs_event(uuid,text,text,text,text)
  TO authenticated, service_role;

-- 5. Operadores y cola de extracción IA ----------------------------------------
CREATE TABLE IF NOT EXISTS public.operator_phones (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  phone text NOT NULL,
  operator_name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (workspace_id, phone)
);

CREATE OR REPLACE FUNCTION public.validate_operator_phone(p_phone text)
RETURNS TABLE (workspace_id uuid, operator_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT workspace_id, operator_name FROM operator_phones
  WHERE active AND regexp_replace(phone, '[^0-9]', '', 'g') =
                 regexp_replace(p_phone, '[^0-9]', '', 'g');
$$;
REVOKE ALL ON FUNCTION public.validate_operator_phone(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_operator_phone(text) TO service_role;

ALTER TABLE ai_extractions
  ADD COLUMN IF NOT EXISTS document_type text
    CHECK (document_type IN ('pod','ticket','transfer','other')),
  ADD COLUMN IF NOT EXISTS amount numeric(12,2),
  ADD COLUMN IF NOT EXISTS currency text DEFAULT 'MXN',
  ADD COLUMN IF NOT EXISTS receiver text,
  ADD COLUMN IF NOT EXISTS extracted jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS model text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','rejected'));

CREATE TABLE IF NOT EXISTS public.extraction_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  whatsapp_message_id uuid REFERENCES whatsapp_messages(id) ON DELETE CASCADE,
  evidence_id uuid REFERENCES evidences(id) ON DELETE CASCADE,
  service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','done','failed','pending_config')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS extraction_jobs_status_idx
  ON public.extraction_jobs (status, created_at);

-- 6. RLS de las tablas nuevas ---------------------------------------------------
ALTER TABLE service_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE temperature_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE customs_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE operator_phones ENABLE ROW LEVEL SECURITY;
ALTER TABLE extraction_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON service_budgets, expenses, invoices, collection_notices,
  temperature_reports, customs_events, operator_phones, extraction_jobs
  FROM anon;
GRANT SELECT ON service_budgets, expenses, invoices, collection_notices,
  temperature_reports, customs_events, operator_phones, extraction_jobs
  TO authenticated;
GRANT INSERT, UPDATE ON service_budgets, invoices, operator_phones TO authenticated;
GRANT ALL ON service_budgets, expenses, invoices, collection_notices,
  temperature_reports, customs_events, operator_phones, extraction_jobs
  TO service_role;

DROP POLICY IF EXISTS budgets_select ON service_budgets;
CREATE POLICY budgets_select ON service_budgets FOR SELECT TO authenticated
  USING (public.can_access_service(service_id));
DROP POLICY IF EXISTS budgets_write ON service_budgets;
CREATE POLICY budgets_write ON service_budgets FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM services s WHERE s.id = service_id
                 AND public.is_workspace_admin(s.workspace_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM services s WHERE s.id = service_id
                 AND public.is_workspace_admin(s.workspace_id)));

DROP POLICY IF EXISTS expenses_select ON expenses;
CREATE POLICY expenses_select ON expenses FOR SELECT TO authenticated
  USING (public.can_access_service(service_id));

DROP POLICY IF EXISTS invoices_select ON invoices;
CREATE POLICY invoices_select ON invoices FOR SELECT TO authenticated
  USING (service_id IS NOT NULL AND public.can_access_service(service_id)
         OR EXISTS (SELECT 1 FROM clients c WHERE c.id = client_id
                    AND (c.workspace_id IS NULL
                         AND public.is_any_workspace_member()
                         OR public.is_workspace_member(c.workspace_id))));
DROP POLICY IF EXISTS invoices_write ON invoices;
CREATE POLICY invoices_write ON invoices FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM clients c WHERE c.id = client_id
                 AND public.is_workspace_admin(c.workspace_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM clients c WHERE c.id = client_id
                 AND public.is_workspace_admin(c.workspace_id)));

DROP POLICY IF EXISTS notices_select ON collection_notices;
CREATE POLICY notices_select ON collection_notices FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM invoices i WHERE i.id = invoice_id
                 AND i.service_id IS NOT NULL
                 AND public.can_access_service(i.service_id)));

DROP POLICY IF EXISTS temp_select ON temperature_reports;
CREATE POLICY temp_select ON temperature_reports FOR SELECT TO authenticated
  USING (public.can_access_service(service_id));
DROP POLICY IF EXISTS customs_select ON customs_events;
CREATE POLICY customs_select ON customs_events FOR SELECT TO authenticated
  USING (public.can_access_service(service_id));
DROP POLICY IF EXISTS operators_select ON operator_phones;
CREATE POLICY operators_select ON operator_phones FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));
DROP POLICY IF EXISTS operators_write ON operator_phones;
CREATE POLICY operators_write ON operator_phones FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));
DROP POLICY IF EXISTS jobs_select ON extraction_jobs;
CREATE POLICY jobs_select ON extraction_jobs FOR SELECT TO authenticated
  USING (service_id IS NOT NULL AND public.can_access_service(service_id));

-- Cobranza diaria 14:00 UTC (08:00 America/Mexico_City), dentro de la base.
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'ruta-limpia-cobranza';
SELECT cron.schedule('ruta-limpia-cobranza', '0 14 * * *',
                     'SELECT public.run_collections()');
