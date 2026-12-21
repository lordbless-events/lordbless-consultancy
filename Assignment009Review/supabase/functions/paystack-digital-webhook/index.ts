import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderDigitalEmail } from "../_shared/digitalEmail.ts";

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const secret = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
const configuredEnvironment = Deno.env.get("PAYSTACK_ENVIRONMENT") || "test";
const publicCheckoutEnabled = Deno.env.get("DIGITAL_PUBLIC_CHECKOUT_ENABLED") === "true";

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function signature(raw: string, key: string) {
  const cryptoKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(raw)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character] || character));

Deno.serve(async request => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const keyMatchesEnvironment = configuredEnvironment === "test"
    ? secret.startsWith("sk_test_")
    : configuredEnvironment === "live" && secret.startsWith("sk_live_") && publicCheckoutEnabled;
  if (!url || !serviceKey || !keyMatchesEnvironment) return new Response("Digital payment webhook is not configured for the selected environment", { status: 503 });

  try {
    const raw = await request.text();
    const suppliedSignature = request.headers.get("x-paystack-signature") || "";
    if (!safeEqual(await signature(raw, secret), suppliedSignature)) return new Response("Invalid signature", { status: 401 });
    const event = JSON.parse(raw);
    if (event?.event !== "charge.success") return new Response("Ignored", { status: 200 });
    const reference = String(event?.data?.reference || "");
    if (!/^LBCPAY-[0-9a-f]{32}$/i.test(reference)) return new Response("Unknown reference", { status: 200 });

    const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: attempt, error: attemptError } = await service.from("digital_product_payment_attempts")
      .select("id,order_id,environment,amount_minor,currency,status")
      .eq("provider_reference", reference).maybeSingle();
    if (attemptError) throw attemptError;
    if (!attempt) return new Response("No matching digital order", { status: 200 });
    if (attempt.environment !== configuredEnvironment) return new Response("Transaction environment does not match the configured provider", { status: 409 });

    const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const result = await response.json();
    const transaction = result?.data;
    if (!response.ok || result.status !== true || transaction?.status !== "success") {
      return new Response("Provider verification has not completed", { status: 503 });
    }
    if (transaction.reference !== reference || transaction.amount !== attempt.amount_minor
        || transaction.currency !== attempt.currency || attempt.environment !== configuredEnvironment) {
      return new Response("Transaction does not match the stored order", { status: 409 });
    }

    const { data: finalized, error: finalizeError } = await service.rpc("finalize_digital_product_payment", {
      p_reference: reference, p_transaction_id: String(transaction.id), p_amount_minor: transaction.amount,
      p_currency: transaction.currency, p_environment: attempt.environment,
      p_fee_minor: typeof transaction.fees === "number" ? transaction.fees : null,
      p_payload: { channel: transaction.channel, verified_at: transaction.paid_at },
    });
    if (finalizeError) throw finalizeError;
    const { error: entitlementEventError } = await service.rpc("record_digital_product_entitlement_created", { p_order_id: attempt.order_id });
    if (entitlementEventError) throw entitlementEventError;

    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("LORDBLESS_EMAIL_FROM");
    const missingEmailConfiguration = [!resendKey && "RESEND_API_KEY", !from && "LORDBLESS_EMAIL_FROM"].filter(Boolean);
    if (missingEmailConfiguration.length) {
      console.error("Digital purchase confirmation is missing server configuration", missingEmailConfiguration);
      return new Response("Payment verified; confirmation email configuration is incomplete", { status: 503 });
    }

    const { data: order, error: orderError } = await service.from("digital_product_orders")
      .select("id,order_reference,customer_name,customer_email,confirmation_sent_at,total,currency,paid_at")
      .eq("id", attempt.order_id).single();
    if (orderError) throw orderError;
    const { data: receipt, error: receiptError } = await service.from("digital_product_receipts")
      .select("receipt_number,amount_paid,currency,payment_reference")
      .eq("order_id", order.id).maybeSingle();
    if (receiptError) throw receiptError;
    if (!receipt || receipt.payment_reference !== reference || Number(receipt.amount_paid) !== Number(order.total)
        || receipt.currency !== order.currency) throw new Error("Verified purchase receipt does not match its order.");
    const { data: items, error: itemsError } = await service.from("digital_product_order_items")
      .select("product_name,quantity,unit_price,line_total,currency")
      .eq("order_id", order.id).order("product_name");
    if (itemsError) throw itemsError;
    if (!items?.length) throw new Error("Verified purchase has no order items.");

    const { data: claimed, error: claimError } = await service.rpc("claim_digital_order_confirmation", { p_order_id: order.id });
    if (claimError) throw claimError;
    if (!claimed) {
      if (order.confirmation_sent_at) return new Response(JSON.stringify({ received: true, confirmation_already_sent: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      return new Response("Payment verified; confirmation delivery is still pending", { status: 503 });
    }

    const recovery = new URL("https://lordblessconsultancy.com/digital-products.html");
    recovery.searchParams.set("reference", reference);
    const testMode = attempt.environment === "test";
    const summaryHtml = items.map(item => `<li>${escapeHtml(item.product_name)} × ${Number(item.quantity)} — ${escapeHtml(item.currency)} ${Number(item.line_total).toFixed(2)}</li>`).join("");
    const summaryText = items.map(item => `${item.product_name} × ${Number(item.quantity)} — ${item.currency} ${Number(item.line_total).toFixed(2)}`).join("\n");
    const paymentNotice = testMode
      ? "This was a test-mode transaction; no real payment was received. It cannot unlock commercial products and may provide access only to designated harmless test files."
      : "Your payment has been verified. Use the secure purchase-recovery instructions below to retrieve your receipt and purchased files.";
    const email = renderDigitalEmail({
      preheader: "Your digital purchase payment has been verified.",
      heading: testMode ? "Test payment verified" : "Thank you for your purchase",
      name: order.customer_name,
      bodyHtml: `<p>Your ${testMode ? "test payment" : "payment"} for order <strong>${escapeHtml(order.order_reference)}</strong> has been verified.</p><ul>${summaryHtml}</ul><p><strong>Total paid: ${escapeHtml(order.currency)} ${Number(order.total).toFixed(2)}</strong><br>Official receipt: ${escapeHtml(receipt.receipt_number)}</p><p>${escapeHtml(paymentNotice)}</p><p>To securely retrieve your receipt and any permitted downloads, enter your payment reference and purchaser email on the purchase page, then complete the one-time email verification.</p><p>Payment reference: <strong>${escapeHtml(reference)}</strong></p>`,
      textBody: `Your ${testMode ? "test payment" : "payment"} for order ${order.order_reference} has been verified.\n\n${summaryText}\n\nTotal paid: ${order.currency} ${Number(order.total).toFixed(2)}\nOfficial receipt: ${receipt.receipt_number}\n${paymentNotice}\n\nTo retrieve your receipt and permitted downloads, enter the payment reference and purchaser email on the purchase page, then complete the one-time email verification.\nPayment reference: ${reference}.`,
      actionUrl: recovery.toString(), actionLabel: "Retrieve receipt and purchase",
    });
    const mail = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json",
        "Idempotency-Key": `digital-purchase-confirmation/${order.id}`,
      },
      body: JSON.stringify({
        from, to: [order.customer_email],
        subject: `${testMode ? "Test payment" : "Purchase"} verified · ${order.order_reference}`,
        html: email.html, text: email.text,
      }),
    });
    if (!mail.ok) {
      console.error("Digital purchase confirmation email failed", { status: mail.status, response: (await mail.text()).slice(0, 1000) });
      return new Response("Payment verified; notification delivery will be retried", { status: 503 });
    }
    const { error: confirmationError } = await service.rpc("record_digital_order_confirmation_sent", { p_order_id: order.id, p_resent: false });
    if (confirmationError) throw confirmationError;
    return new Response(JSON.stringify({ received: true, already_finalized: Boolean(finalized?.already_finalized), confirmation_provider_accepted: true }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Paystack digital webhook processing failed", (error as Error)?.message || error);
    return new Response("Webhook processing failed", { status: 503 });
  }
});
