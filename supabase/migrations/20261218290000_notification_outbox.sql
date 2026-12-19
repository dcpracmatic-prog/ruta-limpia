-- Envío real a origen, destino, cliente y contador.
-- Sin WhatsApp conectado el aviso queda 'blocked_whatsapp', nunca fingido.
-- Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778

ALTER TABLE clients ADD COLUMN IF NOT EXISTS accountant_email text,
  ADD COLUMN IF NOT EXISTS accountant_phone text,
  ADD COLUMN IF NOT EXISTS origin_email text,
  ADD COLUMN IF NOT EXISTS destination_email text,
  ADD COLUMN IF NOT EXISTS origin_phone text,
  ADD COLUMN IF NOT EXISTS destination_phone text;

CREATE TABLE IF NOT EXISTS public.notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  service_id uuid REFERENCES services(id) ON DELETE CASCADE,
  recipient_role text NOT NULL CHECK (recipient_role IN
    ('origen','destino','cliente','contador','empresa')),
  channel text NOT NULL CHECK (channel IN ('email','whatsapp')),
  destination text NOT NULL,
  subject text, body text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued','sent','failed','blocked_whatsapp','blocked_no_destination')),
  error text, sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE notification_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON notification_outbox FROM anon;
GRANT SELECT ON notification_outbox TO authenticated;
GRANT ALL ON notification_outbox TO service_role;
DROP POLICY IF EXISTS outbox_select_member ON notification_outbox;
CREATE POLICY outbox_select_member ON notification_outbox FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE OR REPLACE FUNCTION public.queue_service_notifications(
  p_service_id uuid, p_event text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE s record; c record; wa_status text; n integer := 0; msg text;
BEGIN
  SELECT * INTO s FROM services WHERE id = p_service_id;
  IF s IS NULL THEN RAISE EXCEPTION 'pedido no encontrado'; END IF;
  SELECT * INTO c FROM clients WHERE id = s.client_id;
  SELECT status INTO wa_status FROM whatsapp_config
    WHERE workspace_id = s.workspace_id LIMIT 1;
  msg := format('Ruta Limpia · %s · Pedido %s: %s → %s. Unidad %s, operador %s. Estado: %s.',
    p_event, s.reference, s.origin, s.destination, s.unit, s.operator_name, s.status);
  INSERT INTO notification_outbox(workspace_id,service_id,recipient_role,channel,destination,subject,body,status)
  SELECT s.workspace_id, s.id, r.role, 'email', r.dest,
    'Ruta Limpia · ' || p_event || ' · ' || s.reference, msg, 'queued'
  FROM (VALUES ('origen',c.origin_email),('destino',c.destination_email),
    ('cliente',c.contact_email),('contador',c.accountant_email)) AS r(role,dest)
  WHERE r.dest IS NOT NULL AND r.dest <> '';
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO notification_outbox(workspace_id,service_id,recipient_role,channel,destination,body,status,error)
  SELECT s.workspace_id, s.id, r.role, 'whatsapp', r.dest, msg,
    CASE WHEN wa_status = 'connected' THEN 'queued' ELSE 'blocked_whatsapp' END,
    CASE WHEN wa_status = 'connected' THEN NULL
      ELSE 'WhatsApp de la empresa no conectado: falta publicar app Meta y número real' END
  FROM (VALUES ('origen',c.origin_phone),('destino',c.destination_phone),
    ('cliente',c.contact_phone),('contador',c.accountant_phone)) AS r(role,dest)
  WHERE r.dest IS NOT NULL AND r.dest <> '';
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_service_notifications(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.queue_service_notifications(uuid,text)
  TO authenticated, service_role;
