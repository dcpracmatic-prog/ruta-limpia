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

const VERIFY_TOKEN = Deno.env.get("WHATSAPP_VERIFY_TOKEN") ?? "ruta-limpia-verify";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);

    // Meta webhook verification handshake
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && token === VERIFY_TOKEN) {
      return new Response(challenge ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    if (mode === "subscribe") {
      return new Response("Forbidden", { status: 403, headers: corsHeaders });
    }

    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const payload = await req.json();
    const entries = payload?.entry ?? [];

    for (const entry of entries) {
      const changes = entry?.changes ?? [];
      for (const change of changes) {
        const messages = change?.value?.messages ?? [];
        const metadata = change?.value?.metadata ?? {};
        const fromPhone = metadata.display_phone_number ?? "";

        for (const msg of messages) {
          const senderPhone = msg.from ?? "";
          const msgType = msg.type ?? "text";
          let body: string | null = null;
          let mediaId: string | null = null;
          let mediaMimeType: string | null = null;

          if (msgType === "text" && msg.text?.body) {
            body = msg.text.body;
          } else if (msgType === "image" && msg.image) {
            mediaId = msg.image.id ?? null;
            mediaMimeType = "image/jpeg";
            body = msg.image.caption ?? null;
          } else if (msgType === "document" && msg.document) {
            mediaId = msg.document.id ?? null;
            mediaMimeType = msg.document.mime_type ?? "application/pdf";
            body = msg.document.caption ?? null;
          } else if (msgType === "audio" && msg.audio) {
            mediaId = msg.audio.id ?? null;
            mediaMimeType = "audio/ogg";
          }

          // Try to match a service by unit number mentioned in the message body
          let serviceId: string | null = null;
          if (body) {
            const unitMatch = body.match(/\b([A-Z]{2}-?\d{3,4})\b/i);
            if (unitMatch) {
              const { data: svc } = await supabase
                .from("services")
                .select("id")
                .ilike("unit", `%${unitMatch[1]}%`)
                .limit(1)
                .maybeSingle();
              if (svc) serviceId = svc.id;
            }
          }

          await supabase.from("whatsapp_messages").insert({
            direction: "inbound",
            from_phone: senderPhone,
            to_phone: fromPhone,
            body,
            media_url: mediaId,
            media_mime_type: mediaMimeType,
            service_id: serviceId,
            ai_handled: false,
            needs_human: !serviceId,
          });

          // Update last_message_at on whatsapp_config
          await supabase
            .from("whatsapp_config")
            .update({ last_message_at: new Date().toISOString() })
            .neq("id", "00000000-0000-0000-0000-000000000000");
        }
      }
    }

    return new Response(JSON.stringify({ status: "ok" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
