import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const origins = new Set(["https://lordblessconsultancy.com", "http://127.0.0.1:5500", "http://localhost:5500", ...(Deno.env.get("PORTAL_ALLOWED_ORIGINS") || "").split(",").map(v => v.trim()).filter(Boolean)]);
function reply(status: number, body: unknown, origin?: string) {
  const headers = new Headers({ "Content-Type": "application/json", "Vary": "Origin" });
  if (origin && origins.has(origin)) { headers.set("Access-Control-Allow-Origin", origin); headers.set("Access-Control-Allow-Headers", "authorization, x-client-info, apikey, content-type"); headers.set("Access-Control-Allow-Methods", "POST, OPTIONS"); }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}
async function rateAllowed(service: any, request: Request) {
  const ip = (request.headers.get("x-forwarded-for") || request.headers.get("cf-connecting-ip") || "unknown").split(",")[0].trim();
  const salt = Deno.env.get("DIGITAL_RATE_LIMIT_SALT") || key || "";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`)));
  const hash = Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
  const { data, error } = await service.rpc("consume_digital_product_rate_limit", { p_client_hash: hash, p_endpoint: "request", p_limit: 4 });
  if (error) throw error;
  return data === true;
}
Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  if (!url || !key) return reply(503, { error: "Product request storage is not configured." }, origin);
  try {
    const service = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    if (!await rateAllowed(service, request)) return reply(429, { error: "Please wait a minute before sending another product request." }, origin);
    const body = await request.json();
    const name = String(body?.name || "").trim(); const email = String(body?.email || "").trim().toLowerCase();
    const phone = String(body?.phone || "").trim(); const type = String(body?.type || ""); const details = String(body?.specifications || "").trim();
    if (name.length < 2 || name.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || phone.length > 40 || !["personalised", "software", "other"].includes(type) || details.length < 10 || details.length > 6000) return reply(400, { error: "Enter valid contact details and at least ten characters describing the request." }, origin);
    const productSlug = String(body?.product_slug || "").trim();
    let productId: string | null = null;
    if (productSlug) {
      const { data: product, error: productError } = await service.from("digital_products")
        .select("id").eq("slug", productSlug).eq("status", "published").eq("is_test_product", false).not("published_at", "is", null).lte("published_at", new Date().toISOString()).maybeSingle();
      if (productError) throw productError;
      if (!product) return reply(400, { error: "The selected product is no longer available. Refresh the catalogue and try again." }, origin);
      productId = product.id;
    }
    const ref = `LBC-DREQ-${new Date().toISOString().slice(0,10).replaceAll("-","")}-${crypto.randomUUID().replaceAll("-","").slice(0,10).toUpperCase()}`;
    const { error } = await service.from("digital_product_requests").insert({ request_reference: ref, customer_name: name, customer_email: email, customer_phone: phone, product_id: productId, request_type: type, specifications: details });
    if (error) throw error;
    return reply(201, { reference: ref }, origin);
  } catch (error) { return reply(500, { error: error?.message || "The product request could not be saved." }, origin); }
});
