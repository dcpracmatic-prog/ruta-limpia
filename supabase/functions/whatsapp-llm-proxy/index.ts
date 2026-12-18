import { createClient } from "npm:@supabase/supabase-js@2.49.1";

// Authenticated extraction proxy. The caller names an evidence_id only:
// this function checks, with the caller's own JWT, that row-level security
// lets them see that evidence, then mints a short-lived signed URL itself.
// A caller-supplied file_url is never forwarded, so the endpoint cannot be
// used as an open proxy / SSRF relay against arbitrary URLs.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const LLM_ENDPOINT = Deno.env.get("RENDER_LLM_ENDPOINT") ?? "";
const LLM_API_KEY = Deno.env.get("RENDER_LLM_API_KEY") ?? "";
// Browser origin allowed to call this function, e.g. https://app.example.com.
// Unset means no CORS grant (non-browser callers are unaffected).
const ALLOWED_ORIGIN = Deno.env.get("ALLOWED_ORIGIN") ?? "";

const corsHeaders: Record<string, string> = ALLOWED_ORIGIN
  ? {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
      "Vary": "Origin",
    }
  : {};

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE_KEY) {
    console.error("whatsapp-llm-proxy: missing Supabase secrets");
    return json({ error: "Servicio no configurado." }, 503);
  }
  if (!LLM_ENDPOINT) {
    return json(
      { error: "El servicio de IA no está configurado. Falta RENDER_LLM_ENDPOINT." },
      503,
    );
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return json({ error: "Falta autenticación." }, 401);
  }

  try {
    const body = await req.json().catch(() => null) as
      | { evidence_id?: string; service_id?: string }
      | null;
    const evidenceId = body?.evidence_id ?? "";
    if (!UUID_RE.test(evidenceId)) {
      return json({ error: "Falta un evidence_id válido." }, 400);
    }

    // Caller-scoped client: RLS decides whether this user may see the
    // evidence (workspace membership). No row = no access, same answer
    // whether the evidence exists or not.
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) {
      return json({ error: "Sesión no válida." }, 401);
    }

    const { data: evidence, error: evidenceError } = await userClient
      .from("evidences")
      .select("id, service_id, file_path, mime_type")
      .eq("id", evidenceId)
      .maybeSingle();
    if (evidenceError || !evidence || !evidence.file_path) {
      return json({ error: "Evidencia no encontrada o sin archivo." }, 404);
    }
    if (body?.service_id && body.service_id !== evidence.service_id) {
      return json({ error: "La evidencia no pertenece a ese servicio." }, 400);
    }

    // Mint the file URL server-side; never trust a URL from the caller.
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: signed, error: signError } = await admin.storage
      .from("service-evidence")
      .createSignedUrl(evidence.file_path, 60 * 5);
    if (signError || !signed?.signedUrl) {
      return json({ error: "No se pudo preparar el archivo para análisis." }, 500);
    }

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (LLM_API_KEY) headers["Authorization"] = `Bearer ${LLM_API_KEY}`;

    const llmResponse = await fetch(LLM_ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify({
        file_url: signed.signedUrl,
        mime_type: evidence.mime_type ?? "",
        context:
          "Evidencia de limpieza de unidad de transporte. Extrae fecha, unidad, ruta y observaciones.",
      }),
    });

    if (!llmResponse.ok) {
      console.error("whatsapp-llm-proxy: LLM endpoint error", llmResponse.status);
      return json(
        { error: `El servicio de IA respondió con error (${llmResponse.status}).` },
        502,
      );
    }

    const extraction = await llmResponse.json() as {
      extracted_text?: string;
      summary?: string;
      unit_detected?: string;
      route_detected?: string;
      date_detected?: string;
      observations?: string;
      confidence?: number;
    };

    const { error: insertError } = await admin.from("ai_extractions").insert({
      evidence_id: evidence.id,
      service_id: evidence.service_id,
      extracted_text: extraction.extracted_text ?? null,
      summary: extraction.summary ?? null,
      unit_detected: extraction.unit_detected ?? null,
      route_detected: extraction.route_detected ?? null,
      date_detected: extraction.date_detected ?? null,
      observations: extraction.observations ?? null,
      confidence: extraction.confidence ?? 0,
    });
    if (insertError) {
      console.error("whatsapp-llm-proxy: insert failed", insertError.code);
      return json(
        { error: "La IA procesó el documento pero no se pudo guardar la extracción." },
        500,
      );
    }

    return json({ status: "ok", extraction }, 200);
  } catch (err) {
    console.error("whatsapp-llm-proxy: unexpected error", err);
    return json({ error: "Error interno." }, 500);
  }
});
