/*
# Restrict profile privileges to display name edits

1. Changes
- Removed all access to `profiles` for the `anon` role (sign-in is required).
- Removed table-level INSERT and DELETE for `authenticated`. Profiles are created by the signup trigger and removed with the auth account.
- Replaced table-level UPDATE with a column-level UPDATE on `display_name` only, so users cannot change their own `role`.
- SELECT and the own-row UPDATE policy are unchanged.

2. Security
- Users can read all profiles (needed to show the team) and edit only their own `display_name`.
- The `role` column can only be changed by a database administrator.
*/

REVOKE ALL ON profiles FROM anon;
REVOKE INSERT, DELETE, UPDATE ON profiles FROM authenticated;
GRANT SELECT ON profiles TO authenticated;
GRANT UPDATE (display_name) ON profiles TO authenticated;
