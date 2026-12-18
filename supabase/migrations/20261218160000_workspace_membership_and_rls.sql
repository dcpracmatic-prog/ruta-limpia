/*
# Workspace membership and row-level isolation

## Problem
Every operational policy was `USING (true)` for the `authenticated` role:
anyone who registered an account could read, edit and delete every service,
evidence file and incident in every workspace. `workspace_id` grouped rows in
the UI but isolated nothing.

## Fix
1. New `workspace_members` table: a user only reaches a workspace (zone) when
   a membership row links them to it. New sign-ups get NO membership, so a
   fresh account sees an empty app until an administrator adds it.
2. Existing profiles are backfilled as `admin` members of every existing
   workspace so the current team keeps working. REVIEW `workspace_members`
   after applying this migration and delete any account you do not recognise:
   the backfill cannot tell a teammate from a stranger who registered earlier.
3. Creating a workspace makes its creator an `owner` member (trigger), so the
   existing "new zone" flow keeps working.
4. All `USING (true)` policies on operational tables are dropped and replaced
   with membership checks. Child rows (events, evidences, incidents,
   validations, notifications) inherit access from their service.
5. DELETE is revoked from `authenticated` on operational tables (the UI never
   deletes them). Storage objects can still be deleted, but only inside a
   service folder the user is a member of.
6. `profiles` is now readable only by its owner (the app only ever loads the
   signed-in profile).
7. `clients.workspace_id` / `whatsapp_config.workspace_id` are nullable:
   legacy rows with NULL stay visible to any workspace member; rows assigned
   to a workspace are isolated to that workspace's members.
8. `whatsapp_messages.external_message_id` stores Meta's message id with a
   unique index so webhook retries cannot insert duplicates.

## Adding a teammate after this migration
  INSERT INTO workspace_members (workspace_id, user_id, role)
  VALUES ('<workspace uuid>', '<auth user uuid>', 'member');
*/

-- 1. Membership table -------------------------------------------------------
CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE INDEX IF NOT EXISTS workspace_members_user_id_idx
  ON workspace_members (user_id);

ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;

-- 2. Ownership / scoping columns -------------------------------------------
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
  DEFAULT auth.uid();

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS clients_workspace_id_idx ON clients (workspace_id);

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS whatsapp_config_workspace_id_idx
  ON whatsapp_config (workspace_id);

ALTER TABLE whatsapp_messages
  ADD COLUMN IF NOT EXISTS external_message_id text;

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_messages_external_id_uidx
  ON whatsapp_messages (external_message_id)
  WHERE external_message_id IS NOT NULL;

-- 3. Backfill: current team keeps access (review afterwards, see header) ----
INSERT INTO workspace_members (workspace_id, user_id, role)
SELECT w.id, p.id, 'admin'
FROM workspaces w
CROSS JOIN profiles p
ON CONFLICT (workspace_id, user_id) DO NOTHING;

