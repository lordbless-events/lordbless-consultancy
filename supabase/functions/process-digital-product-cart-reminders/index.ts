import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderDigitalEmail } from "../_shared/digitalEmail.ts";

const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),resend=Deno.env.get("RESEND_API_KEY");
const from=Deno.env.get("LORDBLESS_EMAIL_FROM"),salt=Deno.env.get("DIGITAL_CART_TOKEN_SALT"),cronSecret=Deno.env.get("DIGITAL_CART_CRON_SECRET");
const enabled=Deno.env.get("DIGITAL_CART_REMINDERS_ENABLED")==="true";
const hash=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
const esc=(value:unknown)=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const stableToken=async(eventId:string,purpose:string)=>hash(salt!+":cart-reminder-link:"+eventId+":"+purpose);
async function encryptionKey(){const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(salt!+":cart-reminder-message-snapshot:v1"));return crypto.subtle.importKey("raw",digest,{name:"AES-GCM"},false,["encrypt","decrypt"]);}
async function encryptSnapshot(value:unknown){const iv=crypto.getRandomValues(new Uint8Array(12)),key=await encryptionKey(),data=new TextEncoder().encode(JSON.stringify(value)),cipher=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},key,data));const all=new Uint8Array(iv.length+cipher.length);all.set(iv);all.set(cipher,iv.length);return btoa(String.fromCharCode(...all));}
async function decryptSnapshot(value:string){const all=Uint8Array.from(atob(value),c=>c.charCodeAt(0)),iv=all.slice(0,12),cipher=all.slice(12),key=await encryptionKey();return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv},key,cipher)));}

