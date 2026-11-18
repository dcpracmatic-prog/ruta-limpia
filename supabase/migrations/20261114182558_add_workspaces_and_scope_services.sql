/*
# Add cleaning zones (workspaces) and assign services to them

1. New Tables
- `workspaces`: cleaning zones or branches the team can switch between.
  - `id` (uuid, primary key)
  - `name` (text, not null)
  - `created_at` (timestamptz)

2. Modified Tables
- `services`: new column `workspace_id` that links each service to its zone.
  - Existing services are assigned to the "Piloto Nortecarga" zone.
  - The column is required, so every new service must belong to a zone.

3. Seed Data
- "Piloto Nortecarga" (existing services), "Zona Norte" and "Zona Sur" (empty, ready for operation).

4. Security
- RLS enabled on `workspaces`.
- Authenticated users can read zones. Zones cannot be created, changed or deleted from the app.
- No anonymous access.

5. Important Notes
- Zones are a shared workspace: every signed-in user sees the same zones.
- The seed inserts are idempotent and safe to re-run.
*/

CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON workspaces TO authenticated;

DROP POLICY IF EXISTS "shared_select_workspaces" ON workspaces;
CREATE POLICY "shared_select_workspaces" ON workspaces FOR SELECT
TO authenticated USING (true);

INSERT INTO workspaces (name)
SELECT 'Piloto Nortecarga' WHERE NOT EXISTS (SELECT 1 FROM workspaces WHERE name = 'Piloto Nortecarga');

INSERT INTO workspaces (name)
SELECT 'Zona Norte' WHERE NOT EXISTS (SELECT 1 FROM workspaces WHERE name = 'Zona Norte');

INSERT INTO workspaces (name)
SELECT 'Zona Sur' WHERE NOT EXISTS (SELECT 1 FROM workspaces WHERE name = 'Zona Sur');

ALTER TABLE services ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspaces(id);

UPDATE services
SET workspace_id = (SELECT id FROM workspaces WHERE name = 'Piloto Nortecarga')
WHERE workspace_id IS NULL;

ALTER TABLE services ALTER COLUMN workspace_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS services_workspace_id_idx ON services (workspace_id);
