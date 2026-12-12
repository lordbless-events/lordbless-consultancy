import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderDigitalEmail } from "../_shared/digitalEmail.ts";

const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const resendKey = Deno.env.get("RESEND_API_KEY");
const emailFrom = Deno.env.get("LORDBLESS_EMAIL_FROM");
const salt = Deno.env.get("DIGITAL_CART_TOKEN_SALT");
const origins = new Set(["https://lordblessconsultancy.com","http://127.0.0.1:5500","http://localhost:5500",...(Deno.env.get("PORTAL_ALLOWED_ORIGINS")||"").split(",").map(v=>v.trim()).filter(Boolean)]);
const reply=(status:number,body:unknown,origin?:string)=>{const h=new Headers({"Content-Type":"application/json","Vary":"Origin"});if(origin&&origins.has(origin)){h.set("Access-Control-Allow-Origin",origin);h.set("Access-Control-Allow-Headers","authorization, x-client-info, apikey, content-type");h.set("Access-Control-Allow-Methods","POST, OPTIONS");}return new Response(status===204?null:JSON.stringify(body),{status,headers:h});};
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const digest=async(value:string)=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))));
const esc=(value:unknown)=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
function secureCode(){const limit=Math.floor(0x100000000/900000)*900000;let value:number;do{value=crypto.getRandomValues(new Uint32Array(1))[0];}while(value>=limit);return String(100000+(value%900000));}

Deno.serve(async request=>{
  const origin=request.headers.get("origin")||undefined;
  if(request.method==="OPTIONS")return reply(204,{},origin);
  if(origin&&!origins.has(origin))return reply(403,{error:"Origin is not allowed."});
  if(request.method!=="POST")return reply(405,{error:"Method not allowed."},origin);
  if(!url||!key||!resendKey||!emailFrom||!salt||salt.length<32)return reply(503,{error:"Cart save email is not configured."},origin);
  try{
    const body=await request.json();const email=String(body?.email||"").trim().toLowerCase();
    const items=body?.items;
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!Array.isArray(items)||items.length>40||items.some((item:any)=>!item||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(item.slug||""))||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>20||!["active","saved"].includes(item.state||"active"))||new Set(items.map((item:any)=>item.slug)).size!==items.length){
      return reply(400,{error:"Enter a valid email address and current cart items."},origin);
    }
    const service=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
    const ip=(request.headers.get("cf-connecting-ip")||request.headers.get("x-forwarded-for")||"unknown").split(",")[0].trim();
    const ipHash=await digest(salt+":cart-ip:"+ip);
    const {data:allowed,error:rateError}=await service.rpc("consume_digital_product_rate_limit",{p_client_hash:ipHash,p_endpoint:"cart",p_limit:5});
    if(rateError)throw rateError;
    if(allowed!==true)return reply(429,{error:"Please wait before requesting another cart email."},origin);
    const emailHash=await digest(salt+":cart-email:"+email);
    const {data:emailAllowed,error:emailRateError}=await service.rpc("consume_digital_product_rate_limit",{p_client_hash:emailHash,p_endpoint:"cart",p_limit:5});
    if(emailRateError)throw emailRateError;
    if(emailAllowed!==true)return reply(429,{error:"Please wait before requesting another cart email."},origin);
    const code=secureCode();
    const codeHash=await digest(salt+":cart-code:"+email+":"+code);
    const {error:issueError}=await service.rpc("issue_digital_product_cart_challenge",{
      p_email:email,p_code_hash:codeHash,p_expires_at:new Date(Date.now()+15*60*1000).toISOString(),
      p_pending_items:items,p_reminder_consent:body?.reminder_consent===true,
    });
    if(issueError)throw issueError;
    const mail=renderDigitalEmail({
      preheader:"Verify your email to save and restore your digital product cart.",
      heading:"Verify your cart email",security:true,
      bodyHtml:"<p>Enter this one-time code on the cart page to verify this email and save your cart:</p><p style=\"font-size:30px;font-weight:bold;letter-spacing:7px;color:#004d3c\">"+code+"</p><p>The code expires in 15 minutes and can be used once. If you did not request this, ignore this email.</p>",
      textBody:"Your one-time cart verification code is "+code+". It expires in 15 minutes and can be used once.",
    });
    const sent=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+resendKey,"Content-Type":"application/json"},body:JSON.stringify({from:emailFrom,to:[email],subject:"Verify your LORDBLESS cart email",html:mail.html,text:mail.text})});
    if(!sent.ok){console.error("Cart verification email rejected by Resend",sent.status);return reply(502,{error:"We could not send the verification email. Please try again later."},origin);}
    const response=await sent.json().catch(()=>({}));
    return reply(202,{sent:true,provider_accepted:true,message:"If the address can receive email, a verification code has been sent.",provider_message_id:typeof response?.id==="string"?response.id:undefined},origin);
  }catch(error){console.error("Digital cart verification request failed",error?.message||error);return reply(500,{error:"Cart verification could not be started. Please try again."},origin);}
});
