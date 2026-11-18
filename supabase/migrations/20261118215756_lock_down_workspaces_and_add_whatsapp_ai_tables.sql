/*
# Lock down workspaces to authenticated only and add WhatsApp + AI tables

## Summary
This migration does two things:
1. Removes ALL privileges from the `anon` role on `workspaces` so unauthenticated requests can no longer read, create, edit, or delete workspaces. The app requires sign-in, so only `authenticated` should reach this table.
2. Creates three new tables to support WhatsApp integration and AI document analysis: `whatsapp_config`, `whatsapp_messages`, and `ai_extractions`.

## 1. Security change on `workspaces`
- `REVOKE ALL ON workspaces FROM anon;` — removes every privilege (SELECT, INSERT, UPDATE, DELETE) from the anon role.
- The `authenticated` role already has SELECT + INSERT and the matching `shared_select_workspaces` / `shared_insert_workspaces` policies, so the app continues to work for signed-in users.
- We also add `UPDATE` and `DELETE` grants and policies for `authenticated` so the admin can eventually edit/rename zones (currently the UI does not expose this, but the grants are ready).

## 2. New table `whatsapp_config`
Stores the WhatsApp Business connection status for the organization. There is at most one active row.
- `id` uuid primary key
- `phone_number` text — the connected WhatsApp Business number (E.164 format, e.g. +5215512345678)
- `display_name` text — label shown in the UI (e.g. "Operaciones Ruta Limpia")
- `status` text CHECK in ('connected','pending','error','disconnected') — current connection state
- `last_error` text nullable — last error message if status = 'error'
- `last_message_at` timestamptz nullable — timestamp of the most recent inbound/outbound message
- `connected_at` timestamptz nullable — when the connection was established
- `created_at` timestamptz default now()

## 3. New table `whatsapp_messages`
Stores every inbound and outbound WhatsApp message exchanged with drivers.
- `id` uuid primary key
- `direction` text CHECK in ('inbound','outbound') — who sent the message
- `from_phone` text — sender phone number (driver for inbound, company for outbound)
- `to_phone` text — recipient phone number
- `body` text nullable — text content of the message
- `media_url` text nullable — URL to attached media (photo/PDF) if any
- `media_mime_type` text nullable — MIME type of the attached media
- `service_id` uuid nullable REFERENCES services(id) — the trip this message is associated with (matched by unit number)
- `ai_handled` boolean default false — whether the AI assistant handled this message automatically
- `needs_human` boolean default false — whether the message was escalated to a human operator
- `created_at` timestamptz default now()

## 4. New table `ai_extractions`
Stores the structured data extracted by the LLM from evidence documents (photos and PDFs).
- `id` uuid primary key
- `evidence_id` uuid REFERENCES evidences(id) — the evidence file that was analyzed
- `service_id` uuid REFERENCES services(id) — the trip this extraction belongs to
- `extracted_text` text nullable — raw text extracted from the document (OCR or PDF text)
- `summary` text nullable — short AI-generated summary of the document content
- `unit_detected` text nullable — unit/vehicle number detected in the document
- `route_detected` text nullable — route or location detected in the document
- `date_detected` text nullable — date mentioned in the document
- `observations` text nullable — additional observations noted by the AI
- `confidence` numeric default 0 — confidence score 0–1
- `created_at` timestamptz default now()

## 5. RLS and grants
- All three new tables have RLS enabled.
- `whatsapp_config`: SELECT + UPDATE to `authenticated` (shared operational data). The edge function uses `service_role` which bypasses RLS.
- `whatsapp_messages`: SELECT to `authenticated`; INSERT to `service_role` only (the webhook writes inbound, the reply function writes outbound — both server-side). Authenticated users can read the conversation history.
- `ai_extractions`: SELECT to `authenticated`; INSERT to `service_role` only (the LLM proxy writes extractions server-side).
- `service_role` grants added so the edge functions can insert rows.

## 6. Policies
- `whatsapp_config`: shared SELECT + UPDATE for authenticated (USING true / WITH CHECK true) — intentionally shared operational config.
- `whatsapp_messages`: shared SELECT for authenticated — all operators see the message log.
- `ai_extractions`: shared SELECT for authenticated — all operators see AI extractions.
- No INSERT/UPDATE/DELETE policies for authenticated on messages/extractions: only `service_role` writes, and service_role bypasses RLS.

## 7. Indexes
- `whatsapp_messages_service_id_idx` on `whatsapp_messages(service_id)` for filtering by trip.
- `whatsapp_messages_created_at_idx` on `whatsapp_messages(created_at DESC)` for recent-message queries.
- `ai_extractions_evidence_id_idx` on `ai_extractions(evidence_id)` for looking up by evidence.
- `ai_extractions_service_id_idx` on `ai_extractions(service_id)` for filtering by trip.
*/

