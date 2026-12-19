import { createClient } from "npm:@supabase/supabase-js@2.49.1";

// Sella una evidencia: descarga el archivo de storage con el JWT del
// llamante (RLS decide si puede verlo), calcula SHA-256 de los bytes y
// registra el sello en la cadena de custodia. Autor: Arturo Salvador
// Balderas Hernández · ORCID 0009-0002-9090-8778

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BUCKET = Deno.env.get("EVIDENCE_BUCKET") ?? "service-evidence";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json(401, { error: "Missing session" });

  let evidenceId = "";
  try {
    evidenceId = String((await req.json())?.evidence_id ?? "");
  } catch {
    return json(400, { error: "Invalid JSON" });
  }
  if (!evidenceId) return json(400, { error: "evidence_id required" });

  const asUser = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: evidence, error } = await asUser
    .from("evidences")
    .select("id, service_id, file_url, evidence_type")
    .eq("id", evidenceId)
    .single();
  if (error || !evidence) return json(404, { error: "Evidence not visible" });
  if (!evidence.file_url) return json(422, { error: "Evidence has no file" });

  const path = String(evidence.file_url).replace(/^.*service-evidence\//, "");
  const { data: file, error: dlError } = await asUser.storage
    .from(BUCKET)
    .download(path);
  if (dlError || !file) return json(404, { error: "File not downloadable" });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const contentHash = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { data: sealId, error: sealError } = await admin.rpc("seal_content", {
    p_service_id: evidence.service_id,
    p_kind: "evidence",
    p_content_sha256: contentHash,
    p_evidence_id: evidence.id,
    p_whatsapp_message_id: null,
    p_payload: { evidence_type: evidence.evidence_type, bytes: bytes.length },
  });
  if (sealError) return json(500, { error: "Seal failed" });
  return json(200, { seal_id: sealId, content_sha256: contentHash, bytes: bytes.length });
});
