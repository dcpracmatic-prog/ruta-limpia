/*
# Add authentication: profiles table, remove anonymous access

## Purpose
Ruta Limpia now requires sign-in. This migration:
1. Creates a `profiles` table linked to auth.users so each account has a display name and role.
2. Removes all `anon` role access — every policy and grant now targets `authenticated` only.
3. Keeps the shared pilot workspace model: all signed-in users see the same operational data
   (no per-user row isolation), but the app is no longer accessible without an account.

## New table
- `profiles`
  - `id` (uuid, primary key, references auth.users ON DELETE CASCADE)
  - `display_name` (text, not null) — shown in the sidebar and topbar
  - `role` (text, not null, default 'operaciones') — one of: operaciones, cobranza, gerencia
  - `created_at` (timestamptz, default now())

## Modified tables (policies replaced)
- `clients`, `services`, `service_events`, `evidences`, `incidents`,
  `delivery_validations`, `notifications` — all policies changed from
  `TO anon, authenticated` to `TO authenticated` only. Grants changed to
  `TO authenticated` only. Data remains shared among authenticated users.

## Storage
- `storage.objects` policies for `service-evidence` bucket changed from
  `TO anon, authenticated` to `TO authenticated` only.

## Security changes
- Anonymous role loses all access to every table and to the evidence storage bucket.
- All CRUD is restricted to authenticated users.
- Profiles table: users can read all profiles (shared team view) and update only their own.
- A trigger auto-creates a profile row when a new auth user signs up.

## Important notes
1. Existing seed data remains intact — no rows are deleted or modified.
2. Email confirmation stays OFF (Supabase default for this project).
3. The `profiles` table uses `auth.uid()` for ownership checks on UPDATE.
4. A `handle_new_user` trigger function inserts a profile row on signup with the
   display name from the signup metadata.
*/

-- ── Profiles table ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  role text NOT NULL DEFAULT 'operaciones' CHECK (role IN ('operaciones','cobranza','gerencia')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

GRANT SELECT, UPDATE ON profiles TO authenticated;

DROP POLICY IF EXISTS "profiles_select_all" ON profiles;
CREATE POLICY "profiles_select_all"
  ON profiles FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "profiles_update_own" ON profiles;
CREATE POLICY "profiles_update_own"
  ON profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ── Auto-create profile on signup ───────────────────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'display_name', split_part(NEW.email, '@', 1))
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO authenticated;

-- ── Remove anon grants on all operational tables ────────────────
REVOKE SELECT, INSERT, UPDATE, DELETE ON clients FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON services FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON service_events FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON evidences FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON incidents FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON delivery_validations FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON notifications FROM anon;

-- ── Replace shared policies (anon+authenticated → authenticated only) ──
-- clients
DROP POLICY IF EXISTS "shared_select_clients" ON clients;
CREATE POLICY "shared_select_clients" ON clients FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "shared_insert_clients" ON clients;
CREATE POLICY "shared_insert_clients" ON clients FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "shared_update_clients" ON clients;
CREATE POLICY "shared_update_clients" ON clients FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "shared_delete_clients" ON clients;
CREATE POLICY "shared_delete_clients" ON clients FOR DELETE TO authenticated USING (true);

-- services
DROP POLICY IF EXISTS "shared_select_services" ON services;
CREATE POLICY "shared_select_services" ON services FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "shared_insert_services" ON services;
CREATE POLICY "shared_insert_services" ON services FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "shared_update_services" ON services;
CREATE POLICY "shared_update_services" ON services FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "shared_delete_services" ON services;
CREATE POLICY "shared_delete_services" ON services FOR DELETE TO authenticated USING (true);

-- service_events
DROP POLICY IF EXISTS "shared_select_events" ON service_events;
CREATE POLICY "shared_select_events" ON service_events FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "shared_insert_events" ON service_events;
CREATE POLICY "shared_insert_events" ON service_events FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "shared_update_events" ON service_events;
CREATE POLICY "shared_update_events" ON service_events FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "shared_delete_events" ON service_events;
CREATE POLICY "shared_delete_events" ON service_events FOR DELETE TO authenticated USING (true);

-- evidences
DROP POLICY IF EXISTS "shared_select_evidences" ON evidences;
CREATE POLICY "shared_select_evidences" ON evidences FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "shared_insert_evidences" ON evidences;
CREATE POLICY "shared_insert_evidences" ON evidences FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "shared_update_evidences" ON evidences;
CREATE POLICY "shared_update_evidences" ON evidences FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "shared_delete_evidences" ON evidences;
CREATE POLICY "shared_delete_evidences" ON evidences FOR DELETE TO authenticated USING (true);

-- incidents
DROP POLICY IF EXISTS "shared_select_incidents" ON incidents;
CREATE POLICY "shared_select_incidents" ON incidents FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "shared_insert_incidents" ON incidents;
CREATE POLICY "shared_insert_incidents" ON incidents FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "shared_update_incidents" ON incidents;
CREATE POLICY "shared_update_incidents" ON incidents FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "shared_delete_incidents" ON incidents;
CREATE POLICY "shared_delete_incidents" ON incidents FOR DELETE TO authenticated USING (true);

-- delivery_validations
DROP POLICY IF EXISTS "shared_select_validations" ON delivery_validations;
CREATE POLICY "shared_select_validations" ON delivery_validations FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "shared_insert_validations" ON delivery_validations;
CREATE POLICY "shared_insert_validations" ON delivery_validations FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "shared_update_validations" ON delivery_validations;
CREATE POLICY "shared_update_validations" ON delivery_validations FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "shared_delete_validations" ON delivery_validations;
CREATE POLICY "shared_delete_validations" ON delivery_validations FOR DELETE TO authenticated USING (true);

-- notifications
DROP POLICY IF EXISTS "shared_select_notifications" ON notifications;
CREATE POLICY "shared_select_notifications" ON notifications FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "shared_insert_notifications" ON notifications;
CREATE POLICY "shared_insert_notifications" ON notifications FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "shared_update_notifications" ON notifications;
CREATE POLICY "shared_update_notifications" ON notifications FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "shared_delete_notifications" ON notifications;
CREATE POLICY "shared_delete_notifications" ON notifications FOR DELETE TO authenticated USING (true);

-- ── Storage: remove anon, keep authenticated only ───────────────
DROP POLICY IF EXISTS "shared_evidence_upload" ON storage.objects;
CREATE POLICY "shared_evidence_upload" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'service-evidence');

DROP POLICY IF EXISTS "shared_evidence_read" ON storage.objects;
CREATE POLICY "shared_evidence_read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'service-evidence');

DROP POLICY IF EXISTS "shared_evidence_delete" ON storage.objects;
CREATE POLICY "shared_evidence_delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'service-evidence');
