/*
# Allow signed-in users to create cleaning zones

1. Modified Tables
- `workspaces`: signed-in users can now add new zones or branches.

2. Security
- Grants INSERT on `workspaces` to `authenticated` only.
- New INSERT policy for `authenticated` with no extra condition, consistent with the shared workspace model.
- Zones cannot be edited or deleted from the app.
- No anonymous access.
*/

GRANT INSERT ON workspaces TO authenticated;

DROP POLICY IF EXISTS "shared_insert_workspaces" ON workspaces;
CREATE POLICY "shared_insert_workspaces" ON workspaces FOR INSERT
TO authenticated WITH CHECK (true);
