import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderDigitalEmail } from "../_shared/digitalEmail.ts";
const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const resendKey = Deno.env.get("RESEND_API_KEY");
const emailFrom = Deno.env.get("LORDBLESS_EMAIL_FROM");
const adminEmail = Deno.env.get("DIGITAL_PRODUCT_REQUEST_ADMIN_EMAIL");
const senderAddress = emailFrom?.match(/<([^>]+)>/)?.[1] || emailFrom?.trim() || "";
const htmlEscape = (value: string) => value.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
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
async function sendRequestEmail(to: string, subject: string, heading: string, name: string, html: string, text: string, idempotencyKey: string) {
  if (!resendKey || !emailFrom || senderAddress.toLowerCase() !== "notifications@lordblessconsultancy.com") return { status: "not_configured", providerId: null };
  const email = renderDigitalEmail({ preheader: subject, heading, name, bodyHtml: html, textBody: text });
  try {
    const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey }, body: JSON.stringify({ from: emailFrom, to: [to], subject, html: email.html, text: email.text }) });
    if (!response.ok) return { status: "failed", providerId: null };
    const result = await response.json().catch(() => ({}));
    return { status: "provider_accepted", providerId: typeof result?.id === "string" ? result.id : null };
  } catch { return { status: "failed", providerId: null }; }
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
    const requestedProductId = String(body?.product_id || "").trim();
    const submissionId = String(body?.submission_id || "").trim();
    if (submissionId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[4-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionId)) return reply(400, { error: "The request submission key is invalid." }, origin);
    let productId: string | null = null;
    let productName = "Personalised digital product";
    let productType = "";
    if (requestedProductId || productSlug) {
      let productQuery = service.from("digital_products").select("id,name,slug,product_type").eq("status", "published").eq("is_test_product", false).not("published_at", "is", null).lte("published_at", new Date().toISOString());
      if (requestedProductId) productQuery = productQuery.eq("id", requestedProductId);
      else productQuery = productQuery.eq("slug", productSlug);
      const { data: product, error: productError } = await productQuery.maybeSingle();
      if (productError) throw productError;
      if (!product) return reply(400, { error: "The selected product is no longer available. Refresh the catalogue and try again." }, origin);
      if (productSlug && product.slug !== productSlug) return reply(400, { error: "The selected product reference is inconsistent. Refresh the catalogue and try again." }, origin);
      productId = product.id;
      productName = product.name;
      productType = product.product_type;
      const expectedRequestType = product.product_type === "software" ? "software" : product.product_type === "personalised" ? "personalised" : "other";
      if (type !== expectedRequestType) return reply(400, { error: "The selected product type does not match the request." }, origin);
    }
    if (productType === "personalised" && /invitation/i.test(productName) && !phone) return reply(400, { error: "A phone or WhatsApp number is required for an invitation request." }, origin);
    if (productType === "personalised" && /corporate/i.test(productName) && !/(?:^|\n)company:\s*\S+/i.test(details)) return reply(400, { error: "A company or organisation is required for a corporate invitation request." }, origin);
    const ref = `LBC-DREQ-${new Date().toISOString().slice(0,10).replaceAll("-","")}-${crypto.randomUUID().replaceAll("-","").slice(0,10).toUpperCase()}`;
    const { data: saved, error } = await service.from("digital_product_requests").insert({ request_reference: ref, submission_id: submissionId || null, customer_name: name, customer_email: email, customer_phone: phone, product_id: productId, request_type: type, specifications: details, acknowledgement_email_status: "sending", acknowledgement_email_attempts: 1, acknowledgement_email_attempted_at: new Date().toISOString(), admin_notification_status: adminEmail ? "sending" : "not_configured" }).select("id,request_reference").single();
    if (error?.code === "23505" && submissionId) {
      const { data: existing, error: existingError } = await service.from("digital_product_requests").select("id,request_reference,acknowledgement_email_status,customer_name,customer_email,customer_phone,product_id,request_type,specifications").eq("submission_id", submissionId).maybeSingle();
      if (existingError) throw existingError;
      if (existing) {
        const sameSubmission = existing.customer_name === name && existing.customer_email.toLowerCase() === email.toLowerCase() && (existing.customer_phone || "") === phone && existing.product_id === productId && existing.request_type === type && existing.specifications === details;
        if (!sameSubmission) return reply(409, { error: "This submission was already recorded with different details. Contact support before creating another request." }, origin);
        return reply(200, { reference: existing.request_reference, duplicate: true, email_status: existing.acknowledgement_email_status, email_status_label: existing.acknowledgement_email_status === "provider_accepted" ? "accepted by email provider" : String(existing.acknowledgement_email_status || "pending").replaceAll("_", " ") }, origin);
      }
    }
    if (error) throw error;
    const customerEmail = await sendRequestEmail(email, "We have received your request | LORDBLESS CONSULTANCY", "We have received your request", name,
      `<p>Thank you for contacting LORDBLESS CONSULTANCY about ${productName === "Personalised digital product" ? "your personalised request" : `<strong>${htmlEscape(productName)}</strong>`}.</p><p>Request reference: <strong>${ref}</strong></p><p>Your request has been received. Our team will review your requirements and prepare a quotation. You can contact us at <a href="mailto:info@lordblessconsultancy.com">info@lordblessconsultancy.com</a>.</p>`,
      `Your request ${ref} has been received. Our team will review your requirements and prepare a quotation. Support: info@lordblessconsultancy.com.`, `digital-request-${saved.id}-ack-v1`);
    const { error: ackStateError } = await service.from("digital_product_requests").update({ acknowledgement_email_status: customerEmail.status, acknowledgement_email_provider_id: customerEmail.providerId, acknowledgement_email_attempted_at: new Date().toISOString() }).eq("id", saved.id);
    if (ackStateError) console.error("Request acknowledgement status could not be recorded", ackStateError.code || "database_error");
    let adminStatus = "not_configured";
    if (adminEmail && resendKey && emailFrom && senderAddress.toLowerCase() === "notifications@lordblessconsultancy.com") {
      const notification = await sendRequestEmail(adminEmail, `New personalised product request ${ref}`, "New personalised product request", "Digital Products team",
        `<p>A new customer request has been received.</p><p>Reference: <strong>${ref}</strong><br>Customer: ${htmlEscape(name)}<br>Product: ${htmlEscape(productName)}<br>Received: ${new Date().toISOString()}</p><p><a href="https://lordblessconsultancy.com/admin/index.html">Open the authenticated Admin Portal</a> to review the request.</p>`,
        `New request ${ref}. Customer: ${name}. Product: ${productName}. Received ${new Date().toISOString()}. Review it in the authenticated Admin Portal at https://lordblessconsultancy.com/admin/index.html.`, `digital-request-${saved.id}-admin-v1`);
      adminStatus = notification.status;
      const { error: adminStateError } = await service.from("digital_product_requests").update({ admin_notification_status: adminStatus, admin_notification_provider_id: notification.providerId, admin_notification_attempted_at: new Date().toISOString() }).eq("id", saved.id);
      if (adminStateError) console.error("Request Admin notification status could not be recorded", adminStateError.code || "database_error");
    } else if (adminEmail) {
      await service.from("digital_product_requests").update({ admin_notification_status: "not_configured" }).eq("id", saved.id);
    }
    return reply(201, { reference: ref, email_status: customerEmail.status, email_status_label: customerEmail.status === "provider_accepted" ? "accepted by email provider" : customerEmail.status.replaceAll("_", " "), admin_notification_status: adminStatus }, origin);
  } catch (error) { return reply(500, { error: error?.message || "The product request could not be saved." }, origin); }
});
