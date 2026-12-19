import { createClient } from "npm:@supabase/supabase-js@2.49.1";

// Trabajador de extracción IA: toma trabajos pendientes (POD, tickets,
// notas de voz) y los manda al endpoint LLM configurado
// (RENDER_LLM_ENDPOINT, p. ej. Gemma/Ollama propio o servicio externo).
// Sin endpoint configurado marca pending_config: no finge extracción.
// Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const LLM_ENDPOINT = Deno.env.get("RENDER_LLM_ENDPOINT") ?? "";
const LLM_API_KEY = Deno.env.get("RENDER_LLM_API_KEY") ?? "";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
  }
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { data: jobs } = await admin
    .from("extraction_jobs")
    .select("id, whatsapp_message_id, evidence_id, service_id, attempts")
    .eq("status", "pending")
    .order("created_at")
    .limit(10);

  let done = 0;
  let pendingConfig = 0;
  let failed = 0;
  for (const job of jobs ?? []) {
    if (!LLM_ENDPOINT) {
      await admin.from("extraction_jobs")
        .update({ status: "pending_config", last_error: "RENDER_LLM_ENDPOINT no configurado" })
        .eq("id", job.id);
      pendingConfig++;
      continue;
    }
    try {
      const { data: msg } = job.whatsapp_message_id
        ? await admin.from("whatsapp_messages")
            .select("body, media_url, media_mime_type")
            .eq("id", job.whatsapp_message_id).single()
        : { data: null };
      const res = await fetch(LLM_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(LLM_API_KEY ? { Authorization: `Bearer ${LLM_API_KEY}` } : {}),
        },
        body: JSON.stringify({
          task: "extract_logistics_document",
          text: msg?.body ?? null,
          media_id: msg?.media_url ?? null,
          media_mime_type: msg?.media_mime_type ?? null,
          evidence_id: job.evidence_id,
          schema: {
            document_type: "pod|ticket|transfer|other",
            amount: "number|null",
            currency: "MXN",
            receiver: "string|null",
            date_detected: "string|null",
            unit_detected: "string|null",
            summary: "string",
            confidence: "0..1",
          },
        }),
      });
      if (!res.ok) throw new Error(`LLM ${res.status}`);
      const out = await res.json();
      await admin.from("ai_extractions").insert({
        evidence_id: job.evidence_id,
        service_id: job.service_id,
        document_type: out.document_type ?? "other",
        amount: out.amount ?? null,
        currency: out.currency ?? "MXN",
        receiver: out.receiver ?? null,
        date_detected: out.date_detected ?? null,
        unit_detected: out.unit_detected ?? null,
        summary: out.summary ?? null,
        confidence: out.confidence ?? 0,
        extracted: out,
        model: out.model ?? "endpoint",
        status: "pending",
      });
      await admin.from("extraction_jobs")
        .update({ status: "done", attempts: job.attempts + 1 })
        .eq("id", job.id);
      done++;
    } catch (err) {
      await admin.from("extraction_jobs")
        .update({
          status: job.attempts + 1 >= 3 ? "failed" : "pending",
          attempts: job.attempts + 1,
          last_error: String(err).slice(0, 200),
        })
        .eq("id", job.id);
      failed++;
    }
  }
  return new Response(
    JSON.stringify({ processed: (jobs ?? []).length, done, pending_config: pendingConfig, failed }),
    { headers: { "Content-Type": "application/json" } },
  );
});
