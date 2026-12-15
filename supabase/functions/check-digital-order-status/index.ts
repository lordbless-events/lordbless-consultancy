import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const returnSalt = Deno.env.get("DIGITAL_PURCHASE_RETURN_SALT");
const origins = new Set([
  "https://lordblessconsultancy.com", "http://127.0.0.1:5500", "http://localhost:5500",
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
  const salt = Deno.env.get("DIGITAL_RATE_LIMIT_SALT") || serviceKey;
  if (!salt) throw new Error("Digital purchase status rate limiting is not configured.");
  const ip = (request.headers.get("x-forwarded-for") || request.headers.get("cf-connecting-ip") || "unknown").split(",")[0].trim();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`)));
  const hash = Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
  const { data, error } = await service.rpc("consume_digital_product_rate_limit", { p_client_hash: hash, p_endpoint: "status", p_limit: 12 });
  if (error) throw error;
  return data === true;
}

async function digestToken(token: string) {
  const bytes = new TextEncoder().encode(`${returnSalt}:${token}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." }, origin);
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  if (!url || !serviceKey) return reply(503, { error: "Payment status is temporarily unavailable." }, origin);

  try {
    const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    if (!await rateAllowed(service, request)) return reply(429, { error: "Please wait before checking payment status again." }, origin);
    const body = await request.json();
    const reference = String(body?.reference || "").trim();
    const returnToken = String(body?.return_token || "");
    if (!/^LBCPAY-[0-9a-f]{32}$/i.test(reference)) return reply(400, { error: "Enter a valid payment reference." }, origin);
    if (returnToken && (!/^[0-9a-f]{64}$/i.test(returnToken) || !returnSalt || returnSalt.length < 32)) {
      return reply(401, { error: "This purchase return session is unavailable. Use Retrieve My Purchase." }, origin);
    }

    const { data: attempt, error: attemptError } = await service.from("digital_product_payment_attempts")
      .select("order_id,status,environment,currency,amount_minor")
      .eq("provider_reference", reference).maybeSingle();
    if (attemptError) throw attemptError;
    if (!attempt) return reply(200, { state: "not_found" }, origin);

    const { data: order, error: orderError } = await service.from("digital_product_orders")
      .select("id,order_reference,customer_name,customer_email,status,environment,total,currency,paid_at")
      .eq("id", attempt.order_id).maybeSingle();
    if (orderError) throw orderError;
    if (!order) throw new Error("Payment order association is missing.");

    if (attempt.status === "success" && order.status === "paid" && attempt.environment === order.environment) {
      const { data: receipt, error: receiptError } = await service.from("digital_product_receipts")
        .select("receipt_number,issued_at,amount_paid,currency,payment_reference,environment,payment_method,snapshot")
        .eq("order_id", attempt.order_id).maybeSingle();
      if (receiptError) throw receiptError;
      const amountMatches = Number(attempt.amount_minor) === Math.round(Number(order.total) * 100)
        && attempt.currency === order.currency && receipt?.currency === attempt.currency
        && Number(receipt?.amount_paid) === Number(order.total) && receipt?.payment_reference === reference;
      if (!receipt || !amountMatches) throw new Error("Verified order, payment and receipt amounts do not match.");
      if (!returnToken) return reply(200, { state: "verified", environment: order.environment, receipt_available: true }, origin);

      const { data: checkout, error: checkoutError } = await service.from("digital_product_guest_checkouts")
        .select("return_token_hash,created_at").eq("order_id", order.id).maybeSingle();
      if (checkoutError) throw checkoutError;
      const suppliedHash = await digestToken(returnToken);
      if (!checkout || checkout.return_token_hash !== suppliedHash) {
        return reply(401, { error: "This purchase return session is invalid. Use Retrieve My Purchase." }, origin);
      }
      const checkoutAge = Date.now() - new Date(checkout.created_at).getTime();
      if (!Number.isFinite(checkoutAge) || checkoutAge < 0 || checkoutAge > 24 * 60 * 60 * 1000) {
        return reply(401, { error: "This purchase return session has expired. Use Retrieve My Purchase to verify your purchase and recover its files." }, origin);
      }

      const { data: items, error: itemsError } = await service.from("digital_product_order_items")
        .select("id,product_id,product_slug,product_name,quantity,unit_price,discount,line_total,currency,protected_storage_path,protected_display_name")
        .eq("order_id", order.id).order("product_name");
      if (itemsError) throw itemsError;
      if (!items?.length) throw new Error("The paid order has no recorded items.");
      let allReady = true;
      const products = [];
      for (const item of items) {
        const row: any = { name: item.product_name, slug: item.product_slug, quantity: item.quantity, currency: item.currency, unit_price: item.unit_price, line_total: item.line_total, files: [] };
        const { data: entitlement, error: entitlementError } = await service.from("digital_product_entitlements")
          .select("id,status").eq("order_item_id", item.id).eq("status", "active").maybeSingle();
        if (entitlementError) throw entitlementError;
        const { data: product, error: productError } = await service.from("digital_products")
          .select("is_test_product,format").eq("id", item.product_id).maybeSingle();
        if (productError) throw productError;
        const environmentAllowed = product && (order.environment === "live"
          ? product.is_test_product === false : order.environment === "test" && product.is_test_product === true);
        if (!entitlement || !environmentAllowed || !item.protected_storage_path) {
          allReady = false;
          products.push(row);
          continue;
        }
        row.format = product.format || null;
        try {
          const { data: signed, error: signError } = await service.storage.from("lbc-digital-products")
            .createSignedUrl(item.protected_storage_path, 300, { download: item.protected_display_name || true });
          if (signError) throw signError;
          row.files.push({ name: item.protected_display_name || item.product_name, url: signed.signedUrl, expires_in_seconds: 300 });
        } catch (error) {
          allReady = false;
          console.error("Paid digital product download link could not be prepared", { order_id: order.id, order_item_id: item.id, error: (error as Error)?.message });
        }
        products.push(row);
      }
      return reply(200, {
        state: "verified", environment: order.environment, access_ready: allReady,
        order: { order_reference: order.order_reference, customer_name: order.customer_name, customer_email: order.customer_email, total: order.total, currency: order.currency, paid_at: order.paid_at },
        receipt, products,
      }, origin);
    }
    if (["failed", "reversed", "refunded"].includes(attempt.status) || ["failed", "cancelled"].includes(order.status)) {
      return reply(200, { state: "unsuccessful", environment: order.environment }, origin);
    }
    return reply(200, { state: "pending", environment: order.environment }, origin);
  } catch (error) {
    console.error("Digital payment status check failed", (error as Error)?.message || error);
    return reply(500, { error: "Payment status could not be checked. Please try again or contact support." }, origin);
  }
});
