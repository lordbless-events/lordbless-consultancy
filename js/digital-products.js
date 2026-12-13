(() => {
  "use strict";
  const productsHost = document.querySelector("[data-products]");
  const categoriesHost = document.querySelector("[data-categories]");
  const promotionsHost = document.querySelector("[data-promotions]");
  const statusHost = document.querySelector("[data-store-status]");
  const liveCheckoutApproved = false;
  const quoteParams=new URLSearchParams(location.search);const state = { categories: [], products: [], promotions: [], campaigns: [], announcementIndex:0, announcementTimer:null, announcementPaused:false, category: "all", query: "", cart: [], gatewayEnvironment: "unknown", quotationReference:quoteParams.get("quotation")||"", quotationToken:quoteParams.get("token")||"", acceptedQuotation:null };
  if(state.quotationReference||state.quotationToken){const cleanUrl=new URL(location.href);cleanUrl.searchParams.delete("quotation");cleanUrl.searchParams.delete("token");history.replaceState(null,"",cleanUrl);}
  const money = (amount, currency) => `${currency || "GHS"} ${Number(amount || 0).toFixed(2)}`;
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const cartKey = "lbc.digital-products.cart.v1";
  try { state.cart = JSON.parse(localStorage.getItem(cartKey) || "[]").filter(item => item && typeof item.slug === "string" && Number.isInteger(item.quantity) && item.quantity > 0); } catch { state.cart = []; }
  function saveCart() { localStorage.setItem(cartKey, JSON.stringify(state.cart)); const quantity=state.cart.reduce((n,item)=>n+item.quantity,0);const badge=document.querySelector("[data-cart-count]");if(badge)badge.textContent=String(quantity);document.querySelector(".store-cart")?.setAttribute("aria-label",`Shopping cart, ${quantity} ${quantity===1?"item":"items"}`); }
  function imageUrl(asset) { return asset?.url || ""; }
  function canCheckout(product) { return liveCheckoutApproved && state.gatewayEnvironment === "live" && product?.direct_checkout_available === true; }
  function canAddToCart(product) { return !!product && product.is_test_product !== true && product.product_type === "ready_made" && product.delivery_method === "protected_download" && Number(product.price)>0 && product.currency === "GHS"; }
  async function load() {
    try {
      const { data, error } = await lordblessSupabase.functions.invoke("get-digital-storefront", { body: {} });
      if (error) throw error;
      state.gatewayEnvironment = data?.gateway_environment || "unknown";
      const mode = document.querySelector("[data-store-mode]"); if (mode) { mode.hidden = state.gatewayEnvironment !== "test"; }
      state.categories = Array.isArray(data?.categories) ? data.categories : [];
      state.products = Array.isArray(data?.products) ? data.products : [];
      state.promotions = Array.isArray(data?.promotions) ? data.promotions : [];
      state.campaigns = Array.isArray(data?.campaigns) ? data.campaigns : [];
      statusHost.textContent = state.products.length ? `${state.products.length} published product${state.products.length === 1 ? "" : "s"} available.` : "Our digital resources are being prepared. Please check back soon.";
      renderPromotions(); renderCampaigns(); renderCategories(); renderProducts();
      const slug = new URLSearchParams(location.search).get("product");
      const product = slug && state.products.find(item => item.slug === slug);
      if (product) showProduct(product);
      const returnedReference = new URLSearchParams(location.search).get("reference");
      if (returnedReference) {
        const recoveryForm = document.querySelector("[data-recovery-form]");
        recoveryForm.elements.reference.value = returnedReference;
        const returnedEmail = sessionStorage.getItem("lbc.digital-products.return-email");
        if (returnedEmail) { recoveryForm.elements.email.value = returnedEmail; sessionStorage.removeItem("lbc.digital-products.return-email"); }
        const recoveryDetails = document.querySelector(".recovery-disclosure");
        recoveryDetails.open = true;
        const returnStatus = document.querySelector("[data-order-return-status]");
        returnStatus.hidden = false;
        returnStatus.textContent = "Checking your payment with our secure records\u2026";
        try {
          const { data: payment, error: statusError } = await lordblessSupabase.functions.invoke("check-digital-order-status", { body: { reference: returnedReference } });
          if (statusError) throw statusError;
          if (payment?.state === "verified") returnStatus.textContent = payment.environment === "test" ? "Test payment verified. No real payment was received. Request a recovery code below for the test receipt and harmless test file." : "Payment verified. Your receipt is available after purchaser verification below.";
          else if (payment?.state === "unsuccessful") returnStatus.textContent = "This payment was not completed. No receipt or product access has been issued.";
          else if (payment?.state === "not_found") returnStatus.textContent = "We could not find a payment for that reference. Check it against your Paystack confirmation.";
          else returnStatus.textContent = "Payment verification is still pending. You can check again shortly or contact support.";
        } catch { returnStatus.textContent = "Payment verification is not available right now. Please try again shortly; the browser return alone does not confirm payment."; }
        recoveryForm.scrollIntoView({ block: "center" });
      }
      if(state.quotationReference&&state.quotationToken){const section=document.querySelector("[data-quotation-acceptance]");section.hidden=false;section.scrollIntoView({block:"start"});}
      if (new URLSearchParams(location.search).get("checkout") === "1") openCheckout();
    } catch (error) {
      statusHost.textContent = "Our digital catalogue is temporarily unavailable. Please try again later.";
    }
  }
  function renderPromotions() {
    if (!promotionsHost) return;
    promotionsHost.hidden = !state.promotions.length;
    promotionsHost.innerHTML = state.promotions.map(item => `<a class="store-promotion" href="#products" data-promotion-product="${escape(item.product_id)}"><img src="${escape(item.banner_url || "")}" alt="" loading="lazy"><span>${escape(item.title)}</span><strong>Explore offer <span aria-hidden="true">&rarr;</span></strong></a>`).join("");
  }
  function recordCampaign(campaignId,eventType,placement) {
    try { const viewedKey="lbc.digital-products.campaign-view."+campaignId+"."+placement;if(eventType==="impression"&&sessionStorage.getItem(viewedKey))return;if(eventType==="impression")sessionStorage.setItem(viewedKey,"1");let sid=localStorage.getItem("lbc.digital-products.metrics-session.v1"); if(!sid){sid=crypto.randomUUID();localStorage.setItem("lbc.digital-products.metrics-session.v1",sid);}
      void lordblessSupabase.functions.invoke("record-digital-product-campaign-event",{body:{campaign_id:campaignId,event_type:eventType,placement,anonymous_session_id:sid}});
    } catch { /* Analytics storage is optional and contains no customer identity. */ }
  }
  function safeCampaignUrl(campaign) {
    const product=state.products.find(item=>item.id===campaign.product_id);
    const fallback=product?"digital-products.html?product="+encodeURIComponent(product.slug):"#products";
    const raw=campaign.destination_url||fallback;
    if(typeof raw!=="string"||raw.startsWith("//")||raw.includes("\\")||/%5c|%2f%2f/i.test(raw)||/[\u0000-\u0020\u007f]/.test(raw))return "#products";
    try { const parsed=new URL(raw,location.origin); return parsed.origin===location.origin||parsed.protocol==="https:"?parsed.href:"#products"; } catch { return "#products"; }
  }
  function campaignCard(campaign,placement) {
    const product=state.products.find(item=>item.id===campaign.product_id);
    const image=campaign.banner_url||imageUrl(product?.assets?.find(asset=>asset.asset_type==="cover"));
    recordCampaign(campaign.id,"impression",placement);
    return `<a class="store-campaign-card" href="${escape(safeCampaignUrl(campaign))}" data-campaign-link="${escape(campaign.id)}" data-campaign-placement="${escape(placement)}">${image?`<img src="${escape(image)}" alt="" loading="lazy">`:""}<span class="campaign-copy"><strong>${escape(campaign.title)}</strong>${campaign.body?`<span>${escape(campaign.body)}</span>`:""}${product?`<small>${escape(product.name)} · ${money(product.promotional_price??product.price,product.currency)}</small>`:""}<b>Explore <span aria-hidden="true">→</span></b></span></a>`;
  }
  function renderCampaigns() {
    const announcements=state.campaigns.filter(item=>item.campaign_type==="announcement"&&item.placements?.includes("storefront"));
    const strip=document.querySelector("[data-announcement]");
    strip.hidden=!announcements.length;
    if(announcements.length){
      const current=announcements[state.announcementIndex%announcements.length];
      const link=strip.querySelector("[data-announcement-link]");link.href=safeCampaignUrl(current);link.dataset.campaignLink=current.id;link.dataset.campaignPlacement="storefront";
      strip.querySelector("[data-announcement-title]").textContent=current.title;strip.querySelector("[data-announcement-body]").textContent=current.body||"";
      strip.querySelector("[data-announcement-prev]").hidden=announcements.length<2;strip.querySelector("[data-announcement-next]").hidden=announcements.length<2;strip.querySelector("[data-announcement-pause]").hidden=announcements.length<2;
      recordCampaign(current.id,"impression","storefront");
      if(announcements.length>1&&!state.announcementTimer&&!matchMedia("(prefers-reduced-motion: reduce)").matches)state.announcementTimer=setInterval(()=>{if(!state.announcementPaused){state.announcementIndex=(state.announcementIndex+1)%announcements.length;renderCampaigns();}},8000);
    }
    strip.querySelector("[data-announcement-prev]").onclick=()=>{state.announcementIndex=(state.announcementIndex+announcements.length-1)%announcements.length;renderCampaigns();};
    strip.querySelector("[data-announcement-next]").onclick=()=>{state.announcementIndex=(state.announcementIndex+1)%announcements.length;renderCampaigns();};
    strip.querySelector("[data-announcement-pause]").onclick=event=>{state.announcementPaused=!state.announcementPaused;event.currentTarget.textContent=state.announcementPaused?"Resume":"Pause";event.currentTarget.setAttribute("aria-label",state.announcementPaused?"Resume announcement rotation":"Pause announcement rotation");};
    document.querySelectorAll("[data-campaign-placement]").forEach(host=>{const placement=host.dataset.campaignPlacement;const rows=state.campaigns.filter(item=>item.placements?.includes(placement)&&item.campaign_type!=="announcement").slice(0,4);host.hidden=!rows.length;host.innerHTML=rows.map(item=>campaignCard(item,placement)).join("");});
  }
  document.addEventListener("click",event=>{const link=event.target.closest("[data-campaign-link]");if(link)recordCampaign(link.dataset.campaignLink,"click",link.dataset.campaignPlacement||"storefront");});
  window.LBCDigitalCampaigns={render:renderCampaigns};
  function renderCategories() {
    categoriesHost.innerHTML = `<button type="button" data-category="all" aria-pressed="${state.category === "all"}">All products</button>${state.categories.map(item => `<button type="button" data-category="${escape(item.id)}" aria-pressed="${state.category === item.id}">${escape(item.name)}</button>`).join("")}`;
  }
  function visibleProducts() {
    return state.products.filter(item => (state.category === "all" || item.category_id === state.category) && (!state.query || `${item.name} ${item.short_description} ${item.description}`.toLowerCase().includes(state.query)));
  }
  function renderProducts() {
    const products = visibleProducts();
    if (!products.length) { productsHost.replaceChildren(); statusHost.textContent = state.products.length ? "No products match your selection." : "Our digital resources are being prepared. Please check back soon."; return; }
    statusHost.textContent = `${products.length} product${products.length === 1 ? "" : "s"} match your selection.`;
    productsHost.innerHTML = products.map(item => {
      const cover = item.assets?.find(asset => asset.asset_type === "cover");
      const url = imageUrl(cover);
      const category = state.categories.find(row => row.id === item.category_id)?.name || "Digital resource";
      const actual = item.promotional_price ?? item.price;
      const buttonText = canAddToCart(item) ? "Add to cart" : item.product_type === "personalised" ? "Request personalisation" : "Request details";
      const newArrival = item.published_at && (Date.now() - new Date(item.published_at).getTime()) < 30 * 86400000;
      const badge = item.is_test_product ? "TEST PRODUCT" : item.promotional_price != null ? "Promotion" : newArrival ? "New arrival" : "";
      return `<article class="product-card"><a class="product-cover" href="digital-products.html?product=${encodeURIComponent(item.slug)}" aria-label="View ${escape(item.name)}">${badge ? `<span class="product-badge">${badge}</span>` : ""}${url ? `<img src="${escape(url)}" alt="${escape(item.name)} cover" loading="lazy">` : `<span class="cover-fallback">${escape(category)}</span>`}</a><div class="product-info"><span class="product-category">${escape(category)}</span><h3><a href="digital-products.html?product=${encodeURIComponent(item.slug)}">${escape(item.name)}</a></h3><p>${escape(item.short_description)}</p><span class="product-meta">${escape(item.format || (item.product_type === "software" ? "Digital solution" : "Digital product"))}</span>${item.software_compatibility?`<span class="product-meta">Compatibility: ${escape(item.software_compatibility)}</span>`:""}${/^https:\/\//i.test(item.demo_url||"")?`<a class="product-demo-link" href="${escape(item.demo_url)}" target="_blank" rel="noopener noreferrer">View demonstration</a>`:""}<div class="product-price">${actual == null ? "Request a quotation" : `${money(actual,item.currency)}${item.promotional_price != null ? ` <del>${money(item.price,item.currency)}</del>` : ""}`}</div><button type="button" class="store-button" data-product-action="${escape(item.slug)}">${buttonText}</button></div></article>`;
    }).join("");
  }
  function showProduct(product) {
    const dialog = document.createElement("dialog");
    const assets = (product.assets || []).filter(asset => asset.asset_type === "cover" || asset.asset_type === "preview");
    dialog.className = "product-detail-dialog";
    dialog.innerHTML = `<form method="dialog"><button class="checkout-close" aria-label="Close product details">\u00d7</button></form><p class="store-kicker">${escape(state.categories.find(row=>row.id===product.category_id)?.name || "DIGITAL PRODUCT")}</p><h2>${escape(product.name)}${product.is_test_product ? " (TEST PRODUCT)" : ""}</h2><p>${escape(product.description || product.short_description)}</p>${product.software_compatibility?`<p class="product-meta">Compatibility: ${escape(product.software_compatibility)}</p>`:""}<div class="product-previews">${assets.map(asset => `<img src="${escape(imageUrl(asset))}" alt="${escape(asset.display_name || product.name)} preview" loading="lazy">`).join("")}</div>${/^https:\/\//i.test(product.demo_url||"")?`<p><a href="${escape(product.demo_url)}" target="_blank" rel="noopener noreferrer">Open product demonstration â†—</a></p>`:""}<p class="product-price">${product.promotional_price != null ? money(product.promotional_price,product.currency) : product.price == null ? "Request a quotation" : money(product.price,product.currency)}</p><button class="store-button" type="button" data-detail-action>${canAddToCart(product) ? "Add to cart" : product.product_type === "personalised" ? "Request personalisation" : "Request details"}</button>`;
    document.body.append(dialog); dialog.showModal(); dialog.addEventListener("close", () => { dialog.remove(); const url = new URL(location.href); url.searchParams.delete("product"); history.replaceState(null,"",url); });
    dialog.querySelector("[data-detail-action]").addEventListener("click", () => { dialog.close(); addToCart(product); });
  }
  function requestProduct(product) {
    const form=document.querySelector("[data-request-form]");
    form.elements.product_slug.value=product.slug;
    form.closest("details").open=true;
    form.elements.type.value=product.product_type === "software" ? "software" : product.product_type === "personalised" ? "personalised" : "other";
    form.elements.specifications.value=`Product: ${product.name}\n\n`;
    document.querySelector("#request").scrollIntoView(); form.elements.specifications.focus({preventScroll:true});
  }
  let addingToCart = false;
  async function addToCart(product) {
    if (!canAddToCart(product)) { requestProduct(product); return; }
    if (addingToCart) return;
    const token = localStorage.getItem("lbc.digital-products.customer-session.v1");
    if (token) {
      addingToCart = true;
      try {
        const call = body => lordblessSupabase.functions.invoke("manage-digital-product-cart", {body, headers:{Authorization:"Bearer "+token}});
        const current = await call({action:"get"});
        if (current.error) throw current.error;
        const remote = current.data?.cart;
        const lines = (remote?.items || []).map(({slug,quantity,state})=>({slug,quantity,state}));
        const existing = lines.find(row=>row.slug===product.slug);
        if(existing){existing.quantity=existing.state==="saved"?existing.quantity:Math.min(20,existing.quantity+1);existing.state="active";}
        else {if(lines.length>=40) throw new Error("Cart limit reached");lines.push({slug:product.slug,quantity:1,state:"active"});}
        const result = await call({action:"save",items:lines,expected_revision:remote?.revision??0,reminder_consent:remote?.reminder_consent===true});
        if(result.error) throw result.error;
        const items=result.data?.cart?.items;
        if(!Array.isArray(items)) throw new Error("Cart response unavailable");
        state.cart=items.filter(row=>row.state==="active").map(({slug,quantity})=>({slug,quantity}));
        localStorage.setItem("lbc.digital-products.saved.v1",JSON.stringify(items.filter(row=>row.state==="saved").map(({slug,quantity})=>({slug,quantity}))));
        saveCart();statusHost.textContent=product.name+" added to your saved cart.";
      } catch {statusHost.textContent="Your saved cart could not be updated. Open your cart, refresh and try again.";}
      finally {addingToCart=false;}
      return;
    }
    const found = state.cart.find(item => item.slug === product.slug);
    if (found) found.quantity = Math.min(20, found.quantity + 1); else if(state.cart.length < 20) state.cart.push({ slug: product.slug, quantity: 1 });
    saveCart();
    statusHost.textContent = `${product.name} added to your cart. You can keep browsing or open your cart when ready.`;
  }

  function openCheckout() {
    const cart = document.querySelector("[data-checkout]");
    if(state.gatewayEnvironment === "unknown"){statusHost.textContent="Catalogue unavailable. Please refresh and try again.";return;}
    const rows = state.cart.map(line => { const p = state.products.find(row => row.slug === line.slug); return canCheckout(p) ? { ...line, product: p, total: Number(p.promotional_price ?? p.price) * line.quantity } : null; }).filter(Boolean);
    if (!rows.length) { statusHost.textContent = state.cart.length ? "Your cart is saved, but online checkout is not currently available for these items. Contact our team for payment arrangements." : "Your cart is empty. Select a product first."; closeCheckout(); return; }
    document.querySelector("[data-checkout-summary]").innerHTML = `${rows.map(row => `<div class="checkout-summary-row"><span>${escape(row.product.name)}${row.product.is_test_product?" (TEST)":""} \u00d7 ${row.quantity} <button type="button" data-remove-line="${escape(row.slug)}">Remove</button></span><strong>${money(row.total,row.product.currency)}</strong></div>`).join("")}<div class="checkout-summary-row"><strong>Total</strong><strong>${money(rows.reduce((sum,row)=>sum+row.total,0),"GHS")}</strong></div>`;
    cart.querySelectorAll("[data-remove-line]").forEach(button=>button.onclick=()=>{state.cart=state.cart.filter(line=>line.slug!==button.dataset.removeLine);saveCart();openCheckout();}); cart.hidden = false; document.body.style.overflow = "hidden";
  }
  function closeCheckout() { document.querySelector("[data-checkout]").hidden = true; document.body.style.overflow = ""; }
  categoriesHost.addEventListener("click", event => { const button = event.target.closest("[data-category]"); if (!button) return; state.category = button.dataset.category; renderCategories(); renderProducts(); });
  productsHost.addEventListener("click", event => { const button = event.target.closest("[data-product-action]"); if (button) { const product = state.products.find(item => item.slug === button.dataset.productAction); if(product) addToCart(product); } });
  promotionsHost?.addEventListener("click", event => { const link = event.target.closest("[data-promotion-product]"); if (!link) return; const product = state.products.find(item => item.id === link.dataset.promotionProduct); if (product) { event.preventDefault(); showProduct(product); } });
  document.querySelector("[data-product-search]").addEventListener("input", event => { state.query = event.target.value.trim().toLowerCase(); renderProducts(); });
  document.querySelector("[data-close-checkout]").addEventListener("click", closeCheckout);
  document.querySelector("[data-checkout]").addEventListener("click", event => { if (event.target === event.currentTarget) closeCheckout(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape" && !document.querySelector("[data-checkout]").hidden) closeCheckout(); });
  document.querySelector(".store-menu").addEventListener("click", event => { const open = event.currentTarget.getAttribute("aria-expanded") !== "true"; event.currentTarget.setAttribute("aria-expanded",String(open)); document.querySelector(".store-header nav").classList.toggle("is-open",open); });
  document.querySelector("[data-request-form]").addEventListener("submit", async event => {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector("[type=submit]"); const message = form.querySelector("[data-request-status]"); button.disabled = true; message.textContent = "Sending your request\u2026";
    try { const values = new FormData(form); const { data, error } = await lordblessSupabase.functions.invoke("submit-digital-product-request", { body: { name: values.get("name"), email: values.get("email"), phone: values.get("phone"), type: values.get("type"), specifications: values.get("specifications"), product_slug: values.get("product_slug") || undefined } }); if (error) throw error; message.textContent = `Request received${data?.reference ? ` (${data.reference})` : ""}. Our team will follow up with a quotation.`; form.reset(); } catch (error) { message.textContent = "Request could not be sent. Please try again or contact our team."; } finally { button.disabled = false; }
  });
  document.querySelector("[data-recovery-form]").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("[type=submit]");
    const message = form.querySelector("[data-recovery-status]");
    const codeLabel = form.querySelector("[data-recovery-code-label]");
    const resetButton = form.querySelector("[data-recovery-reset]");
    const result = document.querySelector("[data-recovery-result]");
    const values = new FormData(form);
    const reference = String(values.get("reference") || "").trim();
    const email = String(values.get("email") || "").trim().toLowerCase();
    button.disabled = true;
    result.innerHTML = "";
    try {
      if (codeLabel.hidden) {
        button.textContent = "Requesting recovery code\u2026";
        const { data, error } = await lordblessSupabase.functions.invoke("request-digital-order-recovery", { body: { reference, email } });
        if (error) throw error;
        codeLabel.hidden = false;
        resetButton.hidden = false;
        form.elements.reference.closest("label").hidden = true;
        form.elements.email.closest("label").hidden = true;
        form.elements.code.required = true;
        form.elements.reference.readOnly = true;
        form.elements.email.readOnly = true;
        button.textContent = "Verify code and retrieve purchase";
        message.textContent = data?.message || "If a completed purchase matches those details, a recovery code will be emailed shortly.";
        form.elements.code.focus();
        return;
      }
      button.textContent = "Verifying\u2026";
      const { data, error } = await lordblessSupabase.functions.invoke("verify-digital-order", {
        body: { reference, email, code: String(values.get("code") || "").trim() },
      });
      if (error) throw error;
      if (data?.status !== "paid") throw new Error(data?.error || "The purchase could not be verified.");
      const receipt = data.receipt || {};
      const isTest = data.environment === "test" || receipt.environment === "test";
      message.textContent = isTest ? "Test payment verified. No real money was received; test purchases do not unlock commercial files." : "Payment verified. Your receipt and available downloads are ready.";
      window.LBCDigitalReceipt.mount(result, receipt, {environment:data.environment,paid_at:data.paid_at,order_reference:data.order_reference,customer_name:data.customer_name,customer_email:email});
      const deliveryList=document.createElement("div");deliveryList.className="recovery-deliveries";(data.products||[]).forEach(product=>{const card=document.createElement("article");card.className="recovery-download";if(product.cover_url){const image=document.createElement("img");image.className="recovery-product-cover";image.src=product.cover_url;image.alt=String(product.name||"Product")+" cover";image.loading="lazy";card.append(image);}const title=document.createElement("strong");title.textContent=String(product.name||"Digital product")+" \u00d7 "+Number(product.quantity||1)+(product.format?" \u00b7 "+product.format:"");card.append(title);(product.files||[]).forEach(file=>{const link=document.createElement("a");link.href=file.url;link.rel="noopener";link.target="_blank";link.textContent="Download "+String(file.name||"product")+" \u00b7 signed link expires in "+Math.floor(Number(file.expires_in_seconds||300)/60)+" minutes"+(file.file_size_bytes==null?"":" \u00b7 "+(Number(file.file_size_bytes)/1048576).toFixed(2)+" MB");card.append(link);});deliveryList.append(card);});result.append(deliveryList);      const purchasedSlugs=new Set((data.products||[]).map(item=>item.slug).filter(Boolean));const related=state.products.filter(item=>!purchasedSlugs.has(item.slug)&&!item.is_test_product&&(item.is_featured||(data.products||[]).some(p=>state.products.find(x=>x.slug===p.slug)?.category_id===item.category_id))).slice(0,4);if(related.length){const section=document.createElement("section");section.className="recovery-recommendations";const heading=document.createElement("h3");heading.textContent="Explore related resources";section.append(heading);related.forEach(item=>{const link=document.createElement("a");link.href="digital-products.html?product="+encodeURIComponent(item.slug);link.textContent=item.name+" - "+String(item.short_description||"View this resource");section.append(link);});result.append(section);}const deliveryCampaign=document.createElement("div");deliveryCampaign.className="store-campaign-placement";deliveryCampaign.dataset.campaignPlacement="delivery";deliveryCampaign.hidden=true;result.append(deliveryCampaign);window.LBCDigitalCampaigns?.render();;      form.elements.code.value = "";
      codeLabel.hidden = true;
      button.hidden = true;
      resetButton.hidden = false;
      form.classList.add("recovery-complete");
    } catch (error) {
      message.textContent = codeLabel.hidden
        ? "We could not send a recovery code. Check the payment reference and purchaser email, then try again later or contact support."
        : "That code is invalid, expired or already used. Check it or request a new code.";
    } finally {
      button.disabled = false;
      button.textContent = codeLabel.hidden ? "Email recovery code" : "Verify code and retrieve purchase";
    }
  });  document.querySelector("[data-checkout-form]").addEventListener("submit", async event => {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector("[type=submit]"); const message = form.querySelector("[data-checkout-status]"); const values = new FormData(form); const lines = state.cart.map(item => ({ slug: item.slug, quantity: item.quantity })); button.disabled = true; message.textContent = "Creating a secure order\u2026";
    try { const { data, error } = await lordblessSupabase.functions.invoke("initialize-digital-order", { body: { name: values.get("name"), email: values.get("email"), phone: values.get("phone"), consent: values.get("consent") === "on", items: lines } }); if (error) throw error; if (!data?.authorization_url) throw new Error("Secure checkout did not return a payment link."); try { sessionStorage.setItem("lbc.digital-products.return-email", String(values.get("email")||"").trim().toLowerCase()); } catch { /* The purchaser can re-enter their email during recovery. */ } location.assign(data.authorization_url); } catch (error) { message.textContent = "Checkout is temporarily unavailable. Please try again or contact our team."; button.disabled = false; }
  });
  document.querySelector("[data-recovery-reset]").addEventListener("click", event => {
    const form = event.currentTarget.form;
    const codeLabel = form.querySelector("[data-recovery-code-label]");
    codeLabel.hidden = true;
    form.elements.code.required = false;
    form.elements.code.value = "";
    form.elements.reference.closest("label").hidden = false;
    form.elements.email.closest("label").hidden = false;
    form.elements.reference.readOnly = false;
    form.elements.email.readOnly = false;
    form.elements.code.value = "";
    form.classList.remove("recovery-complete");
    form.querySelector('[type="submit"]').hidden = false;
    form.querySelector('[type="submit"]').disabled = false;
    event.currentTarget.hidden = true;
    form.querySelector("[data-recovery-status]").textContent = "";
    document.querySelector("[data-recovery-result]").replaceChildren();
    form.querySelector('[type="submit"]').textContent = "Email recovery code";
  });
  document.querySelector("[data-quotation-form]").addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget;const button=form.querySelector("[type=submit]");const message=document.querySelector("[data-quotation-message]");const email=String(new FormData(form).get("email")||"").trim().toLowerCase();button.disabled=true;message.textContent="Checking the secure quotation link\u2026";try{const {data,error}=await lordblessSupabase.functions.invoke("accept-digital-product-quotation",{body:{quotation_reference:state.quotationReference,email,token:state.quotationToken}});if(error)throw error;if(!data?.accepted||!data?.quotation)throw new Error(data?.error||"This quotation cannot be accepted.");state.acceptedQuotation={...data.quotation,email};document.querySelector("[data-quotation-details]").innerHTML=`<article class="lbc-dp-detail"><h3>${escape(data.quotation.quotation_reference)}</h3><p>Request ${escape(data.quotation.request_reference)} \u00b7 ${escape(data.quotation.product_name)}</p><p>${escape(data.quotation.details)}</p><strong>${money(data.quotation.amount,data.quotation.currency)}</strong><p>${data.quotation.request_status==="paid"?"Payment has already been verified for this quotation.":"Quotation accepted."} ${data.quotation.valid_until?`Valid until ${new Date(data.quotation.valid_until).toLocaleDateString("en-GB")}.`:""}</p></article>`;message.textContent=data.quotation.request_status==="paid"?"This quotation has already been paid; use the purchase recovery form to retrieve the receipt.":"Your quotation acceptance has been recorded.";const pay=document.querySelector("[data-quotation-pay]");pay.hidden=!data.quotation.payment_available;pay.onclick=async()=>{pay.disabled=true;message.textContent="Preparing secure payment\u2026";try{const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(state.quotationToken)));const tokenHash=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");const result=await lordblessSupabase.functions.invoke("initialize-digital-quotation",{body:{quotation_reference:state.quotationReference,email,token_hash:tokenHash}});if(result.error)throw result.error;if(!result.data?.authorization_url)throw new Error(result.data?.error||"Secure payment is not available yet.");location.assign(result.data.authorization_url);}catch(error){message.textContent=error?.message||"Secure payment could not be prepared. Please contact our team.";pay.disabled=false;}};}catch(error){message.textContent=error?.message||"The quotation could not be verified. Please contact our team.";}finally{button.disabled=false;}});
  saveCart(); void load();
})();
