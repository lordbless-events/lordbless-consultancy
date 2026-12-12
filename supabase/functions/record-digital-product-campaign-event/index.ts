import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),salt=Deno.env.get("DIGITAL_CART_TOKEN_SALT");
const origins=new Set(["https://lordblessconsultancy.com","http://127.0.0.1:5500","http://localhost:5500",...(Deno.env.get("PORTAL_ALLOWED_ORIGINS")||"").split(",").map(v=>v.trim()).filter(Boolean)]);
const reply=(s:number,b:unknown,o?:string)=>{const h=new Headers({"Content-Type":"application/json","Vary":"Origin"});if(o&&origins.has(o)){h.set("Access-Control-Allow-Origin",o);h.set("Access-Control-Allow-Headers","authorization, x-client-info, apikey, content-type");h.set("Access-Control-Allow-Methods","POST, OPTIONS");}return new Response(s===204?null:JSON.stringify(b),{status:s,headers:h});};
const sha=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,"0")).join("");
Deno.serve(async request=>{
  const origin=request.headers.get("origin")||undefined;if(request.method==="OPTIONS")return reply(204,{},origin);
  if(origin&&!origins.has(origin))return reply(403,{error:"Origin is not allowed."},origin);
  if(request.method!=="POST")return reply(405,{error:"Method not allowed."},origin);
if(!url||!key||!salt||salt.length<32)return reply(503,{error:"Campaign metrics are unavailable."},origin);
  try{
    const body=await request.json(),id=String(body?.campaign_id||""),type=String(body?.event_type||""),placement=String(body?.placement||"");
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)||!["impression","click"].includes(type)||!["storefront","product_detail","cart","recovery","delivery","footer"].includes(placement))return reply(400,{error:"Invalid campaign event."},origin);
    const service=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
    const clientIp=(request.headers.get("cf-connecting-ip")||request.headers.get("x-forwarded-for")||"unknown").split(",")[0].trim();
    const {data:allowed,error:rateError}=await service.rpc("consume_digital_product_rate_limit",{p_client_hash:await sha(salt+":campaign-ip:"+clientIp),p_endpoint:"campaign",p_limit:30});
    if(rateError)throw rateError;if(allowed!==true)return reply(429,{error:"Please wait before recording more campaign activity."},origin);
    const {data:eligible,error:eligibilityError}=await service.rpc("list_active_digital_product_campaigns",{p_placement:placement});
    if(eligibilityError)throw eligibilityError;
    if(!(eligible||[]).some((row:any)=>row.id===id))return reply(202,{recorded:false},origin);
    let session=String(body?.anonymous_session_id||"");
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(session))session=crypto.randomUUID();
    const sessionHash=await sha(salt+":campaign-session:"+session);
    // Both the canonical production origin and the server-side gateway mode must
    // be live before an interaction contributes to commercial campaign metrics.
    const {data:settings,error:settingsError}=await service.from("digital_product_settings").select("gateway_environment").eq("id",true).single();
    if(settingsError)throw settingsError;
    const environment=origin==="https://lordblessconsultancy.com"&&settings?.gateway_environment==="live"?"live":"test";
    const {error}=await service.rpc("record_digital_product_campaign_event",{p_campaign_id:id,p_event_type:type,p_session_hash:sessionHash,p_environment:environment});
    if(error)throw error;
    return reply(200,{recorded:true,anonymous_session_id:session},origin);
  }catch(error){console.error("Digital campaign event could not be recorded",String(error?.message||"").slice(0,160));return reply(202,{recorded:false},origin);}
});