-- 4. Membership helpers (SECURITY DEFINER avoids RLS recursion) -------------
CREATE OR REPLACE FUNCTION public.is_workspace_member(target_workspace uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT target_workspace IS NOT NULL AND EXISTS (
    SELECT 1 FROM workspace_members
    WHERE workspace_id = target_workspace AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_any_workspace_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members WHERE user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_service(target_service uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT target_service IS NOT NULL AND EXISTS (
    SELECT 1
    FROM services s
    JOIN workspace_members m ON m.workspace_id = s.workspace_id
    WHERE s.id = target_service AND m.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_workspace_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_any_workspace_member() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_access_service(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_workspace_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_any_workspace_member() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_service(uuid) TO authenticated;

-- 5. Workspace creator becomes owner member ---------------------------------
CREATE OR REPLACE FUNCTION public.add_workspace_creator_as_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.created_by IS NOT NULL THEN
    INSERT INTO workspace_members (workspace_id, user_id, role)
    VALUES (NEW.id, NEW.created_by, 'owner')
    ON CONFLICT (workspace_id, user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.add_workspace_creator_as_owner() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_workspace_created ON workspaces;
CREATE TRIGGER on_workspace_created
  AFTER INSERT ON workspaces
  FOR EACH ROW EXECUTE FUNCTION public.add_workspace_creator_as_owner();

-- 6. Grants: least privilege for the app roles ------------------------------
REVOKE ALL ON clients, services, service_events, evidences, incidents,
  delivery_validations, notifications, workspaces, workspace_members,
  whatsapp_config, whatsapp_messages, ai_extractions, profiles
  FROM anon;

REVOKE ALL ON clients, services, service_events, evidences, incidents,
  delivery_validations, notifications, workspaces, workspace_members,
  whatsapp_config, whatsapp_messages, ai_extractions, profiles
  FROM authenticated;

GRANT SELECT ON clients TO authenticated;
GRANT SELECT, INSERT, UPDATE ON services TO authenticated;
GRANT SELECT, INSERT, UPDATE ON service_events TO authenticated;
GRANT SELECT, INSERT, UPDATE ON evidences TO authenticated;
GRANT SELECT, INSERT, UPDATE ON incidents TO authenticated;
GRANT SELECT, INSERT, UPDATE ON delivery_validations TO authenticated;
GRANT SELECT, UPDATE ON notifications TO authenticated;
GRANT SELECT, INSERT ON workspaces TO authenticated;
GRANT SELECT ON workspace_members TO authenticated;
GRANT SELECT, INSERT, UPDATE ON whatsapp_config TO authenticated;
GRANT SELECT ON whatsapp_messages TO authenticated;
GRANT SELECT ON ai_extractions TO authenticated;
GRANT SELECT ON profiles TO authenticated;
GRANT UPDATE (display_name) ON profiles TO authenticated;

-- 7. Drop every existing policy on the operational tables -------------------
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'clients', 'services', 'service_events', 'evidences', 'incidents',
        'delivery_validations', 'notifications', 'workspaces',
        'workspace_members', 'whatsapp_config', 'whatsapp_messages',
        'ai_extractions', 'profiles'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I',
      pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;

  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname LIKE 'shared_evidence_%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', pol.policyname);
  END LOOP;
END $$;

-- 8. Membership policies -----------------------------------------------------

-- profiles: own row only
CREATE POLICY "profiles_select_own" ON profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY "profiles_update_own" ON profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- workspace_members: see only your own memberships; managed by admins/SQL
CREATE POLICY "workspace_members_select_own" ON workspace_members
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- workspaces: members (or the creator, so INSERT ... RETURNING works)
CREATE POLICY "workspaces_select_member" ON workspaces
  FOR SELECT TO authenticated
  USING (public.is_workspace_member(id) OR created_by = auth.uid());
CREATE POLICY "workspaces_insert_own" ON workspaces
  FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid());

-- clients: legacy NULL-workspace rows visible to any member, else isolated
CREATE POLICY "clients_select_member" ON clients
  FOR SELECT TO authenticated
  USING (
    (workspace_id IS NULL AND public.is_any_workspace_member())
    OR public.is_workspace_member(workspace_id)
  );

-- services: full CRUD-minus-delete inside your workspaces
CREATE POLICY "services_select_member" ON services
  FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id));
CREATE POLICY "services_insert_member" ON services
  FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id));
CREATE POLICY "services_update_member" ON services
  FOR UPDATE TO authenticated
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

-- child tables inherit access from their service
CREATE POLICY "service_events_select_member" ON service_events
  FOR SELECT TO authenticated USING (public.can_access_service(service_id));
CREATE POLICY "service_events_insert_member" ON service_events
  FOR INSERT TO authenticated WITH CHECK (public.can_access_service(service_id));
CREATE POLICY "service_events_update_member" ON service_events
  FOR UPDATE TO authenticated
  USING (public.can_access_service(service_id))
  WITH CHECK (public.can_access_service(service_id));

CREATE POLICY "evidences_select_member" ON evidences
  FOR SELECT TO authenticated USING (public.can_access_service(service_id));
CREATE POLICY "evidences_insert_member" ON evidences
  FOR INSERT TO authenticated WITH CHECK (public.can_access_service(service_id));
