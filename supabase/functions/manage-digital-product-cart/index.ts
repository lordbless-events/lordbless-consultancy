import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),salt=Deno.env.get("DIGITAL_CART_TOKEN_SALT");
const origins=new Set(["https://lordblessconsultancy.com","http://127.0.0.1:5500","http://localhost:5500",...(Deno.env.get("PORTAL_ALLOWED_ORIGINS")||"").split(",").map(v=>v.trim()).filter(Boolean)]);
const reply=(status:number,body:unknown,origin?:string)=>{const h=new Headers({"Content-Type":"application/json","Vary":"Origin"});if(origin&&origins.has(origin)){h.set("Access-Control-Allow-Origin",origin);h.set("Access-Control-Allow-Headers","authorization, x-client-info, apikey, content-type");h.set("Access-Control-Allow-Methods","POST, OPTIONS");}return new Response(status===204?null:JSON.stringify(body),{status,headers:h});};
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const digest=async(value:string)=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))));
const token=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const esc=(value:unknown)=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));

async function catalogue(service:any){
  const {data,error}=await service.rpc("list_published_digital_storefront");if(error)throw error;
  for(const product of data?.products||[])for(const asset of product.assets||[]){
    const {data:signed,error:signError}=await service.storage.from("lbc-digital-previews").createSignedUrl(asset.storage_path,1800);
    if(signError)throw signError;asset.url=signed?.signedUrl||"";delete asset.storage_path;
  }
  return data?.products||[];
}
async function loadCart(service:any,customerId:string){
  const {data:customer,error:customerError}=await service.from("digital_product_customers").select("id,email,email_verified_at").eq("id",customerId).single();if(customerError)throw customerError;
  const {data:cart,error:cartError}=await service.from("digital_product_carts").select("id,cart_reference,status,environment,revision,reminder_consent,reminder_consent_at,reminder_consent_source,last_meaningful_activity_at,converted_order_id,created_at").eq("customer_id",customerId).in("status",["active","saved","abandoned","checkout_initiated"]).order("last_meaningful_activity_at",{ascending:false}).limit(1).maybeSingle();if(cartError)throw cartError;
  if(!cart)return {email:customer.email,cart:null};
  const {data:lines,error:linesError}=await service.from("digital_product_cart_items").select("product_slug,item_state,quantity,product_name_snapshot").eq("cart_id",cart.id).neq("item_state","converted");if(linesError)throw linesError;
  const products=await catalogue(service);const bySlug=new Map(products.map((p:any)=>[p.slug,p]));
  return {email:customer.email,cart:{reference:cart.cart_reference,status:cart.status,environment:cart.environment,revision:cart.revision,reminder_consent:cart.reminder_consent,reminder_consent_at:cart.reminder_consent_at,reminder_consent_source:cart.reminder_consent_source,last_activity_at:cart.last_meaningful_activity_at,converted_order_id:cart.converted_order_id,items:(lines||[]).flatMap((line:any)=>{const p=bySlug.get(line.product_slug) as any;return p?[{...p,quantity:line.quantity,state:line.item_state}]:[];})}};
}
async function issueSession(service:any,customerId:string,salt:string){
  const raw=token(),tokenHash=await digest(salt+":cart-session:"+raw);
  const {error}=await service.from("digital_product_customer_sessions").insert({customer_id:customerId,token_hash:tokenHash,expires_at:new Date(Date.now()+30*86400000).toISOString()});
  if(error)throw error;return raw;
}

