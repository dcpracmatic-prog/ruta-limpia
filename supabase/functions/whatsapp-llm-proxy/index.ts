import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
);

const LLM_ENDPOINT = Deno.env.get("RENDER_LLM_ENDPOINT") ?? "";
const LLM_API_KEY = Deno.env.get("RENDER_LLM_API_KEY") ?? "";

type ExtractionRequest = {
  evidence_id: string;
  service_id: string;
  file_url: string;
  mime_type: string;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    if (!LLM_ENDPOINT) {
      return new Response(JSON.stringify({ error: "El servicio de IA no está configurado. Falta RENDER_LLM_ENDPOINT." }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json() as ExtractionRequest;
    if (!body.evidence_id || !body.file_url) {
      return new Response(JSON.stringify({ error: "Faltan parámetros: evidence_id y file_url son obligatorios." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (LLM_API_KEY) headers["Authorization"] = `Bearer ${LLM_API_KEY}`;

    const llmResponse = await fetch(LLM_ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify({
        file_url: body.file_url,
        mime_type: body.mime_type ?? "",
        context: "Evidencia de limpieza de unidad de transporte. Extrae fecha, unidad, ruta y observaciones.",
      }),
    });

    if (!llmResponse.ok) {
      const errText = await llmResponse.text();
      return new Response(JSON.stringify({ error: `El servicio de IA respondió con error (${llmResponse.status}).`, detail: errText }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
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

    const { error: insertError } = await supabase.from("ai_extractions").insert({
      evidence_id: body.evidence_id,
      service_id: body.service_id ?? null,
      extracted_text: extraction.extracted_text ?? null,
      summary: extraction.summary ?? null,
      unit_detected: extraction.unit_detected ?? null,
      route_detected: extraction.route_detected ?? null,
      date_detected: extraction.date_detected ?? null,
      observations: extraction.observations ?? null,
      confidence: extraction.confidence ?? 0,
    });

    if (insertError) {
      return new Response(JSON.stringify({ error: "La IA procesó el documento pero no se pudo guardar la extracción." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ status: "ok", extraction }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
