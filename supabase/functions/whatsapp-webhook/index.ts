import { createClient } from "npm:@supabase/supabase-js@2.49.1";

// Meta calls this function server-to-server, so no CORS headers are needed
// and none are granted. verify_jwt is off (Meta has no Supabase JWT); the
// authenticity check is Meta's X-Hub-Signature-256 HMAC over the raw body,
// verified below before anything is parsed or stored. If the required
// secrets are missing the function fails closed (503) instead of accepting
// unauthenticated traffic.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const VERIFY_TOKEN = Deno.env.get("WHATSAPP_VERIFY_TOKEN") ?? "";
const APP_SECRET = Deno.env.get("WHATSAPP_APP_SECRET") ?? "";

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

async function isValidMetaSignature(rawBody: string, header: string | null): Promise<boolean> {
  if (!APP_SECRET || !header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(APP_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const expected = [...new Uint8Array(mac)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return timingSafeEqual(expected, header.slice("sha256=".length).toLowerCase());
}

Deno.serve(async (req: Request) => {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !VERIFY_TOKEN || !APP_SECRET) {
    console.error("whatsapp-webhook: missing required secrets, refusing traffic");
    return new Response(JSON.stringify({ error: "Webhook not configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const url = new URL(req.url);

    // Meta webhook verification handshake (GET)
    if (req.method === "GET") {
      const mode = url.searchParams.get("hub.mode");
      const token = url.searchParams.get("hub.verify_token") ?? "";
      const challenge = url.searchParams.get("hub.challenge") ?? "";
      if (mode === "subscribe" && timingSafeEqual(token, VERIFY_TOKEN)) {
        return new Response(challenge, {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        });
      }
      return new Response("Forbidden", { status: 403 });
    }

    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Verify Meta's signature over the RAW body before parsing anything.
    const rawBody = await req.text();
    const signatureOk = await isValidMetaSignature(
      rawBody,
      req.headers.get("x-hub-signature-256"),
    );
    if (!signatureOk) {
      return new Response(JSON.stringify({ error: "Invalid signature" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const payload = JSON.parse(rawBody);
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
            mediaMimeType = msg.image.mime_type ?? "image/jpeg";
            body = msg.image.caption ?? null;
          } else if (msgType === "document" && msg.document) {
            mediaId = msg.document.id ?? null;
            mediaMimeType = msg.document.mime_type ?? "application/pdf";
            body = msg.document.caption ?? null;
          } else if (msgType === "audio" && msg.audio) {
            mediaId = msg.audio.id ?? null;
            mediaMimeType = msg.audio.mime_type ?? "audio/ogg";
          }

          // Match a service by unit mentioned in the body, only when the
          // match is unambiguous (exactly one service with that unit).
          let serviceId: string | null = null;
          if (body) {
            const unitMatch = body.match(/\b([A-Z]{2,}-?\d{3,4})\b/i);
            if (unitMatch) {
              const { data: matches } = await supabase
                .from("services")
                .select("id")
                .ilike("unit", `%${unitMatch[1]}%`)
                .limit(2);
              if (matches?.length === 1) serviceId = matches[0].id;
            }
          }

          // external_message_id is unique: Meta retries are ignored instead
          // of inserting duplicates.
          // Validate the sender against registered operator phones.
          const { data: operator } = await supabase.rpc(
            "validate_operator_phone",
            { p_phone: senderPhone },
          );
          const knownOperator = Array.isArray(operator) && operator.length > 0;

          const { data: inserted, error: insertError } = await supabase
            .from("whatsapp_messages")
            .upsert(
              {
                direction: "inbound",
                from_phone: senderPhone,
                to_phone: fromPhone,
                body,
                media_url: mediaId,
                media_mime_type: mediaMimeType,
                service_id: serviceId,
                external_message_id: msg.id ?? null,
                ai_handled: false,
                needs_human: !serviceId || !knownOperator,
              },
              { onConflict: "external_message_id", ignoreDuplicates: true },
            )
            .select("id");
          if (insertError) {
            console.error("whatsapp-webhook: insert failed", insertError.code);
          }

          const messageId = inserted?.[0]?.id ?? null;
          if (messageId && serviceId) {
            // Seal the message into the custody chain (hash of its content).
            const digest = await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(
                JSON.stringify({ id: msg.id, from: senderPhone, body, mediaId }),
              ),
            );
            const contentHash = [...new Uint8Array(digest)]
              .map((b) => b.toString(16).padStart(2, "0"))
              .join("");
            await supabase.rpc("seal_content", {
              p_service_id: serviceId,
              p_kind: "message",
              p_content_sha256: contentHash,
              p_evidence_id: null,
              p_whatsapp_message_id: messageId,
              p_payload: { type: msgType, known_operator: knownOperator },
            });
          }
          if (messageId && mediaId) {
            // Media (POD, ticket, voice note) goes to the extraction queue.
            await supabase.from("extraction_jobs").insert({
              whatsapp_message_id: messageId,
              service_id: serviceId,
              status: "pending",
            });
          }
        }

        // Stamp last_message_at only on the config row for the number that
        // received the message (digits compared, format-insensitive).
        if (messages.length && fromPhone) {
          const digits = String(fromPhone).replace(/\D/g, "");
          if (digits) {
            const { data: configs } = await supabase
              .from("whatsapp_config")
              .select("id, phone_number");
            const target = (configs ?? []).find(
              (c) => String(c.phone_number ?? "").replace(/\D/g, "").endsWith(digits),
            );
            if (target) {
              await supabase
                .from("whatsapp_config")
                .update({ last_message_at: new Date().toISOString() })
                .eq("id", target.id);
            }
          }
        }
      }
    }

    return new Response(JSON.stringify({ status: "ok" }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("whatsapp-webhook: unexpected error", err);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
