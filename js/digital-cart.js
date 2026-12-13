(() => {
  "use strict";
  const cartKey = "lbc.digital-products.cart.v1", savedKey = "lbc.digital-products.saved.v1", sessionKey = "lbc.digital-products.customer-session.v1";
  const status = document.querySelector("[data-cart-status]");
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const read = key => { try { const result = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(result) ? result.filter(row => row && typeof row.slug === "string") : []; } catch { return []; } };
  let cart = read(cartKey).filter(row => Number.isInteger(row.quantity) && row.quantity > 0), saved = read(savedKey), products = [];
  let sessionToken = localStorage.getItem(sessionKey) || "", reminderConsent = false, catalogueLoaded = false, cartRevision = 0, pendingLinkAction = null;
  const amount = (n, currency) => currency + " " + Number(n || 0).toFixed(2);
  const safeCampaignUrl = raw => { if(typeof raw!=="string"||raw.startsWith("//")||raw.includes("\\")||/%5c|%2f%2f/i.test(raw)||/[\u0000-\u0020\u007f]/.test(raw))return "digital-products.html#products";try{const url=new URL(raw,location.origin);return url.origin===location.origin||url.protocol==="https:"?url.href:"digital-products.html#products";}catch{return "digital-products.html#products";} };
  const count = () => { const quantity=cart.reduce((sum,row)=>sum+row.quantity,0);const badge=document.querySelector("[data-cart-count]");if(badge)badge.textContent=String(quantity);const link=document.querySelector(".store-cart");if(link)link.setAttribute("aria-label",`Shopping cart, ${quantity} ${quantity===1?"item":"items"}`); };
  function persist() { localStorage.setItem(cartKey, JSON.stringify(cart)); localStorage.setItem(savedKey, JSON.stringify(saved)); count(); }
  const lookup = slug => products.find(row => row.slug === slug);
  const price = item => item.promotional_price ?? item.price;
  const cover = item => item.assets?.find(asset => asset.asset_type === "cover")?.url || "";
  const saveStatus = document.querySelector("[data-cart-save-status]");
  const linesForSync = () => [...cart.map(row => ({slug:row.slug,quantity:row.quantity,state:"active"})),...saved.map(row => ({slug:row.slug,quantity:row.quantity||1,state:"saved"}))];
  const callCart = (body, tokenValue = sessionToken) => lordblessSupabase.functions.invoke("manage-digital-product-cart", {body, ...(tokenValue ? {headers:{Authorization:"Bearer "+tokenValue}} : {})});
  let syncing = false;
  async function syncRemote() {
    if (!sessionToken) return false;
    if(syncing)return false;
    syncing=true;
    try {
    const {data,error}=await callCart({action:"save",items:linesForSync(),reminder_consent:reminderConsent,expected_revision:cartRevision});
    if (error) { if(error.status===409 || error.context?.status===409){const latest=await callCart({action:"get"});if(!latest.error)acceptRemote(latest.data);saveStatus.textContent="Your saved cart changed on another device. We refreshed the latest version; review before making further changes.";}else saveStatus.textContent="Your browser cart is current. The saved cart could not sync; please retry when connected.";return false; }
    cartRevision=Number(data?.cart?.revision||cartRevision);
    return true;
    } catch {saveStatus.textContent="Saved cart synchronisation failed. Please retry.";return false;} finally {syncing=false;}
  }
  function mergeRemote(remoteItems) {
    const merged = new Map();
    for (const item of remoteItems || []) merged.set(item.slug,{slug:item.slug,quantity:item.quantity||1,state:item.state||"active"});
    for (const item of linesForSync()) {
      const current=merged.get(item.slug);
      if (current) { current.quantity=Math.min(20,current.quantity+item.quantity); if(item.state==="active")current.state="active"; }
      else merged.set(item.slug,item);
    }
    cart=[...merged.values()].filter(item=>item.state==="active").map(({slug,quantity})=>({slug,quantity}));
    saved=[...merged.values()].filter(item=>item.state==="saved").map(({slug,quantity})=>({slug,quantity}));
    persist();
  }
  function acceptRemote(result) {
    sessionToken=result.session_token||sessionToken;
    if(sessionToken)localStorage.setItem(sessionKey,sessionToken);
    const remote=result.cart?.items||[];
    cartRevision=Number(result.cart?.revision||0);
    cart=remote.filter(item=>item.state==="active").map(({slug,quantity})=>({slug,quantity}));
    saved=remote.filter(item=>item.state==="saved").map(({slug,quantity})=>({slug,quantity}));
    reminderConsent=result.cart?.reminder_consent===true;
    document.querySelector('[name="reminder_consent"]').checked=reminderConsent;
    document.querySelector("[data-cart-signout]").hidden=false;
    persist();render();
  }
  document.querySelector("[data-cart-link-confirm]").addEventListener("click",async event=>{
    const button=event.currentTarget;if(!pendingLinkAction)return;button.disabled=true;
    try{
      if(pendingLinkAction.type==="restore"){
        const {data,error}=await callCart({action:"restore",restore_token:pendingLinkAction.token},"");if(error)throw error;
        acceptRemote(data);saveStatus.textContent="Your saved cart has been restored.";
      }else{
        const {data,error}=await callCart({action:"unsubscribe",unsubscribe_token:pendingLinkAction.token},"");if(error)throw error;
        reminderConsent=false;document.querySelector('[name="reminder_consent"]').checked=false;saveStatus.textContent=data?.message||"Cart reminders have been stopped.";
      }
      document.querySelector("[data-cart-link-action]").hidden=true;pendingLinkAction=null;
    }catch{saveStatus.textContent="This link could not be completed. To restore, verify your email above. To withdraw reminders, sign in to your saved cart and turn reminders off.";}
    finally{button.disabled=false;}
  });
  function card(row, isSaved) {
    const item = lookup(row.slug); if (!item) return "";
    return '<article class="cart-line"><a class="cart-line-cover" href="digital-products.html?product=' + encodeURIComponent(item.slug) + '">' + (cover(item) ? '<img src="' + esc(cover(item)) + '" alt="" loading="lazy">' : "") + '</a><div class="cart-line-info"><p class="product-category">' + esc(item.category_name || "Digital resource") + '</p><h3>' + esc(item.name) + '</h3><p>' + esc(item.short_description || "Digital product") + '</p><strong>' + (price(item) == null ? "Price on request" : amount(price(item), item.currency || "GHS")) + (isSaved ? "" : " · Qty " + row.quantity) + '</strong><p class="cart-availability">' + (item.direct_checkout_available && !item.is_test_product ? "Current catalogue item" : "Checkout is not currently available for this item.") + '</p><div class="cart-line-actions">' + (isSaved ? '<button data-move="' + esc(item.slug) + '">Move to cart</button>' : '<button data-save="' + esc(item.slug) + '">Save for later</button>') + '<button data-remove="' + esc(item.slug) + '" data-saved="' + isSaved + '">Remove</button></div></div></article>';
  }
  function render() {
    if(catalogueLoaded){cart = cart.filter(row => lookup(row.slug)); saved = saved.filter(row => lookup(row.slug));} persist();
    document.querySelector("[data-cart-layout]").hidden = cart.length === 0 && saved.length === 0;
    document.querySelector("[data-cart-empty]").hidden = cart.length !== 0 || saved.length !== 0;
    document.querySelector("[data-cart-lines]").innerHTML = cart.map(row => card(row, false)).join("");
    document.querySelector("[data-saved-lines]").innerHTML = saved.map(row => card(row, true)).join("");
    document.querySelector("[data-saved-section]").hidden = saved.length === 0;
    const rows = cart.map(row => ({row, item: lookup(row.slug)})).filter(x => x.item), currencies = [...new Set(rows.map(x => x.item.currency || "GHS"))];
    const total = rows.reduce((sum, x) => sum + Number(price(x.item) || 0) * x.row.quantity, 0);
    document.querySelector("[data-cart-totals]").innerHTML = rows.map(x => '<p class="cart-total-line"><span>' + esc(x.item.name) + ' × ' + x.row.quantity + '</span><strong>' + (price(x.item) == null ? "On request" : amount(price(x.item) * x.row.quantity, x.item.currency || "GHS")) + '</strong></p>').join("") + (rows.length ? '<p class="cart-total-final"><span>Current catalogue total</span><strong>' + (currencies.length === 1 ? amount(total, currencies[0]) : "Multiple currencies") + '</strong></p>' : saved.length ? "Saved-for-later resources are shown beside this summary." : "Your cart is empty.");
    document.querySelector("[data-cart-checkout]").disabled = cart.length === 0;
    const excluded = new Set([...cart, ...saved].map(row => row.slug));
    const related = products.filter(item => !excluded.has(item.slug) && !item.is_test_product && (item.is_featured || (rows[0] && item.category_id === rows[0].item.category_id))).slice(0, 4);
    document.querySelector("[data-cart-recommendations]").hidden = related.length === 0;
    document.querySelector("[data-recommendation-title]").textContent = rows.length ? "Complementary resources" : "Explore featured resources";
    document.querySelector("[data-recommendations]").innerHTML = related.map(item => '<article class="cart-recommendation">' + (cover(item) ? '<img src="' + esc(cover(item)) + '" alt="" loading="lazy">' : "") + '<h3>' + esc(item.name) + '</h3><p>' + esc(item.short_description || "") + '</p><strong>' + (price(item) == null ? "Price on request" : amount(price(item), item.currency || "GHS")) + '</strong><a href="digital-products.html?product=' + encodeURIComponent(item.slug) + '">View resource</a></article>').join("");
    status.textContent = cart.length ? cart.reduce((sum, row) => sum + row.quantity, 0) + " item(s) in your cart. Prices reflect the current catalogue." : "";
  }
  document.addEventListener("click", event => {
    if(syncing && event.target.closest("[data-save],[data-move],[data-remove]")){saveStatus.textContent="Cart is syncing. Please try again.";return;}
    const save = event.target.closest("[data-save]"), move = event.target.closest("[data-move]"), remove = event.target.closest("[data-remove]");
    if (save) { const row = cart.find(item => item.slug === save.dataset.save); if (row) { saved = [...saved.filter(item => item.slug !== row.slug), {slug:row.slug,quantity:row.quantity}]; cart = cart.filter(item => item.slug !== row.slug); render(); void syncRemote(); } }
    if (move) { const row = saved.find(item => item.slug === move.dataset.move); if (row && !cart.some(item => item.slug === row.slug)) cart.push({slug:row.slug,quantity:row.quantity}); saved = saved.filter(item => item.slug !== move.dataset.move); render(); void syncRemote(); }
    if (remove) { if (remove.dataset.saved === "true") saved = saved.filter(item => item.slug !== remove.dataset.remove); else cart = cart.filter(item => item.slug !== remove.dataset.remove); render(); void syncRemote(); }
  });
  document.querySelector("[data-cart-save-form]").addEventListener("submit",async event=>{
    event.preventDefault();const form=event.currentTarget,button=form.querySelector("[type=submit]"),values=new FormData(form);
    button.disabled=true;saveStatus.textContent="Sending an email verification code…";
    try {const {data,error}=await lordblessSupabase.functions.invoke("save-digital-product-cart",{body:{email:values.get("email"),items:linesForSync(),reminder_consent:values.get("reminder_consent")==="on"}});if(error)throw error;document.querySelector("[data-cart-code-form]").hidden=false;saveStatus.textContent=data?.message||"Check your email for a verification code.";document.querySelector('[data-cart-code-form] input[name="code"]').focus();}
    catch {saveStatus.textContent="We could not start email verification. Please try again later.";}finally{button.disabled=false;}
  });
  document.querySelector("[data-cart-code-form]").addEventListener("submit",async event=>{
    event.preventDefault();const form=event.currentTarget,button=form.querySelector("[type=submit]");button.disabled=true;saveStatus.textContent="Verifying your email and restoring your cart…";
    try {const email=document.querySelector('[data-cart-save-form] input[name="email"]').value.trim().toLowerCase();const code=new FormData(form).get("code");const {data,error}=await callCart({action:"verify",email,code},"");if(error)throw error;acceptRemote(data);saveStatus.textContent="Email verified. Your saved cart is available on this device.";form.hidden=true;}
    catch {saveStatus.textContent="That code could not be verified. Check it or request another email code.";}finally{button.disabled=false;}
  });
  document.querySelector('[name="reminder_consent"]').addEventListener("change",event=>{
    if(!sessionToken)return;const checkbox=event.currentTarget;if(syncing){checkbox.checked=reminderConsent;return;}const previous=reminderConsent;reminderConsent=checkbox.checked;checkbox.disabled=true;void syncRemote().then(ok=>{if(ok){saveStatus.textContent=reminderConsent?"Reminder preference saved. Automated sending may be disabled.":"Cart reminder permission withdrawn.";}else{const requested=reminderConsent;reminderConsent=previous;checkbox.checked=previous;saveStatus.textContent="Reminder preference was not confirmed. Refresh and retry.";} }).finally(()=>{checkbox.disabled=false;});
  });
  document.querySelector("[data-cart-signout]").addEventListener("click",async()=>{
    try {await callCart({action:"logout"});}catch{}
    localStorage.removeItem(sessionKey);sessionToken="";document.querySelector("[data-cart-signout]").hidden=true;saveStatus.textContent="Signed out on this device. Your browser cart remains available.";
  });
  document.querySelector("[data-cart-checkout]").addEventListener("click", () => {const panel=document.querySelector("[data-cart-review]");const lines=cart.map(row=>({row,item:lookup(row.slug)}));const invalid=lines.some(x=>!x.item||x.item.is_test_product||x.item.price==null||x.item.currency!=="GHS"||!x.item.direct_checkout_available);if(!lines.length||invalid){panel.hidden=false;panel.textContent=lines.length?"One or more products are unavailable for secure multi-product checkout. No order or payment was created.":"Add at least one product before reviewing an order.";return;}const total=lines.reduce((sum,x)=>sum+Number(price(x.item))*x.row.quantity,0);panel.hidden=false;panel.innerHTML="<h3>Multi-product order prepared for review</h3>"+lines.map(x=>"<p>"+esc(x.item.name)+" &times; "+x.row.quantity+" = GHS "+(Number(price(x.item))*x.row.quantity).toFixed(2)+"</p>").join("")+"<p><strong>Current catalogue total: GHS "+total.toFixed(2)+"</strong></p><p>Live checkout is disabled. This review created no order and initiated no payment.</p>";panel.scrollIntoView({behavior:"smooth",block:"nearest"});});
  document.querySelector(".store-menu").addEventListener("click", event => { const open = event.currentTarget.getAttribute("aria-expanded") !== "true"; event.currentTarget.setAttribute("aria-expanded", String(open)); document.querySelector(".store-header nav").classList.toggle("is-open", open); });
  async function init(){
    const hash=location.hash;
    if(hash.startsWith("#unsubscribe=")){
      const unsubscribeToken=decodeURIComponent(hash.slice(13));history.replaceState(null,"",location.pathname+location.search);pendingLinkAction={type:"unsubscribe",token:unsubscribeToken};
      document.querySelector(".lbc-cart-account details").open=true;
      document.querySelector("[data-cart-link-message]").textContent="Confirm that you want to stop cart reminder emails. This will not affect order or delivery messages.";document.querySelector("[data-cart-link-confirm]").textContent="Stop cart reminders";document.querySelector("[data-cart-link-action]").hidden=false;
    }else if(hash.startsWith("#restore=")){
      const restoreToken=decodeURIComponent(hash.slice(9));history.replaceState(null,"",location.pathname+location.search);pendingLinkAction={type:"restore",token:restoreToken};
      document.querySelector(".lbc-cart-account details").open=true;
      document.querySelector("[data-cart-link-message]").textContent="Continue to restore your saved cart on this device.";document.querySelector("[data-cart-link-confirm]").textContent="Restore saved cart";document.querySelector("[data-cart-link-action]").hidden=false;
    }else if(sessionToken){
      const {data,error}=await callCart({action:"get"});if(error){localStorage.removeItem(sessionKey);sessionToken="";}else acceptRemote(data);
    }
    const {data,error}=await lordblessSupabase.functions.invoke("get-digital-storefront",{body:{}});
    if(error)throw error;products=Array.isArray(data?.products)?data.products:[];catalogueLoaded=true;
    const campaigns=Array.isArray(data?.campaigns)?data.campaigns.filter(x=>x.placements?.includes("cart")&&x.campaign_type!=="announcement"):[];const metricKey="lbc.digital-products.metrics-session.v1";let metricSession=localStorage.getItem(metricKey);if(!metricSession){metricSession=crypto.randomUUID();localStorage.setItem(metricKey,metricSession);}const campaignHost=document.querySelector("[data-cart-campaign-placement]");campaignHost.hidden=!campaigns.length;campaignHost.addEventListener("click",event=>{const link=event.target.closest("[data-campaign-link]");if(link)void lordblessSupabase.functions.invoke("record-digital-product-campaign-event",{body:{campaign_id:link.dataset.campaignLink,event_type:"click",placement:"cart",anonymous_session_id:metricSession}});});campaigns.forEach(c=>{const key="lbc.digital-products.campaign-view."+c.id+".cart";if(!sessionStorage.getItem(key)){sessionStorage.setItem(key,"1");void lordblessSupabase.functions.invoke("record-digital-product-campaign-event",{body:{campaign_id:c.id,event_type:"impression",placement:"cart",anonymous_session_id:metricSession}});}});campaignHost.innerHTML=campaigns.map(c=>{const product=products.find(p=>p.id===c.product_id),image=c.banner_url||cover(product||{}),raw=c.destination_url||(product?"digital-products.html?product="+encodeURIComponent(product.slug):"digital-products.html#products"),url=safeCampaignUrl(raw);return '<a class="store-campaign-card" href="'+esc(url)+'" data-campaign-link="'+esc(c.id)+'" data-campaign-placement="cart">'+(image?'<img src="'+esc(image)+'" alt="" loading="lazy">':'')+'<span class="campaign-copy"><strong>'+esc(c.title)+'</strong><span>'+esc(c.body||"")+'</span><b>Explore &rarr;</b></span></a>';}).join("");
    const promotions=Array.isArray(data?.promotions)?data.promotions:[];
    const promotionsHost=document.querySelector("[data-cart-promotions]");
    const activePromotions=promotions.filter(p=>products.some(item=>item.id===p.product_id&&!item.is_test_product));
    promotionsHost.hidden=!activePromotions.length;
    promotionsHost.innerHTML=activePromotions.map(p=>{const product=products.find(item=>item.id===p.product_id);return '<a class="store-promotion" href="digital-products.html?product='+encodeURIComponent(product.slug)+'" data-promotion-product="'+esc(p.product_id)+'">'+(p.banner_url?'<img src="'+esc(p.banner_url)+'" alt="" loading="lazy">':'')+'<span>'+esc(p.title)+'</span><strong>Explore offer <span aria-hidden="true">→</span></strong></a>';}).join("");
    render();
  }
  void init().catch(()=>{status.textContent="The catalogue or saved-cart service is unavailable. Your browser cart remains stored; refresh to try again.";});
})();
