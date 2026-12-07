import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY");
const configuredEnvironment = Deno.env.get("PAYSTACK_ENVIRONMENT") || "test";
const origins = new Set(["https://lordblessconsultancy.com", "http://127.0.0.1:5500", "http://localhost:5500", ...(Deno.env.get("PORTAL_ALLOWED_ORIGINS") || "").split(",").map(v => v.trim()).filter(Boolean)]);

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
  const ip=(request.headers.get("x-forwarded-for")||request.headers.get("cf-connecting-ip")||"unknown").split(",")[0].trim();
  const salt=Deno.env.get("DIGITAL_RATE_LIMIT_SALT")||serviceKey||"";
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(`${salt}:${ip}`)));
  const hash=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
  const {data,error}=await service.rpc("consume_digital_product_rate_limit",{p_client_hash:hash,p_endpoint:"checkout",p_limit:5});
  if(error)throw error;
  return data===true;
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  if (!url || !anonKey || !serviceKey || !paystackKey || !paystackKey.startsWith("sk_test_") || configuredEnvironment !== "test") {
    return reply(503, { error: "Controlled test checkout is unavailable. Live checkout has not been activated." }, origin);
  }
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return reply(401, { error: "An authorised Digital Products staff session is required for test checkout." }, origin);
  try {
    const body = await request.json();
    const productId = String(body?.test_product_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(productId) || body?.test_mode !== true) {
      return reply(403, { error: "Only an explicitly selected test product can use the staff-only test checkout." }, origin);
    }
    const user = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false }, global: { headers: { Authorization: authorization } } });
    const { data: userData, error: userError } = await user.auth.getUser(authorization.slice(7));
    if (userError || !userData.user) return reply(401, { error: "Staff session is invalid." }, origin);
    const { data: permitted, error: permissionError } = await user.rpc("can_manage_digital_products");
    if (permissionError) throw permissionError;
    if (permitted !== true) return reply(403, { error: "Digital product management permission is required." }, origin);

    const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    if (!await rateAllowed(service, request)) return reply(429, { error: "Too many checkout attempts. Please wait a minute and try again." }, origin);
    const { data: settings, error: settingsError } = await user.from("digital_product_settings")
      .select("gateway_environment").eq("id", true).single();
    if (settingsError) throw settingsError;
    if (settings.gateway_environment !== "test") return reply(503, { error: "The Digital Products gateway is not in test mode." }, origin);

    const customerName = String(userData.user.user_metadata?.full_name || userData.user.email || "LORDBLESS Test Operator").slice(0, 160);
    const customerEmail = String(userData.user.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) return reply(400, { error: "The signed-in staff account needs a valid email address for the test receipt." }, origin);
    const { data: order, error: orderError } = await user.rpc("create_digital_product_test_order", {
      p_product_id: productId, p_customer_name: customerName, p_customer_email: customerEmail,
    });
    if (orderError) throw orderError;

    const returnUrl = new URL(Deno.env.get("DIGITAL_STORE_RETURN_URL") || "https://lordblessconsultancy.com/digital-products.html");
    if (!origins.has(returnUrl.origin)) throw new Error("Configured store return URL is not allowed.");
    returnUrl.searchParams.set("reference", order.payment_reference);
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${paystackKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email: customerEmail, amount: order.amount_minor, currency: order.currency,
        reference: order.payment_reference, callback_url: returnUrl.toString(),
        metadata: { order_reference: order.order_reference, test_only: true, product_id: productId } }),
    });
    const provider = await response.json();
    if (!response.ok || provider.status !== true || !provider.data?.authorization_url) {
      await service.from("digital_product_payment_attempts").update({ status: "failed", provider_payload: { message: provider.message || "Paystack initialization failed" } }).eq("provider_reference", order.payment_reference);
      return reply(502, { error: provider.message || "Paystack could not initialize the test checkout." }, origin);
    }
    const { error: updateError } = await service.from("digital_product_payment_attempts")
      .update({ status: "pending", provider_payload: { access_code: provider.data.access_code } })
      .eq("provider_reference", order.payment_reference);
    if (updateError) throw updateError;
    return reply(200, { authorization_url: provider.data.authorization_url, order_reference: order.order_reference, test_only: true }, origin);
  } catch (error) {
    console.error("Digital test order initialization failed", error?.message || error);
    return reply(400, { error: error?.message || "Controlled test checkout could not be initialized." }, origin);
  }
});
