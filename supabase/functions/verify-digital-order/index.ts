import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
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
    p_client_hash: hash, p_endpoint: "recovery", p_limit: 10,
  });
  if (error) throw error;
  return data === true;
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  if (!url || !serviceKey || !recoverySalt) return reply(503, { error: "Purchase recovery is not configured." }, origin);

  try {
    const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    if (!await rateAllowed(service, request)) return reply(429, { error: "Too many recovery attempts. Please wait before trying again." }, origin);
    const body = await request.json();
    const reference = String(body?.reference || "").trim();
    const email = String(body?.email || "").trim().toLowerCase();
    const code = String(body?.code || "").trim();
    if (!/^LBCPAY-[0-9a-f]{32}$/i.test(reference) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
      return reply(400, { error: "Enter the payment reference, purchaser email and six-digit emailed code." }, origin);
    }

    const { data: orderId, error: consumeError } = await service.rpc("consume_digital_order_recovery_code", {
      p_reference: reference,
      p_email: email,
      p_code_hash: await hashCode(reference, email, code),
    });
    if (consumeError) throw consumeError;
    if (!orderId) return reply(401, { error: "The recovery code is invalid, expired or already used. Request a new code." }, origin);

    const { data: order, error: orderError } = await service.from("digital_product_orders")
      .select("id,order_reference,customer_name,customer_email,status,environment,paid_at")
      .eq("id", orderId).eq("status", "paid").ilike("customer_email", email).single();
    if (orderError) throw orderError;
    const { data: receipt, error: receiptError } = await service.from("digital_product_receipts")
      .select("receipt_number,issued_at,amount_paid,currency,payment_reference,snapshot,environment,payment_method")
      .eq("order_id", order.id).single();
    if (receiptError) throw receiptError;
    const { data: items, error: itemsError } = await service.from("digital_product_order_items")
      .select("id,product_id,product_slug,product_name,quantity,protected_storage_path,protected_display_name")
      .eq("order_id", order.id);
    if (itemsError) throw itemsError;

    const { error: codeEventError } = await service.from("digital_product_delivery_events").insert({
      order_id: order.id,
      event_type: "recovery_code_verified",
      source: "recovery",
      details: { environment: order.environment },
    });
    if (codeEventError) console.error("Recovery-code verification activity could not be recorded", codeEventError.message);

    const { error: recoveryEventError } = await service.from("digital_product_delivery_events").insert({
      order_id: order.id,
      event_type: "purchase_access_recovered",
      source: "recovery",
      details: { environment: order.environment, receipt_number: receipt.receipt_number },
    });
    if (recoveryEventError) console.error("Purchase recovery activity could not be recorded", recoveryEventError.message);

    // A test receipt may recover only a designated test product protected file.
    // Live products are excluded from test orders even if an entitlement row exists.
    const delivered = [];
    for (const item of items || []) {
      const { data: entitlement, error: entitlementError } = await service.from("digital_product_entitlements")
        .select("id,status").eq("order_item_id", item.id).eq("status", "active").maybeSingle();
      if (entitlementError) throw entitlementError;
      if (!entitlement || !item.protected_storage_path) continue;
      const { data: product, error: productError } = await service.from("digital_products")
        .select("is_test_product,format").eq("id", item.product_id).single();
      if (productError) throw productError;
      const allowedProduct = order.environment === "live" ? product.is_test_product === false :
        order.environment === "test" && product.is_test_product === true;
      if (!allowedProduct) continue;
      const { data: signed, error: signError } = await service.storage.from("lbc-digital-products")
        .createSignedUrl(item.protected_storage_path, 300, { download: item.protected_display_name || true });
      if (signError) throw signError;
      const { error: eventError } = await service.from("digital_product_delivery_events").insert({
        order_id: order.id, order_item_id: item.id, event_type: "download_link_issued", source: "recovery",
        details: { link_lifetime_seconds: 300, environment: order.environment, test_only: order.environment === "test" },
      });
      if (eventError) throw eventError;
      const { data: fileAsset } = await service.from("digital_product_assets").select("file_size_bytes,mime_type").eq("storage_path", item.protected_storage_path).eq("asset_type", "protected_file").maybeSingle();
      const { data: coverAsset } = await service.from("digital_product_assets").select("storage_path").eq("product_id", item.product_id).eq("asset_type", "cover").order("sort_order").limit(1).maybeSingle();
      let coverUrl: string | null = null;
      if (coverAsset?.storage_path) { const { data: cover, error: coverError } = await service.storage.from("lbc-digital-previews").createSignedUrl(coverAsset.storage_path, 300); if (!coverError) coverUrl = cover?.signedUrl || null; }
      delivered.push({ name: item.product_name, slug: item.product_slug, quantity: item.quantity, format: product.format || null, cover_url: coverUrl, files: [{ name: item.protected_display_name, url: signed.signedUrl, expires_in_seconds: 300, file_size_bytes: fileAsset?.file_size_bytes ?? null, mime_type: fileAsset?.mime_type ?? null }] });
    }
    return reply(200, {
      status: "paid",
      environment: order.environment,
      order_reference: order.order_reference,
      customer_name: order.customer_name,
      paid_at: order.paid_at,
      receipt,
      products: delivered,
    }, origin);
  } catch (error) {
    console.error("Digital purchase recovery failed", error?.message || error);
    return reply(500, { error: "Purchase recovery could not be completed. Request a new recovery code or contact support." }, origin);
  }
});
