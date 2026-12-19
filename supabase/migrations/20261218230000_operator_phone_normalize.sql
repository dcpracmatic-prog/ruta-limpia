-- Normalización de teléfono de operador (formatos MX: 52, 521, 10 dígitos)
-- Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778
CREATE OR REPLACE FUNCTION public.normalize_phone(p_phone text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN d LIKE '521%' AND length(d) = 13 THEN substr(d, 4)
    WHEN d LIKE '52%' AND length(d) = 12 THEN substr(d, 3)
    ELSE d END
  FROM (SELECT regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g') AS d) x;
$$;

CREATE OR REPLACE FUNCTION public.validate_operator_phone(p_phone text)
RETURNS TABLE (workspace_id uuid, operator_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT workspace_id, operator_name FROM operator_phones
  WHERE active AND public.normalize_phone(phone) = public.normalize_phone(p_phone);
$$;
REVOKE ALL ON FUNCTION public.validate_operator_phone(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_operator_phone(text) TO service_role;
