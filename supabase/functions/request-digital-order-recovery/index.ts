import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderDigitalEmail } from "../_shared/digitalEmail.ts";

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const resendKey = Deno.env.get("RESEND_API_KEY");
const emailFrom = Deno.env.get("LORDBLESS_EMAIL_FROM");
const recoverySalt = Deno.env.get("DIGITAL_RECOVERY_CODE_SALT");
const origins = new Set([
  "https://lordblessconsultancy.com",
  "http://127.0.0.1:5500",
  "http://localhost:5500",
  ...(Deno.env.get("PORTAL_ALLOWED_ORIGINS") || "").split(",").map(value => value.trim()).filter(Boolean),
]);

function reply(status: number, body: unknown, origin?: string) {
  const headers = new Headers({ "Content-Type": "application/json", "Vary": "Origin" });
  if (origin && origins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, x-client-info, apikey, content-type");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character] || character));

async function hashCode(reference: string, email: string, code: string) {
  const bytes = new TextEncoder().encode(`${recoverySalt}:${reference}:${email}:${code}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
}

async function rateAllowed(service: any, request: Request) {
  const ip = (request.headers.get("x-forwarded-for") || request.headers.get("cf-connecting-ip") || "unknown").split(",")[0].trim();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${recoverySalt}:${ip}`)));
  const hash = Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
  const { data, error } = await service.rpc("consume_digital_product_rate_limit", {
    p_client_hash: hash, p_endpoint: "recovery", p_limit: 4,
  });
  if (error) throw error;
  return data === true;
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  const missingConfiguration = [
    !url && "SUPABASE_URL",
    !serviceKey && "SUPABASE_SERVICE_ROLE_KEY",
    !resendKey && "RESEND_API_KEY",
    !emailFrom && "LORDBLESS_EMAIL_FROM",
    !recoverySalt && "DIGITAL_RECOVERY_CODE_SALT",
  ].filter(Boolean);
  if (missingConfiguration.length) {
    console.error("Digital purchase recovery is missing server configuration", missingConfiguration);
    return reply(503, { error: "Purchase recovery email is not configured." }, origin);
  }

  try {
    const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    if (!await rateAllowed(service, request)) return reply(429, { error: "Please wait before requesting another recovery code." }, origin);
    const body = await request.json();
    const reference = String(body?.reference || "").trim();
    const email = String(body?.email || "").trim().toLowerCase();
    if (!/^LBCPAY-[0-9a-f]{32}$/i.test(reference) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return reply(400, { error: "Enter a valid payment reference and purchaser email." }, origin);
    }

    const { data: attempt, error: attemptError } = await service
      .from("digital_product_payment_attempts")
      .select("id,order_id,status,environment")
      .eq("provider_reference", reference)
      .maybeSingle();
    if (attemptError) throw attemptError;
    let order: any = null;
    if (attempt) {
      const { data, error } = await service.from("digital_product_orders")
        .select("id,order_reference,customer_name,customer_email,status")
        .eq("id", attempt.order_id).ilike("customer_email", email).maybeSingle();
      if (error) throw error;
      order = data;
    }

    // Same outward response for unknown, unpaid and paid purchases prevents
    // purchase-record enumeration. Codes are sent only for completed payments.
    if (attempt?.status === "success" && order?.status === "paid" && order.customer_email.toLowerCase() === email) {
      const bytes = new Uint32Array(1);
      crypto.getRandomValues(bytes);
      const code = String(100000 + (bytes[0] % 900000));
      const { error: saveError } = await service.from("digital_product_recovery_codes").upsert({
        payment_attempt_id: attempt.id,
        order_id: order.id,
        provider_reference: reference,
        customer_email: email,
        code_hash: await hashCode(reference, email, code),
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        attempts: 0,
        consumed_at: null,
      }, { onConflict: "payment_attempt_id" });
      if (saveError) throw saveError;
      const email = renderDigitalEmail({ preheader: "Your one-time digital purchase recovery code.", heading: "Secure purchase recovery", name: order.customer_name, security: true, bodyHtml: `<p>Your one-time purchase recovery code is:</p><p style="font-size:30px;font-weight:bold;letter-spacing:7px;color:#004d3c">${code}</p><p>It expires in 15 minutes and can be used once. If you did not request this, ignore this message.</p><p>Order reference: <strong>${escapeHtml(order.order_reference)}</strong></p>`, textBody: `Your one-time purchase recovery code is ${code}. It expires in 15 minutes and can be used once. If you did not request it, ignore this message. Order reference: ${order.order_reference}.` });
      const mail = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: emailFrom, to: [email], subject: "Your secure purchase recovery code · LORDBLESS", html: email.html, text: email.text }),
      });
      if (!mail.ok) {
        await service.from("digital_product_recovery_codes").update({ consumed_at: new Date().toISOString() }).eq("payment_attempt_id", attempt.id);
        console.error("Purchase recovery email failed", await mail.text());
      } else {
        const { error: eventError } = await service.from("digital_product_delivery_events").insert({
          order_id: order.id,
          event_type: "recovery_code_requested",
          source: "recovery",
          details: { provider_accepted: true, environment: attempt.environment },
        });
        if (eventError) console.error("Recovery-code activity could not be recorded", eventError.message);
      }
    }
    return reply(202, { message: "If a completed purchase matches those details, a recovery code will be emailed shortly." }, origin);
  } catch (error) {
    console.error("Digital purchase recovery-code request failed", error?.message || error);
    return reply(202, { message: "If a completed purchase matches those details, a recovery code will be emailed shortly." }, origin);
  }
});
