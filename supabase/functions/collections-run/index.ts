import { createClient } from "npm:@supabase/supabase-js@2.49.1";

// Cobranza autónoma: genera avisos para facturas vencidas (run_collections).
// Protegida por secreto de cron; los avisos quedan en cola hasta que exista
// plantilla aprobada de Meta y número publicado para enviarlos.
// Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
  }
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { data, error } = await admin.rpc("run_collections", {});
  if (error) {
    return new Response(JSON.stringify({ error: "Collections failed" }), { status: 500 });
  }
  return new Response(JSON.stringify({ notices_created: data }), {
    headers: { "Content-Type": "application/json" },
  });
});
