import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderDigitalEmail } from "../_shared/digitalEmail.ts";
const url=Deno.env.get("SUPABASE_URL");const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");const secret=Deno.env.get("PAYSTACK_SECRET_KEY");
function safeEqual(a:string,b:string){if(a.length!==b.length)return false;let mismatch=0;for(let i=0;i<a.length;i++)mismatch|=a.charCodeAt(i)^b.charCodeAt(i);return mismatch===0;}
async function signature(raw:string,key:string){const cryptoKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(key),{name:"HMAC",hash:"SHA-512"},false,["sign"]);const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",cryptoKey,new TextEncoder().encode(raw)));return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
function escapeHtml(value:string){return value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));}
Deno.serve(async request=>{
 if(request.method!=="POST")return new Response("Method not allowed",{status:405});
 if(!url||!serviceKey||!secret||!secret.startsWith("sk_test_"))return new Response("Test payment webhook is not configured",{status:503});
 try{
  const raw=await request.text();const supplied=request.headers.get("x-paystack-signature")||"";if(!safeEqual(await signature(raw,secret),supplied))return new Response("Invalid signature",{status:401});
  const event=JSON.parse(raw);if(event?.event!=="charge.success")return new Response("Ignored",{status:200});
  const reference=String(event?.data?.reference||"");if(!/^LBCPAY-[0-9a-f]{32}$/i.test(reference))return new Response("Unknown reference",{status:200});
  const service=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:attempt,error:attemptError}=await service.from("digital_product_payment_attempts").select("id,order_id,environment,amount_minor,currency,status").eq("provider_reference",reference).maybeSingle();
  if(attemptError)throw attemptError;if(!attempt)return new Response("No matching digital order",{status:200});
  const response=await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,{headers:{Authorization:`Bearer ${secret}`}});const result=await response.json();const tx=result?.data;
  if(!response.ok||result.status!==true||tx?.status!=="success")return new Response("Provider verification has not completed",{status:503});
  if(tx.reference!==reference||tx.amount!==attempt.amount_minor||tx.currency!==attempt.currency||attempt.environment!=="test")return new Response("Transaction does not match the stored order",{status:409});
  const {data:finalized,error:finalizeError}=await service.rpc("finalize_digital_product_payment",{p_reference:reference,p_transaction_id:String(tx.id),p_amount_minor:tx.amount,p_currency:tx.currency,p_environment:attempt.environment,p_fee_minor:typeof tx.fees==="number"?tx.fees:null,p_payload:{channel:tx.channel,verified_at:tx.paid_at}});if(finalizeError)throw finalizeError;
  const {error:entitlementEventError}=await service.rpc("record_digital_product_entitlement_created",{p_order_id:attempt.order_id});if(entitlementEventError)throw entitlementEventError;
  const resendKey=Deno.env.get("RESEND_API_KEY");const from=Deno.env.get("LORDBLESS_EMAIL_FROM");
  const missingEmailConfiguration=[!resendKey&&"RESEND_API_KEY",!from&&"LORDBLESS_EMAIL_FROM"].filter(Boolean);
  if(missingEmailConfiguration.length){console.error("Digital purchase confirmation is missing server configuration",missingEmailConfiguration);return new Response("Payment verified; confirmation email configuration is incomplete",{status:503});}
  {
   const {data:order,error:orderError}=await service.from("digital_product_orders").select("id,order_reference,customer_name,customer_email,confirmation_sent_at").eq("id",attempt.order_id).single();if(orderError)throw orderError;
   const {data:claimed,error:claimError}=await service.rpc("claim_digital_order_confirmation",{p_order_id:order.id});if(claimError)throw claimError;
   if(!claimed){
    if(order.confirmation_sent_at)return new Response(JSON.stringify({received:true,confirmation_already_sent:true}),{status:200,headers:{"Content-Type":"application/json"}});
    // Keep the provider retry alive while another delivery is claimed or the
    // database cooldown is active; do not acknowledge an unsent confirmation.
    return new Response("Payment verified; confirmation delivery is still pending",{status:503});
   }
  if(claimed){
   const recovery=new URL("https://lordblessconsultancy.com/digital-products.html");recovery.searchParams.set("reference",reference);
   const testNotice=attempt.environment==="test"?"This was a test-mode transaction; no real payment was received. It may provide a receipt and the designated harmless test file only; it never unlocks commercial products.":"Your official receipt and secure download access are ready.";
   const email=renderDigitalEmail({preheader:"Your digital purchase payment has been verified.",heading:attempt.environment==="test"?"Test payment verified":"Payment verified",name:order.customer_name,bodyHtml:"<p>Your "+(attempt.environment==="test"?"test payment":"payment")+" for order <strong>"+escapeHtml(order.order_reference)+"</strong> has been verified.</p><p>"+escapeHtml(testNotice)+"</p><p>Enter your purchaser email to request a one-time code before retrieving the receipt or any permitted downloads.</p><p>Payment reference: <strong>"+escapeHtml(reference)+"</strong></p>",textBody:"Payment verified for order "+order.order_reference+". "+testNotice+" Payment reference: "+reference+". Use the purchase page to request a secure recovery code.",actionUrl:recovery.toString(),actionLabel:"Retrieve receipt and purchase"});
   const mail=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+resendKey,"Content-Type":"application/json"},body:JSON.stringify({from,to:[order.customer_email],subject:(attempt.environment==="test"?"Test payment":"Digital purchase")+" verified \u00b7 "+order.order_reference,html:email.html,text:email.text})});if(!mail.ok){console.error("Digital purchase confirmation email failed",await mail.text());return new Response("Payment verified; notification delivery will be retried",{status:503});}const {error:confirmationError}=await service.rpc("record_digital_order_confirmation_sent",{p_order_id:order.id,p_resent:false});if(confirmationError)throw confirmationError;}
  }
  return new Response(JSON.stringify({received:true,already_finalized:Boolean(finalized?.already_finalized)}),{status:200,headers:{"Content-Type":"application/json"}});
 }catch(error){console.error("Paystack digital webhook processing failed",error?.message||error);return new Response("Webhook processing failed",{status:503});}
});
