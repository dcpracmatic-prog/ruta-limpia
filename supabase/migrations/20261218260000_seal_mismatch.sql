-- Alarma de candado: destino debe coincidir con origen (anti-rapiña)
-- Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778
DROP FUNCTION IF EXISTS public.report_customs_event(uuid,text,text,text,text);
CREATE OR REPLACE FUNCTION public.report_customs_event(
  p_service_id uuid, p_event_type text, p_seal_number text DEFAULT NULL,
  p_detail text DEFAULT NULL, p_reported_by text DEFAULT NULL)
RETURNS TABLE (event_id uuid, seal_mismatch boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_id uuid; v_origin text; v_mismatch boolean := false;
        v_service services%ROWTYPE;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_service(p_service_id) THEN
    RAISE EXCEPTION 'sin acceso al servicio';
  END IF;
  SELECT * INTO v_service FROM services WHERE id = p_service_id;
  IF p_seal_number IS NOT NULL THEN
    SELECT seal_number INTO v_origin FROM customs_events
    WHERE service_id = p_service_id AND seal_number IS NOT NULL
    ORDER BY occurred_at LIMIT 1;
    v_mismatch := v_origin IS NOT NULL AND v_origin <> p_seal_number;
  END IF;
  INSERT INTO customs_events(service_id,event_type,seal_number,detail,reported_by)
  VALUES(p_service_id,p_event_type,p_seal_number,p_detail,p_reported_by)
  RETURNING id INTO v_id;
  IF v_mismatch THEN
    INSERT INTO incidents(service_id,incident_type,impact,responsible,pending_action)
    VALUES(p_service_id,'candado_no_coincide',
      format('Candado destino %s distinto al de origen %s',p_seal_number,v_origin),
      coalesce(p_reported_by,v_service.operator_name),
      'ALERTA anti-rapiña: revisar carga y sellos antes de descargar');
    INSERT INTO notifications(service_id,recipient_role,recipient_name,action_required,context)
    VALUES(p_service_id,'admin',v_service.responsible,
      'ALERTA candado no coincide',
      format('Servicio %s: origen %s, destino %s',v_service.reference,v_origin,p_seal_number));
  END IF;
  PERFORM public.seal_content(p_service_id,'customs',
    encode(digest(p_service_id::text||'|'||p_event_type||'|'||
      coalesce(p_seal_number,'')||'|'||now()::text,'sha256'),'hex'),
    NULL,NULL,jsonb_build_object('event_type',p_event_type,
      'seal_number',p_seal_number,'seal_mismatch',v_mismatch));
  RETURN QUERY SELECT v_id, v_mismatch;
END;
$$;
