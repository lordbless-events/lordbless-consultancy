import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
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

async function rateAllowed(service: any, request: Request) {
  const salt = Deno.env.get("DIGITAL_RATE_LIMIT_SALT");
  if (!salt) throw new Error("Digital purchase status rate limiting is not configured.");
  const ip = (request.headers.get("x-forwarded-for") || request.headers.get("cf-connecting-ip") || "unknown").split(",")[0].trim();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`)));
  const hash = Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
  const { data, error } = await service.rpc("consume_digital_product_rate_limit", {
    p_client_hash: hash, p_endpoint: "status", p_limit: 12,
  });
  if (error) throw error;
  return data === true;
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." }, origin);
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  if (!url || !serviceKey || !Deno.env.get("DIGITAL_RATE_LIMIT_SALT")) {
    return reply(503, { error: "Payment status is temporarily unavailable." }, origin);
  }

  try {
    const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    if (!await rateAllowed(service, request)) return reply(429, { error: "Please wait before checking payment status again." }, origin);
    const body = await request.json();
    const reference = String(body?.reference || "").trim();
    if (!/^LBCPAY-[0-9a-f]{32}$/i.test(reference)) return reply(400, { error: "Enter a valid payment reference." }, origin);

    const { data: attempt, error: attemptError } = await service.from("digital_product_payment_attempts")
      .select("order_id,status,environment")
      .eq("provider_reference", reference)
      .maybeSingle();
    if (attemptError) throw attemptError;
    if (!attempt) return reply(200, { state: "not_found" }, origin);

    const { data: order, error: orderError } = await service.from("digital_product_orders")
      .select("status,environment")
      .eq("id", attempt.order_id)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order) throw new Error("Payment order association is missing.");

    if (attempt.status === "success" && order.status === "paid" && attempt.environment === order.environment) {
      const { data: receipt, error: receiptError } = await service.from("digital_product_receipts")
        .select("receipt_number")
        .eq("order_id", attempt.order_id)
        .maybeSingle();
      if (receiptError) throw receiptError;
      return reply(200, {
        state: "verified",
        environment: order.environment,
        receipt_available: Boolean(receipt?.receipt_number),
      }, origin);
    }
    if (["failed", "reversed", "refunded"].includes(attempt.status) || ["failed", "cancelled"].includes(order.status)) {
      return reply(200, { state: "unsuccessful", environment: order.environment }, origin);
    }
    return reply(200, { state: "pending", environment: order.environment }, origin);
  } catch (error) {
    console.error("Digital payment status check failed", error?.message || error);
    return reply(500, { error: "Payment status could not be checked. Please try again or contact support." }, origin);
  }
});