-- 1. Lock down workspaces: remove anon access entirely
REVOKE ALL ON workspaces FROM anon;

-- Add UPDATE and DELETE grants for authenticated (ready for future zone editing)
GRANT UPDATE, DELETE ON workspaces TO authenticated;

DROP POLICY IF EXISTS "shared_update_workspaces" ON workspaces;
CREATE POLICY "shared_update_workspaces"
ON workspaces FOR UPDATE
TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "shared_delete_workspaces" ON workspaces;
CREATE POLICY "shared_delete_workspaces"
ON workspaces FOR DELETE
TO authenticated USING (true);

-- 2. whatsapp_config table
CREATE TABLE IF NOT EXISTS whatsapp_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_number text,
  display_name text,
  status text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('connected','pending','error','disconnected')),
  last_error text,
  last_message_at timestamptz,
  connected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE whatsapp_config ENABLE ROW LEVEL SECURITY;

GRANT SELECT, UPDATE ON whatsapp_config TO authenticated;
GRANT SELECT, INSERT, UPDATE ON whatsapp_config TO service_role;

DROP POLICY IF EXISTS "shared_select_whatsapp_config" ON whatsapp_config;
CREATE POLICY "shared_select_whatsapp_config"
ON whatsapp_config FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "shared_update_whatsapp_config" ON whatsapp_config;
CREATE POLICY "shared_update_whatsapp_config"
ON whatsapp_config FOR UPDATE
TO authenticated USING (true) WITH CHECK (true);

-- 3. whatsapp_messages table
CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  from_phone text NOT NULL,
  to_phone text NOT NULL,
  body text,
  media_url text,
  media_mime_type text,
  service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  ai_handled boolean NOT NULL DEFAULT false,
  needs_human boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE whatsapp_messages ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON whatsapp_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_messages TO service_role;

DROP POLICY IF EXISTS "shared_select_whatsapp_messages" ON whatsapp_messages;
CREATE POLICY "shared_select_whatsapp_messages"
ON whatsapp_messages FOR SELECT
TO authenticated USING (true);

CREATE INDEX IF NOT EXISTS whatsapp_messages_service_id_idx ON whatsapp_messages(service_id);
CREATE INDEX IF NOT EXISTS whatsapp_messages_created_at_idx ON whatsapp_messages(created_at DESC);

-- 4. ai_extractions table
CREATE TABLE IF NOT EXISTS ai_extractions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_id uuid REFERENCES evidences(id) ON DELETE CASCADE,
  service_id uuid REFERENCES services(id) ON DELETE CASCADE,
  extracted_text text,
  summary text,
  unit_detected text,
  route_detected text,
  date_detected text,
  observations text,
  confidence numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ai_extractions ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON ai_extractions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_extractions TO service_role;

DROP POLICY IF EXISTS "shared_select_ai_extractions" ON ai_extractions;
CREATE POLICY "shared_select_ai_extractions"
ON ai_extractions FOR SELECT
TO authenticated USING (true);

CREATE INDEX IF NOT EXISTS ai_extractions_evidence_id_idx ON ai_extractions(evidence_id);
CREATE INDEX IF NOT EXISTS ai_extractions_service_id_idx ON ai_extractions(service_id);
