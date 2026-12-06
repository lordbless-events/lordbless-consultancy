import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY");
const configuredEnvironment = Deno.env.get("PAYSTACK_ENVIRONMENT") || "test";
const origins = new Set(["https://lordblessconsultancy.com", ...(Deno.env.get("PORTAL_ALLOWED_ORIGINS") || "").split(",").map(v => v.trim()).filter(Boolean)]);
function reply(status: number, body: unknown, origin?: string) {
  const headers = new Headers({ "Content-Type": "application/json", "Vary": "Origin" });
  if (origin && origins.has(origin)) { headers.set("Access-Control-Allow-Origin", origin); headers.set("Access-Control-Allow-Headers", "authorization, x-client-info, apikey, content-type"); headers.set("Access-Control-Allow-Methods", "POST, OPTIONS"); }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}
async function rateAllowed(service: any, request: Request) {
  const ip=(request.headers.get("x-forwarded-for")||request.headers.get("cf-connecting-ip")||"unknown").split(",")[0].trim();const salt=Deno.env.get("DIGITAL_RATE_LIMIT_SALT")||serviceKey||"";
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(`${salt}:${ip}`)));const hash=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
  const {data,error}=await service.rpc("consume_digital_product_rate_limit",{p_client_hash:hash,p_endpoint:"checkout",p_limit:5});if(error)throw error;return data===true;
}
Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  if (!url || !serviceKey || !paystackKey || !paystackKey.startsWith("sk_test_") || configuredEnvironment !== "test") return reply(503, { error: "Test checkout is not configured. Live payments are not enabled." }, origin);
  try {
    const service=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
    if(!await rateAllowed(service,request))return reply(429,{error:"Too many checkout attempts. Please wait a minute and try again."},origin);
    const body = await request.json();
    const name=String(body?.name||"").trim(); const email=String(body?.email||"").trim().toLowerCase(); const phone=String(body?.phone||"").trim();
    if (body?.consent !== true || name.length<2 || name.length>160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || phone.length>40 || !Array.isArray(body?.items)) return reply(400,{error:"Valid customer details, purchase consent and product selections are required."},origin);
    const { data: settings, error: settingsError } = await service.from("digital_product_settings").select("gateway_environment,finance_clearing_account_id").eq("id",true).single();
    if(settingsError)throw settingsError;
    if(settings.gateway_environment!=="test" || !settings.finance_clearing_account_id) return reply(503,{error:"Test checkout requires an approved GHS gateway-clearing account in Finance settings."},origin);
    const {data:order,error:orderError}=await service.rpc("create_digital_product_order",{p_name:name,p_email:email,p_phone:phone,p_lines:body.items,p_environment:"test"});
    if(orderError)throw orderError;
    const returnUrl=new URL(Deno.env.get("DIGITAL_STORE_RETURN_URL")||"https://lordblessconsultancy.com/digital-products.html");
    if(!origins.has(returnUrl.origin))throw new Error("Configured store return URL is not allowed.");
    returnUrl.searchParams.set("reference",order.payment_reference);
    const response=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:`Bearer ${paystackKey}`,"Content-Type":"application/json"},body:JSON.stringify({email,amount:order.amount_minor,currency:order.currency,reference:order.payment_reference,callback_url:returnUrl.toString(),metadata:{order_reference:order.order_reference,customer_name:name,custom_fields:[{display_name:"Order Reference",variable_name:"order_reference",value:order.order_reference}]}})});
    const provider=await response.json();
    if(!response.ok||provider.status!==true||!provider.data?.authorization_url) { await service.from("digital_product_payment_attempts").update({status:"failed",provider_payload:{message:provider.message||"Paystack initialization failed"}}).eq("provider_reference",order.payment_reference); return reply(502,{error:provider.message||"Paystack could not initialize checkout."},origin); }
    const {error:updateError}=await service.from("digital_product_payment_attempts").update({status:"pending",provider_payload:{access_code:provider.data.access_code}}).eq("provider_reference",order.payment_reference);
    if(updateError)console.error("Digital order attempt status update failed",updateError.message);
    return reply(200,{authorization_url:provider.data.authorization_url,order_reference:order.order_reference},origin);
  } catch(error) { console.error("Digital order initialization failed",error?.message||error); return reply(400,{error:error?.message||"Secure checkout could not be initialized."},origin); }
});