Deno.serve(async request=>{
  const origin=request.headers.get("origin")||undefined;if(request.method==="OPTIONS")return reply(204,{},origin);
  if(origin&&!origins.has(origin))return reply(403,{error:"Origin is not allowed."});
  if(request.method!=="POST")return reply(405,{error:"Method not allowed."},origin);
  if(!url||!key||!salt||salt.length<32)return reply(503,{error:"Secure cart service is unavailable."},origin);
  const service=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
  try{
    const ip=(request.headers.get("cf-connecting-ip")||request.headers.get("x-forwarded-for")||"unknown").split(",")[0].trim();
    const {data:allowed,error:rateError}=await service.rpc("consume_digital_product_rate_limit",{p_client_hash:await digest(salt+":cart-manage-ip:"+ip),p_endpoint:"cart",p_limit:30});
    if(rateError)throw rateError;if(allowed!==true)return reply(429,{error:"Please wait before using the saved-cart service again."},origin);
    const body=await request.json();const action=String(body?.action||"");
    if(action==="verify"){
      const email=String(body?.email||"").trim().toLowerCase(),code=String(body?.code||"").trim();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^\d{6}$/.test(code))return reply(400,{error:"Enter the purchaser email and six-digit code."},origin);
      const codeHash=await digest(salt+":cart-code:"+email+":"+code);
      const {data:challenge,error:consumeError}=await service.rpc("consume_digital_product_cart_challenge",{p_email:email,p_code_hash:codeHash});
      if(consumeError)throw consumeError;if(!challenge)return reply(401,{error:"The code is invalid, expired or already used. Request a new code."},origin);
      const now=new Date().toISOString();
      const {data:customer,error:customerError}=await service.from("digital_product_customers").upsert({email,email_verified_at:now,updated_at:now},{onConflict:"email"}).select("id").single();
      if(customerError)throw customerError;
      const current=await loadCart(service,customer.id);
      const merged=new Map<string,{slug:string;quantity:number;state:string}>();
      for(const item of current.cart?.items||[])merged.set(item.slug,{slug:item.slug,quantity:item.quantity||1,state:item.state||"active"});
      for(const item of Array.isArray(challenge.items)?challenge.items:[]){
        const row=merged.get(item.slug);
        if(row){row.quantity=Math.max(row.quantity,item.quantity);if(item.state==="active")row.state="active";}
        else merged.set(item.slug,{slug:item.slug,quantity:item.quantity,state:item.state==="saved"?"saved":"active"});
      }
      let mergedItems=[...merged.values()];
      if(mergedItems.length||current.cart){
        let revision=current.cart?.revision??0;let saveError:any=null,consent=current.cart ? current.cart.reminder_consent===true : challenge.reminder_consent===true;
        let consentSource=current.cart ? (current.cart.reminder_consent_source||null) : (consent?"explicit_cart_reminder_checkbox":null);
        for(let attempt=0;attempt<2;attempt++){
          const result=await service.rpc("save_digital_product_cart",{p_customer_id:customer.id,p_items:mergedItems,p_reminder_consent:consent,p_consent_source:consent?consentSource:null,p_expected_revision:revision});
          saveError=result.error;if(!saveError)break;
          if(saveError.code!=="40001"||attempt>0)break;
          const latest=await loadCart(service,customer.id);revision=latest.cart?.revision??0;consent=latest.cart?.reminder_consent===true;consentSource=consent?(latest.cart?.reminder_consent_source||null):null;
          for(const row of latest.cart?.items||[]){const pending=merged.get(row.slug);if(pending){pending.quantity=Math.max(pending.quantity,row.quantity);if(row.state==="active")pending.state="active";}else merged.set(row.slug,{slug:row.slug,quantity:row.quantity,state:row.state});}
          mergedItems=[...merged.values()];
        }
        if(saveError)throw saveError;
      }
      const session=await issueSession(service,customer.id,salt);
      return reply(200,{verified:true,session_token:session,session_expires_in_seconds:2592000,...await loadCart(service,customer.id)},origin);
    }
    if(action==="restore"){
      const restoreToken=String(body?.restore_token||"");
      if(!/^[0-9a-f]{64}$/i.test(restoreToken))return reply(400,{error:"The secure restore link is invalid or expired."},origin);
      const {data:cartId,error}=await service.rpc("consume_digital_product_cart_token",{p_token_hash:await digest(salt+":cart-restore:"+restoreToken),p_type:"restore"});
      if(error)throw error;if(!cartId)return reply(410,{error:"The secure restore link is invalid or expired."},origin);
      const {data:cart,error:cartError}=await service.from("digital_product_carts").select("customer_id").eq("id",cartId).single();if(cartError)throw cartError;
      const session=await issueSession(service,cart.customer_id,salt);
      return reply(200,{verified:true,session_token:session,session_expires_in_seconds:2592000,...await loadCart(service,cart.customer_id)},origin);
    }
    if(action==="unsubscribe"){
      const value=String(body?.unsubscribe_token||"");
      if(!/^[0-9a-f]{64}$/i.test(value))return reply(400,{error:"The preference link is invalid or expired."},origin);
      const {data:cartId,error}=await service.rpc("consume_digital_product_cart_token",{p_token_hash:await digest(salt+":cart-unsubscribe:"+value),p_type:"unsubscribe"});
      if(error)throw error;if(!cartId)return reply(410,{error:"The preference link is invalid or expired."},origin);
      return reply(200,{unsubscribed:true,message:"Cart reminder permission has been withdrawn."},origin);
    }
    const authorization=request.headers.get("authorization")||"";
    if(!authorization.startsWith("Bearer "))return reply(401,{error:"Verify your email to manage your saved cart."},origin);
    const sessionToken=authorization.slice(7).trim();if(!/^[0-9a-f]{64}$/i.test(sessionToken))return reply(401,{error:"Your saved-cart session has expired. Verify your email again."},origin);
    const {data:customerId,error:sessionError}=await service.rpc("resolve_digital_product_cart_session",{p_token_hash:await digest(salt+":cart-session:"+sessionToken)});
    if(sessionError)throw sessionError;if(!customerId)return reply(401,{error:"Your saved-cart session has expired. Verify your email again."},origin);
    if(action==="save"||action==="withdraw"){
      const items=body?.items;
      if(!Array.isArray(items)||items.length>40||items.some((item:any)=>!item||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(item.slug||""))||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>20||!["active","saved"].includes(item.state||"active"))||new Set(items.map((item:any)=>item.slug)).size!==items.length)return reply(400,{error:"The submitted cart is invalid."},origin);
      const consent=action==="save"&&body?.reminder_consent===true;
      if(body?.expected_revision!==undefined&&(!Number.isSafeInteger(body.expected_revision)||body.expected_revision<0))return reply(400,{error:"The cart revision is invalid."},origin);
      const {error}=await service.rpc("save_digital_product_cart",{p_customer_id:customerId,p_items:items,p_reminder_consent:consent,p_consent_source:consent?"explicit_cart_reminder_checkbox":null,p_expected_revision:body?.expected_revision??null});
      if(error){if(error.code==="40001")return reply(409,{error:"Your saved cart changed on another device. It has been refreshed; review before saving again."},origin);throw error;}
    }else if(action==="logout"){
      const hash=await digest(salt+":cart-session:"+sessionToken);
      const {error}=await service.from("digital_product_customer_sessions").update({revoked_at:new Date().toISOString()}).eq("token_hash",hash).is("revoked_at",null);if(error)throw error;
      return reply(200,{signed_out:true},origin);
    }else if(action!=="get")return reply(400,{error:"Unsupported cart action."},origin);
    return reply(200,await loadCart(service,customerId),origin);
  }catch(error){console.error("Digital cart operation failed",error?.message||error);return reply(500,{error:"The saved cart could not be updated. Please retry."},origin);}
});
