import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderDigitalEmail } from "../_shared/digitalEmail.ts";

const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const resendKey = Deno.env.get("RESEND_API_KEY");
const emailFrom = Deno.env.get("LORDBLESS_EMAIL_FROM");
const origins = new Set(["https://lordblessconsultancy.com", "http://127.0.0.1:5500", "http://localhost:5500", ...(Deno.env.get("PORTAL_ALLOWED_ORIGINS") || "").split(",").map(v => v.trim()).filter(Boolean)]);
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function reply(status: number, body: unknown, origin?: string) {
  const headers = new Headers({ "Content-Type": "application/json", "Vary": "Origin" });
  if (origin && origins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, x-client-info, apikey, content-type");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  if (!url || !anonKey || !serviceKey || !resendKey || !emailFrom) return reply(503, { error: "Secure delivery email is not configured. Set RESEND_API_KEY and LORDBLESS_EMAIL_FROM before sending." }, origin);
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return reply(401, { error: "An authorised administrator session is required." }, origin);
  let startedDeliveryId = "";
  let providerSent = false;
  let actorId: string | null = null;
  const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  try {
    const body = await request.json();
    const deliveryId = String(body?.delivery_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(deliveryId)) return reply(400, { error: "A valid prepared delivery is required." }, origin);
    const user = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false }, global: { headers: { Authorization: authorization } } });
    const { data: authData, error: authError } = await user.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return reply(401, { error: "Administrator session is invalid." }, origin);
    actorId = authData.user.id;
    const { data: delivery, error } = await user.rpc("begin_digital_product_delivery_send", { p_delivery_id: deliveryId });
    if (error) throw error;
    startedDeliveryId = deliveryId;
    let deliveryUrl = delivery.delivery_url;
    if (delivery.delivery_type === "protected_file") {
      const { data, error: storageError } = await service.storage.from("lbc-digital-products").createSignedUrl(delivery.storage_path, 86400, { download: delivery.display_name });
      if (storageError || !data?.signedUrl) throw storageError || new Error("A secure temporary download link could not be created.");
      deliveryUrl = data.signedUrl;
    }
    const expiresNote = delivery.delivery_type === "protected_file" ? " This secure link expires after 24 hours. Contact support if it needs renewal." : "";
    const email = renderDigitalEmail({ preheader: "Your requested digital product delivery is ready.", heading: "Your digital delivery", name: delivery.customer_name, bodyHtml: `<p>Your requested delivery for <strong>${esc(delivery.request_reference)}</strong> is ready.</p><p><strong>${esc(delivery.display_name)}</strong></p><p>${esc(delivery.access_instructions).replaceAll("\n", "<br>")}</p>${delivery.delivery_type === "protected_file" ? "<p>This secure link expires after 24 hours. Contact support if it needs renewal.</p>" : ""}`, textBody: `Your requested delivery ${delivery.display_name} is ready. ${delivery.access_instructions}${expiresNote}`, actionUrl: deliveryUrl, actionLabel: "Open secure delivery" });
    const sent = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: emailFrom, to: [delivery.customer_email], subject: `Your digital delivery · ${delivery.request_reference}`, html: email.html, text: email.text }) });
    if (!sent.ok) {
      const { error: completionError } = await service.rpc("complete_digital_product_delivery_send", { p_delivery_id: deliveryId, p_sent: false, p_actor_id: actorId }); if (completionError) throw completionError; startedDeliveryId = "";
      console.error("Digital delivery email failed", sent.status);
      return reply(502, { error: "Delivery email could not be sent. The delivery remains available for retry." }, origin);
    }
    providerSent = true;
    const { error: completionError } = await service.rpc("complete_digital_product_delivery_send", { p_delivery_id: deliveryId, p_sent: true, p_actor_id: actorId });
    if (completionError) throw completionError;
    startedDeliveryId = "";
    return reply(200, { sent: true, request_reference: delivery.request_reference }, origin);
  } catch (error) {
    if (startedDeliveryId && !providerSent) {
      try { await service.rpc("complete_digital_product_delivery_send", { p_delivery_id: startedDeliveryId, p_sent: false, p_actor_id: actorId }); } catch { /* Leave a recoverable sending record if completion cannot be recorded. */ }
    }
    console.error("Digital delivery failed", error?.message || error);
    return reply(400, { error: error?.message || "Delivery could not be sent." }, origin);
  }
});