CREATE POLICY "evidences_update_member" ON evidences
  FOR UPDATE TO authenticated
  USING (public.can_access_service(service_id))
  WITH CHECK (public.can_access_service(service_id));

CREATE POLICY "incidents_select_member" ON incidents
  FOR SELECT TO authenticated USING (public.can_access_service(service_id));
CREATE POLICY "incidents_insert_member" ON incidents
  FOR INSERT TO authenticated WITH CHECK (public.can_access_service(service_id));
CREATE POLICY "incidents_update_member" ON incidents
  FOR UPDATE TO authenticated
  USING (public.can_access_service(service_id))
  WITH CHECK (public.can_access_service(service_id));

CREATE POLICY "delivery_validations_select_member" ON delivery_validations
  FOR SELECT TO authenticated USING (public.can_access_service(service_id));
CREATE POLICY "delivery_validations_insert_member" ON delivery_validations
  FOR INSERT TO authenticated WITH CHECK (public.can_access_service(service_id));
CREATE POLICY "delivery_validations_update_member" ON delivery_validations
  FOR UPDATE TO authenticated
  USING (public.can_access_service(service_id))
  WITH CHECK (public.can_access_service(service_id));

CREATE POLICY "notifications_select_member" ON notifications
  FOR SELECT TO authenticated USING (public.can_access_service(service_id));
CREATE POLICY "notifications_update_member" ON notifications
  FOR UPDATE TO authenticated
  USING (public.can_access_service(service_id))
  WITH CHECK (public.can_access_service(service_id));

-- WhatsApp config: legacy global row for any member, else workspace-isolated
CREATE POLICY "whatsapp_config_select_member" ON whatsapp_config
  FOR SELECT TO authenticated
  USING (
    (workspace_id IS NULL AND public.is_any_workspace_member())
    OR public.is_workspace_member(workspace_id)
  );
CREATE POLICY "whatsapp_config_insert_member" ON whatsapp_config
  FOR INSERT TO authenticated
  WITH CHECK (
    (workspace_id IS NULL AND public.is_any_workspace_member())
    OR public.is_workspace_member(workspace_id)
  );
CREATE POLICY "whatsapp_config_update_member" ON whatsapp_config
  FOR UPDATE TO authenticated
  USING (
    (workspace_id IS NULL AND public.is_any_workspace_member())
    OR public.is_workspace_member(workspace_id)
  )
  WITH CHECK (
    (workspace_id IS NULL AND public.is_any_workspace_member())
    OR public.is_workspace_member(workspace_id)
  );

-- WhatsApp messages: matched messages follow their service; unmatched ones
-- (needs_human) are visible to any workspace member so they can be triaged.
CREATE POLICY "whatsapp_messages_select_member" ON whatsapp_messages
  FOR SELECT TO authenticated
  USING (
    (service_id IS NOT NULL AND public.can_access_service(service_id))
    OR (service_id IS NULL AND public.is_any_workspace_member())
  );

CREATE POLICY "ai_extractions_select_member" ON ai_extractions
  FOR SELECT TO authenticated
  USING (
    (service_id IS NOT NULL AND public.can_access_service(service_id))
    OR (
      evidence_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM evidences e
        WHERE e.id = evidence_id AND public.can_access_service(e.service_id)
      )
    )
  );

-- Storage: evidence files live under "<service_id>/<file>"; only members of
-- that service's workspace may upload, read (signed URLs) or delete them.
CREATE POLICY "evidence_storage_select_member" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'service-evidence'
    AND CASE
      WHEN (storage.foldername(name))[1] ~
        '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      THEN public.can_access_service(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );

CREATE POLICY "evidence_storage_insert_member" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'service-evidence'
    AND CASE
      WHEN (storage.foldername(name))[1] ~
        '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      THEN public.can_access_service(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );

CREATE POLICY "evidence_storage_delete_member" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'service-evidence'
    AND CASE
      WHEN (storage.foldername(name))[1] ~
        '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      THEN public.can_access_service(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );
