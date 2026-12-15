import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY");
const configuredEnvironment = Deno.env.get("PAYSTACK_ENVIRONMENT") || "test";
const publicCheckoutEnabled = Deno.env.get("DIGITAL_PUBLIC_CHECKOUT_ENABLED") === "true";
const returnSalt = Deno.env.get("DIGITAL_PURCHASE_RETURN_SALT");
const origins = new Set([
  "https://lordblessconsultancy.com", "http://127.0.0.1:5500", "http://localhost:5500",
  ...(Deno.env.get("PORTAL_ALLOWED_ORIGINS") || "").split(",").map(v => v.trim()).filter(Boolean),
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
  const ip = (request.headers.get("x-forwarded-for") || request.headers.get("cf-connecting-ip") || "unknown").split(",")[0].trim();
  const salt = Deno.env.get("DIGITAL_RATE_LIMIT_SALT") || serviceKey || "";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`)));
  const hash = Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
  const { data, error } = await service.rpc("consume_digital_product_rate_limit", { p_client_hash: hash, p_endpoint: "checkout", p_limit: 5 });
  if (error) throw error;
  return data === true;
}

async function verifyPaystackReference(reference: string) {
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${paystackKey}` },
  });
  let result: any = null;
  try { result = await response.json(); } catch { /* Treat an unreadable provider reply as indeterminate. */ }
  return { response, result, exists: response.ok && result?.status === true && !!result?.data };
}

async function initializePaystack(service: any, order: any, email: string, origin?: string) {
  const { data: attempt, error: attemptError } = await service.from("digital_product_payment_attempts")
    .select("id,order_id,environment,amount_minor,currency,status,provider_payload")
    .eq("provider_reference", order.payment_reference).maybeSingle();
  if (attemptError) throw attemptError;
  if (!attempt) return { error: "The payment attempt could not be found." };
  const { data: orderRow, error: orderError } = await service.from("digital_product_orders")
    .select("status").eq("id", attempt.order_id).single();
  if (orderError) throw orderError;
  if (attempt.status === "success" || orderRow.status === "paid") return { already_paid: true, payment_reference: order.payment_reference };
  if (orderRow.status !== "pending") return { error: "This order is no longer available for payment." };
  if (["refunded", "reversed"].includes(attempt.status)) return { error: "This payment attempt is no longer payable." };
  if (!["initializing", "pending"].includes(attempt.status)) return { error: "This payment attempt is no longer available for checkout." };

  // Claim the existing attempt atomically. Only one request can transition
  // initializing -> pending; the claim id fences every later write.
  let claimId = crypto.randomUUID();
  let claimed = false;
  if (attempt.status === "initializing") {
    const { data: claim, error } = await service.from("digital_product_payment_attempts").update({
      status: "pending",
      provider_payload: { initialization_claim_id: claimId, initialization_claimed_at: new Date().toISOString() },
    }).eq("id", attempt.id).eq("status", "initializing").select("id").maybeSingle();
    if (error) throw error;
    claimed = !!claim;
  }

  let current = attempt;
  if (!claimed) {
    const { data, error } = await service.from("digital_product_payment_attempts")
      .select("id,order_id,environment,amount_minor,currency,status,provider_payload")
      .eq("id", attempt.id).single();
    if (error) throw error;
    current = data;
    if (current.status === "success") return { already_paid: true, payment_reference: order.payment_reference };
    if (["refunded", "reversed"].includes(current.status)) return { error: "This payment attempt is no longer payable." };
    const payload = current.provider_payload || {};
    if (current.status === "pending" && payload.authorization_url) return { authorization_url: payload.authorization_url };
    const existingClaimAt = Date.parse(payload.initialization_claimed_at || "");
    const claimAge = Date.now() - existingClaimAt;
    if (current.status !== "pending" || !payload.initialization_claim_id || !Number.isFinite(claimAge) || claimAge < 120_000) {
      return { initialization_pending: true, payment_reference: order.payment_reference };
    }
    const verified = await verifyPaystackReference(order.payment_reference);
    if (verified.exists) return { initialization_pending: true, payment_reference: order.payment_reference };
    // Only a definitive provider 404 releases a stale claim. Other failures
    // are indeterminate and must never risk a duplicate initialization.
    if (verified.response.status !== 404) return { initialization_pending: true, payment_reference: order.payment_reference };
    const { data: released, error: releaseError } = await service.from("digital_product_payment_attempts").update({
      status: "initializing", provider_payload: {},
    }).eq("id", current.id).eq("status", "pending")
      .eq("provider_payload->>initialization_claim_id", payload.initialization_claim_id)
      .select("id").maybeSingle();
    if (releaseError) throw releaseError;
    if (!released) return { initialization_pending: true, payment_reference: order.payment_reference };
    claimId = crypto.randomUUID();
    const { data: newClaim, error: claimError } = await service.from("digital_product_payment_attempts").update({
      status: "pending", provider_payload: { initialization_claim_id: claimId, initialization_claimed_at: new Date().toISOString() },
    }).eq("id", current.id).eq("status", "initializing").select("id").maybeSingle();
    if (claimError) throw claimError;
    if (!newClaim) return { initialization_pending: true, payment_reference: order.payment_reference };
    claimed = true;
  }

  const returnUrl = new URL(Deno.env.get("DIGITAL_STORE_RETURN_URL") || "https://lordblessconsultancy.com/digital-products.html");
  if (!origins.has(returnUrl.origin)) throw new Error("Configured store return URL is not allowed.");
  returnUrl.searchParams.set("reference", order.payment_reference);
  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: `Bearer ${paystackKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      email, amount: order.amount_minor, currency: order.currency,
      reference: order.payment_reference, callback_url: returnUrl.toString(),
      metadata: { order_reference: order.order_reference, test_only: order.environment === "test" },
    }),
  });
  let provider: any = null;
  try { provider = await response.json(); } catch { /* Provider response will be reconciled below. */ }
  if (!response.ok || provider.status !== true || !provider.data?.authorization_url) {
    const verified = await verifyPaystackReference(order.payment_reference);
    if (verified.exists) return { initialization_pending: true, payment_reference: order.payment_reference };
    if (verified.response.status === 404) {
      const { data: released, error } = await service.from("digital_product_payment_attempts").update({
        status: "initializing", provider_payload: {},
      }).eq("id", attempt.id).eq("status", "pending")
        .eq("provider_payload->>initialization_claim_id", claimId).select("id").maybeSingle();
      if (error) throw error;
      if (!released) {
        const { data: latest, error: latestError } = await service.from("digital_product_payment_attempts")
          .select("status").eq("id", attempt.id).single();
        if (latestError) throw latestError;
        if (latest.status === "success") return { already_paid: true, payment_reference: order.payment_reference };
      }
      return { error: provider?.message || "Paystack could not initialize checkout." };
    }
    return { initialization_pending: true, payment_reference: order.payment_reference };
  }
  const { error: updateError } = await service.from("digital_product_payment_attempts").update({
    provider_payload: { initialization_claim_id: claimId, initialized_at: new Date().toISOString(), access_code: provider.data.access_code, authorization_url: provider.data.authorization_url },
  }).eq("id", attempt.id).eq("status", "pending")
    .eq("provider_payload->>initialization_claim_id", claimId);
  if (updateError) throw updateError;
  const { data: saved, error: savedError } = await service.from("digital_product_payment_attempts")
    .select("status,provider_payload").eq("id", attempt.id).single();
  if (savedError) throw savedError;
  if (saved.status === "success") return { already_paid: true, payment_reference: order.payment_reference };
  if (saved.provider_payload?.initialization_claim_id !== claimId) {
    if (saved.provider_payload?.authorization_url) return { authorization_url: saved.provider_payload.authorization_url };
    return { initialization_pending: true, payment_reference: order.payment_reference };
  }
  return { authorization_url: provider.data.authorization_url };
}

async function initializeStaffTest(body: any, authorization: string, request: Request, service: any) {
  if (!url || !anonKey || !paystackKey?.startsWith("sk_test_") || configuredEnvironment !== "test") {
    return { status: 503, body: { error: "Controlled test checkout is unavailable. Live checkout has not been activated." } };
  }
  if (!authorization.startsWith("Bearer ")) return { status: 401, body: { error: "An authorised Digital Products staff session is required for test checkout." } };
  const productIds = Array.isArray(body?.test_product_ids) ? body.test_product_ids.map(String) : [String(body?.test_product_id || "")];
  const multi = Array.isArray(body?.test_product_ids);
  if (body?.test_mode !== true || productIds.length < (multi ? 2 : 1) || productIds.length > 20
      || new Set(productIds).size !== productIds.length || productIds.some(id => !/^[0-9a-f-]{36}$/i.test(id))) {
    return { status: 403, body: { error: "Only an explicitly selected test product can use staff-only test checkout." } };
  }
  const user = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false }, global: { headers: { Authorization: authorization } } });
  const { data: userData, error: userError } = await user.auth.getUser(authorization.slice(7));
  if (userError || !userData.user) return { status: 401, body: { error: "Staff session is invalid." } };
  const { data: permitted, error: permissionError } = await user.rpc("can_manage_digital_products");
  if (permissionError) throw permissionError;
  if (permitted !== true) return { status: 403, body: { error: "Digital product management permission is required." } };
  if (!await rateAllowed(service, request)) {
    return { status: 429, body: { error: "Too many checkout attempts. Please wait a minute and try again." } };
  }
  const { data: settings, error: settingsError } = await user.from("digital_product_settings").select("gateway_environment").eq("id", true).single();
  if (settingsError) throw settingsError;
  if (settings.gateway_environment !== "test") return { status: 503, body: { error: "The Digital Products gateway is not in test mode." } };
  const email = String(userData.user.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: 400, body: { error: "The signed-in staff account needs a valid email address for the test receipt." } };
  const name = String(userData.user.user_metadata?.full_name || email).slice(0, 160);
  const { data: order, error: orderError } = multi
    ? await user.rpc("create_digital_product_test_order_multi", { p_product_ids: productIds, p_customer_name: name, p_customer_email: email })
    : await user.rpc("create_digital_product_test_order", { p_product_id: productIds[0], p_customer_name: name, p_customer_email: email });
  if (orderError) throw orderError;
  const payment = await initializePaystack(service, { ...order, environment: "test" }, email);
  if (payment.error) return { status: 502, body: { error: payment.error } };
  return { status: payment.initialization_pending ? 202 : 200, body: { ...payment, order_reference: order.order_reference, test_only: true } };
}

async function initializePublicGuestCheckout(body: any, request: Request, service: any) {
  const origin = request.headers.get("origin") || undefined;
  if (!origin || !origins.has(origin)) return { status: 403, body: { error: "A permitted storefront origin is required." } };
  if (!publicCheckoutEnabled || configuredEnvironment !== "live" || !paystackKey?.startsWith("sk_live_")) {
    return { status: 503, body: { error: "Secure online checkout is currently unavailable. No order or payment has been initiated." } };
  }
  if (!url || !returnSalt || returnSalt.length < 32) return { status: 503, body: { error: "Secure guest checkout is not configured." } };
  const name = String(body?.name || "").trim();
  const email = String(body?.email || "").trim().toLowerCase();
  const phone = String(body?.phone || "").trim();
  const lines = body?.items;
  const checkoutKey = String(body?.checkout_key || "");
  const returnToken = String(body?.return_token || "");
  if (name.length < 2 || name.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || email.length > 254 || phone.length > 40 || body?.consent !== true
      || !Array.isArray(lines) || lines.length < 1 || lines.length > 20
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(checkoutKey)
      || !/^[0-9a-f]{64}$/i.test(returnToken)) {
    return { status: 400, body: { error: "Enter valid contact details and confirm the purchase terms." } };
  }
  const slugs = new Set<string>();
  for (const line of lines) {
    if (!line || typeof line.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(line.slug)
        || line.quantity !== 1 || !Number.isFinite(Number(line.expected_unit_price)) || Number(line.expected_unit_price) <= 0
        || slugs.has(line.slug)) {
      return { status: 400, body: { error: "The cart contains an invalid, duplicate or unavailable product selection." } };
    }
    slugs.add(line.slug);
  }
  if (!await rateAllowed(service, request)) return { status: 429, body: { error: "Too many checkout attempts. Please wait a minute and try again." } };
  const { data: settings, error: settingsError } = await service.from("digital_product_settings").select("gateway_environment").eq("id", true).single();
  if (settingsError) throw settingsError;
  if (settings.gateway_environment !== "live") return { status: 503, body: { error: "Secure online checkout is currently unavailable. No order or payment has been initiated." } };

  const hashBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${returnSalt}:${returnToken}`)));
  const returnTokenHash = Array.from(hashBytes, b => b.toString(16).padStart(2, "0")).join("");
  const { data: order, error: orderError } = await service.rpc("create_digital_product_guest_order", {
    p_name: name, p_email: email, p_phone: phone, p_lines: lines,
    p_checkout_key: checkoutKey, p_return_token_hash: returnTokenHash,
  });
  if (orderError) throw orderError;
  if (order?.price_confirmation_required) return { status: 409, body: order };
  if (Array.isArray(order?.unavailable_slugs)) return { status: 409, body: order };
  if (order?.status === "paid") return { status: 200, body: { already_paid: true, payment_reference: order.payment_reference, order_reference: order.order_reference } };
  if (order?.authorization_url) return { status: 200, body: { authorization_url: order.authorization_url, payment_reference: order.payment_reference, order_reference: order.order_reference } };
  const payment = await initializePaystack(service, { ...order, environment: "live" }, email, origin);
  if (payment.error) return { status: 502, body: { error: payment.error } };
  if (payment.already_paid) return { status: 200, body: { ...payment, order_reference: order.order_reference } };
  return { status: payment.initialization_pending ? 202 : 200, body: { ...payment, order_reference: order.order_reference, payment_reference: order.payment_reference } };
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  if (!url || !serviceKey) return reply(503, { error: "Digital checkout is not configured." }, origin);
  try {
    const body = await request.json();
    const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const result = body?.test_mode === true
      ? await initializeStaffTest(body, request.headers.get("authorization") || "", request, service)
      : await initializePublicGuestCheckout(body, request, service);
    return reply(result.status, result.body, origin);
  } catch (error) {
    console.error("Digital order initialization failed", (error as Error)?.message || error);
    return reply(400, { error: "The order could not be initialized. Check the cart and try again." }, origin);
  }
});