Deno.serve(async request=>{
  if(request.method!=="POST")return new Response("Method not allowed",{status:405});
  if(!cronSecret||cronSecret.length<32){console.error("Cart reminder processor missing configuration",["DIGITAL_CART_CRON_SECRET (must be at least 32 characters)"]);return new Response("Cart reminders are not configured",{status:503});}
  if(request.headers.get("authorization")!=="Bearer "+cronSecret)return new Response("Unauthorized",{status:401});
  const missing=[!url&&"SUPABASE_URL",!key&&"SUPABASE_SERVICE_ROLE_KEY",!resend&&"RESEND_API_KEY",!from&&"LORDBLESS_EMAIL_FROM",!salt&&"DIGITAL_CART_TOKEN_SALT"].filter(Boolean);
  if(salt&&salt.length<32)missing.push("DIGITAL_CART_TOKEN_SALT (must be at least 32 characters)");
  if(missing.length){console.error("Cart reminder processor missing configuration",missing);return new Response("Cart reminders are not configured",{status:503});}
  if(!enabled)return Response.json({enabled:false,claimed:0,accepted:0},{status:200});
  const service=createClient(url!,key!,{auth:{autoRefreshToken:false,persistSession:false}});
  try{
    const {data:settings,error:settingsError}=await service.from("digital_product_cart_settings").select("reminders_enabled,maximum_reminders").eq("id",true).single();
    if(settingsError)throw settingsError;
    if(settings?.reminders_enabled!==true)return Response.json({enabled:false,claimed:0,accepted:0},{status:200});
    const {data:claims,error:claimError}=await service.rpc("claim_digital_product_cart_reminders",{p_limit:50});if(claimError)throw claimError;
    let accepted=0,suppressed=0,failed=0;
    for(const claim of Array.isArray(claims)?claims:[]){
      try{
        const {data:cart,error:cartError}=await service.from("digital_product_carts").select("id,status,environment,reminder_consent,last_meaningful_activity_at,customer_id").eq("id",claim.cart_id).single();if(cartError)throw cartError;
        const {data:customer,error:customerError}=await service.from("digital_product_customers").select("email,email_verified_at").eq("id",cart.customer_id).single();if(customerError)throw customerError;
        const {data:lines,error:linesError}=await service.from("digital_product_cart_items").select("product_id,product_slug,product_name_snapshot,quantity,item_state").eq("cart_id",cart.id).in("item_state",["active","saved"]);if(linesError)throw linesError;
        const productIds=(lines||[]).map((line:any)=>line.product_id).filter(Boolean);
        const {data:products,error:productError}=productIds.length?await service.from("digital_products").select("id,slug,name,short_description,currency,price,promotional_price,product_type,delivery_method,published_at").in("id",productIds).eq("status","published").eq("is_test_product",false).lte("published_at",new Date().toISOString()):{data:[],error:null};
        if(productError)throw productError;
        const {data:assets,error:assetError}=productIds.length?await service.from("digital_product_assets").select("product_id").in("product_id",productIds).eq("asset_type","protected_file"):{data:[],error:null};if(assetError)throw assetError;
        const protectedIds=new Set((assets||[]).map((a:any)=>a.product_id));
        const byId=new Map((products||[]).filter((p:any)=>p.published_at&&p.product_type==="ready_made"&&p.delivery_method==="protected_download"&&Number(p.promotional_price??p.price)>0&&p.currency==="GHS"&&protectedIds.has(p.id)).map((p:any)=>[p.id,p]));
        const eligibleLines=(lines||[]).filter((line:any)=>byId.has(line.product_id));
        const eligible=cart.environment==="live"&&cart.reminder_consent===true&&customer.email_verified_at&&["active","saved","abandoned"].includes(cart.status)&&eligibleLines.length>0
          &&Date.now()-new Date(cart.last_meaningful_activity_at).getTime()>=Number(claim.stage_day)*86400000;
        if(!eligible){
          const {error}=await service.from("digital_product_cart_reminder_events").update({status:"suppressed",lease_expires_at:null,error_code:"eligibility_changed",updated_at:new Date().toISOString()}).eq("id",claim.event_id).eq("attempt_count",claim.attempt_count).eq("status","sending");
          if(error)throw error;suppressed++;continue;
        }
        const restore=await stableToken(claim.event_id,"restore"),unsubscribe=await stableToken(claim.event_id,"unsubscribe"),expiry=new Date(Date.now()+14*86400000).toISOString();
        const {error:tokenError}=await service.from("digital_product_cart_tokens").upsert([
          {cart_id:cart.id,token_hash:await hash(salt!+":cart-restore:"+restore),token_type:"restore",reminder_event_id:claim.event_id,expires_at:expiry},
          {cart_id:cart.id,token_hash:await hash(salt!+":cart-unsubscribe:"+unsubscribe),token_type:"unsubscribe",expires_at:new Date(Date.now()+3650*86400000).toISOString()},
        ],{onConflict:"token_hash",ignoreDuplicates:true});
        if(tokenError)throw tokenError;
        const base="https://lordblessconsultancy.com/digital-cart.html";
        const restoreUrl=base+"#restore="+encodeURIComponent(restore),unsubscribeUrl=base+"#unsubscribe="+encodeURIComponent(unsubscribe);
        const itemsHtml=eligibleLines.map((line:any)=>{const p=byId.get(line.product_id) as any;return "<li><strong>"+esc(p.name)+"</strong> × "+line.quantity+" · Current catalogue price "+esc(p.currency)+" "+Number(p.promotional_price??p.price??0).toFixed(2)+"</li>";}).join("");
        const basketTotal=eligibleLines.reduce((sum:number,line:any)=>{const p=byId.get(line.product_id) as any;return sum+Number(p.promotional_price??p.price??0)*line.quantity;},0);
        const mail=renderDigitalEmail({preheader:"Your saved digital product cart is ready to revisit.",heading:"Your saved cart",bodyHtml:"<p>You asked us to send a cart reminder. Your saved resources remain available for review; prices and availability may change.</p><ul>"+itemsHtml+"</ul><p>Current indicative GHS total: <strong>GHS "+basketTotal.toFixed(2)+"</strong></p><p><a href=\""+unsubscribeUrl+"\">Withdraw cart reminder permission</a></p>",textBody:"You requested a reminder for your saved cart. Current catalogue value is approximately GHS "+basketTotal.toFixed(2)+". Prices and availability may change. To stop reminders use: "+unsubscribeUrl,actionUrl:restoreUrl,actionLabel:"Return to my saved cart"});
        const desired={from,to:[customer.email],subject:"Your saved LORDBLESS digital cart",html:mail.html,text:mail.text};
        let snapshot=claim.encrypted_message_snapshot?await decryptSnapshot(claim.encrypted_message_snapshot):null;
        if(!snapshot){const encrypted=await encryptSnapshot(desired);const {error:snapshotError}=await service.from("digital_product_cart_reminder_events").update({encrypted_message_snapshot:encrypted}).eq("id",claim.event_id).eq("attempt_count",claim.attempt_count).eq("status","sending").gt("lease_expires_at",new Date().toISOString());if(snapshotError)throw snapshotError;const {data:event,error:eventError}=await service.from("digital_product_cart_reminder_events").select("encrypted_message_snapshot").eq("id",claim.event_id).single();if(eventError)throw eventError;if(!event?.encrypted_message_snapshot)throw new Error("Reminder lease expired before secure snapshot storage.");snapshot=await decryptSnapshot(event.encrypted_message_snapshot);}
        const {data:stillEligible,error:validationError}=await service.rpc("validate_digital_product_cart_reminder",{p_event_id:claim.event_id,p_attempt_count:claim.attempt_count});if(validationError)throw validationError;if(stillEligible!==true){await service.from("digital_product_cart_reminder_events").update({status:"suppressed",lease_expires_at:null,error_code:"eligibility_changed_before_send",updated_at:new Date().toISOString()}).eq("id",claim.event_id).eq("attempt_count",claim.attempt_count).eq("status","sending");suppressed++;continue;}
        const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+resend,"Content-Type":"application/json","Idempotency-Key":"lbc-cart-reminder-"+claim.event_id},body:JSON.stringify(snapshot)});
        if(!response.ok){const {error}=await service.rpc("complete_digital_product_cart_reminder",{p_event_id:claim.event_id,p_attempt_count:claim.attempt_count,p_accepted:false,p_provider_message_id:null,p_error_code:"resend_"+response.status});if(error)throw error;failed++;continue;}
        const provider=await response.json().catch(()=>({}));
        const {error:completeError}=await service.rpc("complete_digital_product_cart_reminder",{p_event_id:claim.event_id,p_attempt_count:claim.attempt_count,p_accepted:true,p_provider_message_id:typeof provider?.id==="string"?provider.id:null,p_error_code:null});if(completeError)throw completeError;
        accepted++;
      }catch(error){
        const {error:recordError}=await service.rpc("complete_digital_product_cart_reminder",{p_event_id:claim.event_id,p_attempt_count:claim.attempt_count,p_accepted:false,p_provider_message_id:null,p_error_code:"processor_error"}).catch((e:any)=>({error:e}));
        if(recordError)console.error("Cart reminder failure state could not be recorded",String(recordError.message||""));
        console.error("Cart reminder processing failed",String(error?.message||"").slice(0,200));failed++;
      }
    }
    return Response.json({enabled:true,claimed:Array.isArray(claims)?claims.length:0,provider_accepted:accepted,suppressed,failed});
  }catch(error){console.error("Cart reminder batch failed",String(error?.message||"").slice(0,200));return new Response("Reminder batch failed",{status:500});}
});
