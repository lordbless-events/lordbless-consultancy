import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderDigitalEmail } from "../_shared/digitalEmail.ts";

const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const resendKey = Deno.env.get("RESEND_API_KEY");
const emailFrom = Deno.env.get("LORDBLESS_EMAIL_FROM");
const origins = new Set([
  "https://lordblessconsultancy.com",
  "http://127.0.0.1:5500",
  "http://localhost:5500",
  ...(Deno.env.get("PORTAL_ALLOWED_ORIGINS") || "").split(",").map(value => value.trim()).filter(Boolean),
]);

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character] || character));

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
  if (!url || !anonKey || !serviceKey || !resendKey || !emailFrom) {
    return reply(503, { error: "Purchase confirmation email is not configured." }, origin);
  }

  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return reply(401, { error: "An authorised administrator session is required." }, origin);
  try {
    const body = await request.json();
    const orderId = String(body?.order_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return reply(400, { error: "A valid order is required." }, origin);

    const userClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(authorization.slice(7));
    if (userError || !userData.user) return reply(401, { error: "Administrator session is invalid." }, origin);
    const { data: allowed, error: permissionError } = await userClient.rpc("can_manage_digital_products");
    if (permissionError) throw permissionError;
    if (allowed !== true) return reply(403, { error: "Digital product management permission is required." }, origin);

    const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: order, error: orderError } = await service.from("digital_product_orders")
      .select("id,order_reference,customer_name,customer_email,status,environment")
      .eq("id", orderId).eq("status", "paid").single();
    if (orderError) throw orderError;
    const { data: receipt, error: receiptError } = await service.from("digital_product_receipts")
      .select("receipt_number").eq("order_id", order.id).single();
    if (receiptError) throw receiptError;
    const { data: attempt, error: attemptError } = await service.from("digital_product_payment_attempts")
      .select("provider_reference").eq("order_id", order.id).eq("status", "success")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (attemptError) throw attemptError;
    if (!attempt?.provider_reference) throw new Error("A verified payment reference is unavailable for this order.");

    const recoveryUrl = new URL("https://lordblessconsultancy.com/digital-products.html");
    recoveryUrl.searchParams.set("reference", attempt.provider_reference);
    const testNotice = order.environment === "test"
      ? "This was a test-mode transaction; no real payment was received. It may provide a receipt and the designated harmless test file only; it never unlocks commercial products."
      : "Your official receipt and any available secure download access can be retrieved using the purchase recovery form.";
    const email = renderDigitalEmail({ preheader: "Your purchase confirmation and receipt details.", heading: "Purchase confirmation", name: order.customer_name, bodyHtml: `<p>This is a re-sent confirmation for order <strong>${escapeHtml(order.order_reference)}</strong>.</p><p>${testNotice}</p><p>Receipt: <strong>${escapeHtml(receipt.receipt_number)}</strong><br>Payment reference: ${escapeHtml(attempt.provider_reference)}</p><p>Use your purchaser email to request a one-time recovery code before viewing the receipt or downloads.</p>`, textBody: `Confirmation for order ${order.order_reference}. ${testNotice} Receipt ${receipt.receipt_number}. Payment reference ${attempt.provider_reference}. Use the purchase page to request a one-time recovery code.`, actionUrl: recoveryUrl.toString(), actionLabel: "Retrieve receipt and purchase" });
    const mail = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: emailFrom, to: [order.customer_email], subject: `Payment confirmation re-sent · ${order.order_reference}`, html: email.html, text: email.text }),
    });
    if (!mail.ok) {
      console.error("Digital purchase confirmation resend failed", (await mail.text()).slice(0, 300));
      return reply(502, { error: "The confirmation email could not be delivered." }, origin);
    }

    const { error: historyError } = await service.rpc("record_digital_order_confirmation_sent", { p_order_id: order.id, p_resent: true });
    if (historyError) throw historyError;
    return reply(200, { sent: true, history_recorded: true }, origin);
  } catch (error) {
    console.error("Digital purchase confirmation resend failed", error?.message || error);
    return reply(400, { error: error?.message || "The purchase confirmation could not be resent." }, origin);
  }
});
