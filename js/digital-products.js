(() => {
  "use strict";
  const productsHost = document.querySelector("[data-products]");
  const categoriesHost = document.querySelector("[data-categories]");
  const promotionsHost = document.querySelector("[data-promotions]");
  const statusHost = document.querySelector("[data-store-status]");
  const quoteParams=new URLSearchParams(location.search);const state = { categories: [], products: [], promotions: [], campaigns: [], announcementIndex:0, announcementTimer:null, announcementPaused:false, category: "all", query: "", cart: [], gatewayEnvironment: "unknown", checkoutEnabled:false, checkoutPriceOverrides:{}, priceConfirmationPending:false, quotationReference:quoteParams.get("quotation")||"", quotationToken:quoteParams.get("token")||"", acceptedQuotation:null };
  if(state.quotationReference||state.quotationToken){const cleanUrl=new URL(location.href);cleanUrl.searchParams.delete("quotation");cleanUrl.searchParams.delete("token");history.replaceState(null,"",cleanUrl);}
  const money = (amount, currency) => `${currency || "GHS"} ${Number(amount || 0).toFixed(2)}`;
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const cartKey = "lbc.digital-products.cart.v1";
  try { const saved=JSON.parse(localStorage.getItem(cartKey)||"[]");state.cart=[...new Map(saved.filter(item=>item&&typeof item.slug==="string"&&Number.isInteger(item.quantity)&&item.quantity>0).map(item=>[item.slug,{slug:item.slug,quantity:1}])).values()]; } catch { state.cart = []; }
  let cartOpener = null;
  function saveCart() { localStorage.setItem(cartKey, JSON.stringify(state.cart)); const quantity=state.cart.length;const badge=document.querySelector("[data-cart-count]");if(badge)badge.textContent=String(quantity);document.querySelector(".store-cart")?.setAttribute("aria-label",`Shopping cart, ${quantity} ${quantity===1?"item":"items"}`);renderCart(); }
  function productPrice(product){return Number(state.checkoutPriceOverrides[product?.slug]??product?.promotional_price??product?.price??0);}
  function checkoutAvailabilityMessage(){return state.checkoutEnabled?"Secure checkout is available for eligible GHS downloads.":"Secure online checkout is currently unavailable. You can continue shopping or contact support.";}
  const checkoutSessionKey="lbc.digital-products.checkout-session.v1";
  function readCheckoutSession(){try{const session=JSON.parse(sessionStorage.getItem(checkoutSessionKey)||"null");return session&&typeof session.return_token==="string"?session:null;}catch{return null;}}
  function clearCheckoutSession(){try{sessionStorage.removeItem(checkoutSessionKey);sessionStorage.removeItem("lbc.digital-products.return-email");}catch{}}
  function removePurchasedCartItems(slugs){const purchased=new Set((slugs||[]).filter(slug=>typeof slug==="string"));if(!purchased.size)return;state.cart=state.cart.filter(line=>!purchased.has(line.slug));saveCart();}
  function showPurchaseConfirmation(payment,session){const section=document.querySelector("[data-purchase-confirmation]");const productRows=payment.products.map(product=>`<li><strong>${escape(product.name)}</strong> × ${Number(product.quantity||1)} — ${money(product.line_total,product.currency)}</li>`).join("");const downloads=payment.products.map(product=>`<article class="purchase-delivery"><strong>${escape(product.name)}</strong>${product.files?.length?product.files.map(file=>`<a class="store-button" href="${escape(file.url)}" rel="noopener" target="_blank" download>Download ${escape(file.name||product.name)}</a>`).join(""):"<p>This file is still being prepared. You can use Retrieve My Purchase later; you will not need to pay again.</p>"}</article>`).join("");section.querySelector("[data-purchase-order]").textContent=payment.order.order_reference;section.querySelector("[data-purchase-total]").textContent=money(payment.order.total,payment.order.currency);section.querySelector("[data-purchase-items]").innerHTML=productRows;section.querySelector("[data-purchase-downloads]").innerHTML=downloads;section.querySelector("[data-purchase-status]").textContent=payment.access_ready?"Payment verified. Your purchased products are ready.":"Your payment has been received. Your purchased products are being prepared for delivery.";const receiptHost=section.querySelector("[data-purchase-receipt]");window.LBCDigitalReceipt.mount(receiptHost,payment.receipt,{environment:payment.environment,paid_at:payment.order.paid_at,order_reference:payment.order.order_reference,customer_name:payment.order.customer_name,customer_email:payment.order.customer_email});const receiptButton=receiptHost.querySelector("[data-receipt-print]");if(receiptButton){receiptButton.textContent="Download Receipt";receiptButton.setAttribute("aria-label","Download or print the official receipt (Save as PDF)");}section.hidden=false;document.querySelector("[data-checkout]").hidden=true;document.body.classList.remove("store-overlay-open");section.scrollIntoView({block:"start"});}
  async function responseDataFromError(error){try{return await error?.context?.json?.();}catch{return null;}}
  function randomToken(){const bytes=crypto.getRandomValues(new Uint8Array(32));return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
  async function getCheckoutSession(values,lines){const fingerprintInput=JSON.stringify({name:String(values.get("name")||"").trim(),email:String(values.get("email")||"").trim().toLowerCase(),phone:String(values.get("phone")||"").trim(),lines});const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(fingerprintInput)));const fingerprint=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");const previous=readCheckoutSession();if(previous?.fingerprint===fingerprint)return previous;const session={fingerprint,checkout_key:crypto.randomUUID(),return_token:randomToken(),email:String(values.get("email")||"").trim().toLowerCase(),slugs:lines.map(line=>line.slug)};sessionStorage.setItem(checkoutSessionKey,JSON.stringify(session));return session;}
  function renderCart(){const host=document.querySelector("[data-cart-items]");if(!host)return;const rows=state.cart.map(line=>({line,product:state.products.find(row=>row.slug===line.slug)})).filter(row=>row.product&&!row.product.is_test_product);const total=rows.reduce((sum,row)=>sum+productPrice(row.product),0);const count=document.querySelector("[data-cart-drawer-count]");if(count)count.textContent=`${rows.length} ${rows.length===1?"item":"items"}`;const badge=document.querySelector("[data-cart-count]");if(badge)badge.textContent=String(rows.length);document.querySelector(".store-cart")?.setAttribute("aria-label",`Shopping cart, ${rows.length} ${rows.length===1?"item":"items"}`);const totalHost=document.querySelector("[data-cart-total]");if(totalHost)totalHost.textContent=money(total,"GHS");const checkout=document.querySelector("[data-cart-checkout]");if(checkout)checkout.disabled=!rows.length||!state.checkoutEnabled;const availability=document.querySelector("[data-cart-availability]");if(availability)availability.textContent=checkoutAvailabilityMessage();host.innerHTML=rows.length?rows.map(({line,product})=>{const cover=product.assets?.find(asset=>asset.asset_type==="cover");return `<article class="store-cart-item"><img src="${escape(imageUrl(cover))}" alt="" width="56" height="64"><div><strong>${escape(product.name)}</strong><span>${money(productPrice(product),product.currency)}</span></div><button type="button" data-cart-remove="${escape(line.slug)}" aria-label="Remove ${escape(product.name)} from cart">Remove</button></article>`;}).join(""):`<div class="store-cart-empty"><strong>Your cart is empty.</strong><p>Explore our digital products and add something useful to your cart.</p><button class="store-button" type="button" data-close-cart>Continue Shopping</button></div>`;}
  function openCart(){cartOpener=document.activeElement;const overlay=document.querySelector("[data-cart-overlay]");overlay.hidden=false;document.body.classList.add("store-overlay-open");document.querySelector(".store-cart")?.setAttribute("aria-expanded","true");renderCart();document.querySelector(".store-cart-drawer").focus();}
  function closeCart(){const overlay=document.querySelector("[data-cart-overlay]");if(!overlay||overlay.hidden)return;overlay.hidden=true;if(document.querySelector("[data-checkout]").hidden)document.body.classList.remove("store-overlay-open");document.querySelector(".store-cart")?.setAttribute("aria-expanded","false");cartOpener?.focus?.();}
  function imageUrl(asset) { return asset?.url || ""; }
  function canCheckout(product) { return state.checkoutEnabled && state.gatewayEnvironment === "live" && product?.direct_checkout_available === true; }
  function canAddToCart(product) { return !!product && product.is_test_product !== true && product.product_type === "ready_made" && product.delivery_method === "protected_download" && Number(product.price)>0 && product.currency === "GHS"; }
  async function load() {
    try {
      const { data, error } = await lordblessSupabase.functions.invoke("get-digital-storefront", { body: {} });
      if (error) throw error;
      state.gatewayEnvironment = data?.gateway_environment || "unknown";
      state.checkoutEnabled = data?.checkout_enabled === true && state.gatewayEnvironment === "live";
      const notice=document.querySelector(".store-checkout-notice");if(notice)notice.textContent=state.checkoutEnabled?"Secure checkout is available for eligible digital downloads. Payment is processed securely by Paystack; your receipt and protected downloads will be available after verification.":"Online checkout is currently unavailable. You can still explore our products and submit personalised requests.";
      const mode = document.querySelector("[data-store-mode]"); if (mode) { mode.hidden = state.gatewayEnvironment !== "test"; }
      state.categories = Array.isArray(data?.categories) ? data.categories : [];
      state.products = Array.isArray(data?.products) ? data.products : [];
      state.promotions = Array.isArray(data?.promotions) ? data.promotions : [];
      state.campaigns = Array.isArray(data?.campaigns) ? data.campaigns : [];
      renderHeroShowcase();
      statusHost.textContent = state.products.length ? `${state.products.length} published product${state.products.length === 1 ? "" : "s"} available.` : "Our digital resources are being prepared. Please check back soon.";
      renderPromotions(); renderCampaigns(); renderCategories(); renderProducts(); renderCart();
      const slug = new URLSearchParams(location.search).get("product");
      const product = slug && state.products.find(item => item.slug === slug);
      if (product) showProduct(product);
      const returnedReference = new URLSearchParams(location.search).get("reference");
      if (returnedReference) {
        const recoveryForm = document.querySelector("[data-recovery-form]");
        recoveryForm.elements.reference.value = returnedReference;
        const returnSession=readCheckoutSession();
        const returnedEmail = returnSession?.email || sessionStorage.getItem("lbc.digital-products.return-email");
        if (returnedEmail) recoveryForm.elements.email.value = returnedEmail;
        const recoveryDetails = document.querySelector(".recovery-disclosure");
        const returnStatus = document.querySelector("[data-order-return-status]");
        returnStatus.hidden = false;
        returnStatus.textContent = "Checking your payment with our secure records\u2026";
        try {
          const { data: payment, error: statusError } = await lordblessSupabase.functions.invoke("check-digital-order-status", { body: { reference: returnedReference, return_token:returnSession?.return_token } });
          if (statusError) throw statusError;
          if (payment?.state === "verified" && payment.order && payment.receipt && Array.isArray(payment.products)) {
            showPurchaseConfirmation(payment,returnSession);
            returnStatus.textContent = payment.access_ready?"Payment verified and purchased files are ready.":"Your payment has been received. Your purchased products are being prepared for delivery.";
            if(payment.environment==="test")returnStatus.textContent="Test payment verified. No real payment was received; only designated harmless test files can be retrieved.";
            removePurchasedCartItems(returnSession?.slugs||payment.products.map(item=>item.slug));
            clearCheckoutSession();
            recoveryDetails.open=false;
          } else if (payment?.state === "verified") {
            returnStatus.textContent = payment.environment === "test" ? "Test payment verified. No real payment was received. Use Retrieve My Purchase below for the receipt and harmless test file." : "Payment verified. Use Retrieve My Purchase below to access your receipt and products.";
            recoveryDetails.open=true;
            if(returnSession?.slugs?.length)removePurchasedCartItems(returnSession.slugs);
          } else if (payment?.state === "unsuccessful") { returnStatus.textContent = "This payment was not completed. No receipt or product access has been issued."; recoveryDetails.open=true; }
          else if (payment?.state === "not_found") { returnStatus.textContent = "We could not find a payment for that reference. Check it against your Paystack confirmation."; recoveryDetails.open=true; }
          else { returnStatus.textContent = "Payment verification is still pending. You can check again shortly or contact support."; recoveryDetails.open=true; }
        } catch { returnStatus.textContent = "Payment verification is not available right now. Please use Retrieve My Purchase below or try again shortly; the browser return alone does not confirm payment."; recoveryDetails.open=true; }
        const cleanUrl=new URL(location.href);cleanUrl.searchParams.delete("reference");history.replaceState(null,"",cleanUrl);
        returnStatus.scrollIntoView({ block: "center" });
      }
      if(state.quotationReference&&state.quotationToken){const section=document.querySelector("[data-quotation-acceptance]");section.hidden=false;section.scrollIntoView({block:"start"});}
      if (new URLSearchParams(location.search).get("checkout") === "1") openCheckout();
      if (new URLSearchParams(location.search).get("cart") === "1") openCart();
      handleLegacyCartLink();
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
    return state.products.filter(item => !item.is_test_product && (state.category === "all" || item.category_id === state.category) && (!state.query || `${item.name} ${item.short_description} ${item.description}`.toLowerCase().includes(state.query)));
  }
  function renderProducts() {
    const products = visibleProducts();
    if (!products.length) { productsHost.replaceChildren(); statusHost.textContent = "0 products match your selection."; return; }
    statusHost.textContent = products.length===1 ? "1 product matches your selection." : `${products.length} products match your selection.`;
    productsHost.innerHTML = products.map(item => {
      const cover = item.assets?.find(asset => asset.asset_type === "cover");
      const url = imageUrl(cover);
      const category = state.categories.find(row => row.id === item.category_id)?.name || "Digital resource";
      const actual = item.promotional_price ?? item.price;
      const invitation = item.product_type === "personalised" && /invitation/i.test(item.name||"");
      const buttonText = canAddToCart(item) ? "Add to Cart" : invitation ? "Request a Quotation" : item.product_type === "personalised" ? "Request Personalisation" : "Request Details";
      const newArrival = item.published_at && (Date.now() - new Date(item.published_at).getTime()) < 30 * 86400000;
      const badge = item.is_test_product ? "TEST PRODUCT" : item.promotional_price != null ? "Promotion" : newArrival ? "New arrival" : "";
      return `<article class="product-card"><div class="product-badge-strip">${badge?`<span class="product-badge">${escape(badge)}</span>`:""}</div><a class="product-cover" href="digital-products.html?product=${encodeURIComponent(item.slug)}" aria-label="View ${escape(item.name)}">${url ? `<img src="${escape(url)}" alt="${escape(item.name)} cover" loading="lazy">` : `<span class="cover-fallback">${escape(category)}</span>`}</a><div class="product-info"><span class="product-category">${escape(category)}</span><h3><a href="digital-products.html?product=${encodeURIComponent(item.slug)}">${escape(item.name)}</a></h3><p class="product-short-description">${escape(item.short_description||"")}</p><div class="product-price">${actual == null ? "Request a quotation" : `${money(actual,item.currency)}${item.promotional_price != null ? ` <del>${money(item.price,item.currency)}</del>` : ""}`}</div><div class="product-actions"><a class="product-view-link" href="digital-products.html?product=${encodeURIComponent(item.slug)}">View Product</a><button type="button" class="store-button" data-product-action="${escape(item.slug)}">${buttonText}</button></div></div></article>`;
    }).join("");
  }
  function renderHeroShowcase() {
    const host=document.querySelector("[data-hero-showcase]");if(!host)return;
    const types=[
      {label:"Digital Invitations & Events",match:/invitation|event/i,icon:'<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="10" width="36" height="28" rx="4"/><path d="m7 13 17 13 17-13M7 36l13-14m15 0 6 14"/></svg>'},
      {label:"Language & Learning",match:/language|learning/i,icon:'<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M5 10c8-3 14-1 19 3v26c-5-4-11-6-19-3zm38 0c-8-3-14-1-19 3v26c5-4 11-6 19-3z"/><path d="M11 17c3-1 6 0 9 2m17-2c-3-1-6 0-9 2"/></svg>'},
      {label:"Education & Careers",match:/education|career|study/i,icon:'<svg viewBox="0 0 48 48" aria-hidden="true"><path d="m4 18 20-10 20 10-20 10zM12 23v12c7 5 17 5 24 0V23M44 19v13"/><circle cx="44" cy="35" r="3"/></svg>'},
      {label:"Ministry & Leadership",match:/ministry|leadership|sermon/i,icon:'<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M7 40h34M11 36V20m9 16V20m8 16V20m9 16V20M6 17l18-9 18 9z"/></svg>'},
      {label:"Digital Tools & Software",match:/tool|software|digital solution/i,icon:'<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="8" width="38" height="27" rx="3"/><path d="M16 42h16m-8-7v7M9 29h30"/></svg>'}
    ];
    const portfolio=types.map(type=>{const category=state.categories.find(item=>type.match.test(item.name||""));return state.products.find(item=>item.category_id===category?.id&&!item.is_test_product&&item.assets?.some(asset=>asset.asset_type==="cover"&&imageUrl(asset)));}).filter(Boolean).filter((item,index,all)=>all.findIndex(row=>row.id===item.id)===index).slice(0,5);
    host.innerHTML=portfolio.length?portfolio.map(product=>{const image=product.assets.find(asset=>asset.asset_type==="cover");return `<a class="store-hero-tile" href="digital-products.html?product=${encodeURIComponent(product.slug)}"><img src="${escape(imageUrl(image))}" alt="${escape(product.name)}" loading="lazy"><span>${escape(product.name)}</span></a>`;}).join(""):types.slice(0,5).map(type=>`<div class="store-hero-tile store-hero-placeholder"><span class="store-hero-tile-icon">${type.icon}</span><span>${escape(type.label)}</span></div>`).join("");
  }
  function showProduct(product) {
    const dialog = document.createElement("dialog");
    const assets = (product.assets || []).filter(asset => asset.asset_type === "cover" || asset.asset_type === "preview").sort((a,b)=>a.asset_type===b.asset_type?Number(a.sort_order||0)-Number(b.sort_order||0):a.asset_type==="cover"?-1:1);
    const mainImage=assets[0];
    const invitation=product.product_type==="personalised"&&/invitation/i.test(product.name||"");
    const demoUrl=(()=>{try{const url=new URL(product.demo_url||"");return url.protocol==="https:"&&!url.username&&!url.password?url.href:"";}catch{return "";}})();
    dialog.className = "product-detail-dialog";
    dialog.innerHTML = `<form method="dialog"><button class="checkout-close" aria-label="Close product details">\u00d7</button></form><div class="product-detail-layout"><div class="product-detail-media">${mainImage?`<img class="product-detail-main-image" data-detail-main src="${escape(imageUrl(mainImage))}" alt="${escape(mainImage.display_name || product.name)} preview">`:`<div class="product-detail-image-fallback">${escape(product.name)} preview</div>`}<div class="product-previews" aria-label="Product image previews">${assets.map((asset,index)=>`<button type="button" data-detail-preview="${index}" aria-label="Show ${escape(asset.display_name||product.name)}" aria-pressed="${index===0}"><img src="${escape(imageUrl(asset))}" alt="" loading="lazy"></button>`).join("")}</div></div><div class="product-detail-info"><p class="store-kicker">${escape(state.categories.find(row=>row.id===product.category_id)?.name || "DIGITAL PRODUCT")}</p><h2>${escape(product.name)}${product.is_test_product ? " (TEST PRODUCT)" : ""}</h2><div class="product-detail-description">${formatProductDescription(product.description || product.short_description)}</div>${product.format?`<p class="product-meta">Delivery format: ${escape(product.format)}</p>`:""}${product.software_compatibility?`<p class="product-meta">Compatibility: ${escape(product.software_compatibility)}</p>`:""}${demoUrl?`<p><a class="product-detail-demo" href="${escape(demoUrl)}" target="_blank" rel="noopener noreferrer">${invitation?"Explore Demo":"Open product demonstration"}</a></p>`:""}<p class="product-price">${product.promotional_price != null ? money(product.promotional_price,product.currency) : product.price == null ? "Request a quotation" : money(product.price,product.currency)}</p><button class="store-button" type="button" data-detail-action>${invitation?"Request Your Personalised Invitation":canAddToCart(product)?"Add to Cart":product.product_type==="personalised"?"Request Personalisation":"Request Details"}</button></div></div>`;
    document.body.append(dialog); dialog.showModal(); dialog.addEventListener("close", () => { dialog.remove(); const url = new URL(location.href); url.searchParams.delete("product"); history.replaceState(null,"",url); });
    dialog.querySelectorAll("[data-detail-preview]").forEach(button=>button.addEventListener("click",()=>{const asset=assets[Number(button.dataset.detailPreview)];const main=dialog.querySelector("[data-detail-main]");if(!asset||!main)return;main.src=imageUrl(asset);main.alt=asset.display_name||product.name+" preview";dialog.querySelectorAll("[data-detail-preview]").forEach(item=>item.setAttribute("aria-pressed",String(item===button)));}));
    dialog.querySelector("[data-detail-action]").addEventListener("click", () => { dialog.close(); addToCart(product); });
  }
  function formatProductDescription(value){const lines=String(value||"").replace(/\r/g,"").split("\n"),blocks=[];let list=[];const flush=()=>{if(list.length){blocks.push("<ul>"+list.map(item=>"<li>"+formatProductLine(item)+"</li>").join("")+"</ul>");list=[];}};for(const line of lines){const match=line.match(/^\s*[-*]\s+(.+)$/);if(match){list.push(match[1]);continue;}flush();if(line.trim())blocks.push("<p>"+formatProductLine(line.trim())+"</p>");}flush();return blocks.join("");}
  function formatProductLine(value){return escape(value).replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>").replace(/\*(.+?)\*/g,"<em>$1</em>");}
  function requestProduct(product) {
    const form=document.querySelector("[data-request-form]");
    form.elements.product_id.value=product.id;
    form.elements.product_slug.value=product.slug;
    const invitation=product.product_type==="personalised"&&/invitation/i.test(product.name||"");
    const corporate=invitation&&/corporate/i.test(product.name||"");
    document.querySelector("[data-request-heading]").textContent=invitation?"Request Your Personalised Invitation":"Need something personalised?";
    document.querySelector("[data-request-description]").textContent=invitation?"Tell us about your occasion. We will review your requirements and prepare a personalised quotation.":"Tell us what you have in mind. We’ll review your specifications and provide a quotation before you decide.";
    const card=document.querySelector("[data-request-product]"),cover=product.assets?.find(asset=>asset.asset_type==="cover");
    card.hidden=false;card.innerHTML=`${cover?`<img src="${escape(imageUrl(cover))}" alt="" width="64" height="64">`:""}<div><strong>${escape(product.name)}</strong><span>${product.product_reference?`Reference ${escape(product.product_reference)} · `:""}${escape(product.product_type.replaceAll("_"," "))}</span><span class="request-price-label">Personalised quotation</span></div>`;
    form.elements.type.value=product.product_type === "software" ? "software" : product.product_type === "personalised" ? "personalised" : "other";
    form.elements.type.disabled=true;
    form.elements.phone.required=invitation;
    form.elements.phone.previousElementSibling.textContent=invitation?"(required)":"(optional)";
    const company=form.querySelector("[data-company-field]");company.hidden=!corporate;company.querySelector("input").required=corporate;
    if(!corporate)company.querySelector("input").value="";
    for(const [selector,name] of [["[data-event-type-field]","event_type"],["[data-event-date-field]","event_date"],["[data-event-venue-field]","event_venue"],["[data-event-features-field]","preferred_features"]]){form.querySelector(selector).hidden=!invitation;if(!invitation)form.elements[name].value="";}
    form.elements.specifications.value="";
    form.closest("details").open=true;
    document.querySelector("#request").scrollIntoView(); form.elements.specifications.focus({preventScroll:true});
  }
  function newRequestSubmissionId(){return crypto.randomUUID();}
  function addToCart(product) {
    if (!canAddToCart(product)) { requestProduct(product); return; }
    if(!state.cart.some(item=>item.slug===product.slug)&&state.cart.length<20)state.cart.push({slug:product.slug,quantity:1});
    saveCart();
    statusHost.textContent = state.cart.some(item=>item.slug===product.slug)?`${product.name} is in your cart.`:`${product.name} could not be added.`;
    openCart();
  }

  function openCheckout() {
    const cart = document.querySelector("[data-checkout]");
    if(state.gatewayEnvironment === "unknown"){statusHost.textContent="Catalogue unavailable. Please refresh and try again.";return;}
    const rows = state.cart.map(line => { const p = state.products.find(row => row.slug === line.slug); return canAddToCart(p) ? { ...line, product: p, total: productPrice(p) } : null; }).filter(Boolean);
    if (!rows.length) { statusHost.textContent = "Your cart is empty. Select a product first."; closeCheckout(); return; }
    document.querySelector("[data-checkout-summary]").innerHTML = `${rows.map(row => `<div class="checkout-summary-row"><span>${escape(row.product.name)}${row.product.is_test_product?" (TEST)":""} \u00d7 ${row.quantity} <button type="button" data-remove-line="${escape(row.slug)}">Remove</button></span><strong>${money(row.total,row.product.currency)}</strong></div>`).join("")}<div class="checkout-summary-row"><strong>Total</strong><strong>${money(rows.reduce((sum,row)=>sum+row.total,0),"GHS")}</strong></div>`;
    cart.querySelectorAll("[data-remove-line]").forEach(button=>button.onclick=()=>{state.cart=state.cart.filter(line=>line.slug!==button.dataset.removeLine);saveCart();openCheckout();}); cart.hidden = false; document.body.classList.add("store-overlay-open"); document.querySelector("[data-checkout-status]").textContent=checkoutAvailabilityMessage();document.querySelector('[data-checkout-form] [type="submit"]').disabled=!state.checkoutEnabled;closeCart();document.querySelector("[data-close-checkout]").focus();
  }
  function closeCheckout() { document.querySelector("[data-checkout]").hidden = true; if(document.querySelector("[data-cart-overlay]").hidden)document.body.classList.remove("store-overlay-open"); }
  categoriesHost.addEventListener("click", event => { const button = event.target.closest("[data-category]"); if (!button) return; state.category = button.dataset.category; renderCategories(); renderProducts(); });
  productsHost.addEventListener("click", event => { const button = event.target.closest("[data-product-action]"); if (button) { const product = state.products.find(item => item.slug === button.dataset.productAction); if(product) addToCart(product); } });
  promotionsHost?.addEventListener("click", event => { const link = event.target.closest("[data-promotion-product]"); if (!link) return; const product = state.products.find(item => item.id === link.dataset.promotionProduct); if (product) { event.preventDefault(); showProduct(product); } });
  document.querySelector("[data-product-search]").addEventListener("input", event => { state.query = event.target.value.trim().toLowerCase(); renderProducts(); });
  document.querySelector("[data-close-checkout]").addEventListener("click", closeCheckout);
  document.querySelector("[data-continue-shopping]").addEventListener("click",()=>{document.querySelector("[data-purchase-confirmation]").hidden=true;});
  document.querySelector("[data-back-to-cart]").addEventListener("click",()=>{closeCheckout();openCart();});
  document.querySelector(".store-cart").addEventListener("click",openCart);
  document.querySelector("[data-cart-overlay]").addEventListener("click",event=>{const close=event.target.closest("[data-close-cart]");if(close){closeCart();return;}const remove=event.target.closest("[data-cart-remove]");if(remove){state.cart=state.cart.filter(item=>item.slug!==remove.dataset.cartRemove);saveCart();}});
  document.querySelector("[data-cart-checkout]").addEventListener("click",()=>{if(!document.querySelector("[data-cart-checkout]").disabled){openCheckout();return;}document.querySelector("[data-cart-availability]").textContent="Checkout is not enabled for this store yet. No order or payment has been created.";});
  document.querySelector("[data-checkout]").addEventListener("click", event => { if (event.target === event.currentTarget) closeCheckout(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape" && !document.querySelector("[data-checkout]").hidden) closeCheckout();else if(event.key==="Escape"&&!document.querySelector("[data-cart-overlay]").hidden)closeCart();if(event.key==="Tab"&&!document.querySelector("[data-cart-overlay]").hidden){const drawer=document.querySelector(".store-cart-drawer");const focusable=[...drawer.querySelectorAll("button:not([disabled]),a[href],input:not([disabled]),[tabindex]:not([tabindex='-1'])")];if(focusable.length){const first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}} });
  document.querySelector(".store-menu").addEventListener("click", event => { const open = event.currentTarget.getAttribute("aria-expanded") !== "true"; event.currentTarget.setAttribute("aria-expanded",String(open)); document.querySelector(".store-header nav").classList.toggle("is-open",open); });
  const requestDisclosure=document.querySelector(".request-disclosure"),requestSummary=requestDisclosure?.querySelector("summary");requestDisclosure?.addEventListener("toggle",()=>{if(requestSummary)requestSummary.textContent=requestDisclosure.open?"Close request form":"Start a personalised request";});
  document.querySelector("[data-request-form]").addEventListener("submit", async event => {
    event.preventDefault(); const form=event.currentTarget;if(!form.reportValidity())return;const button=form.querySelector("[type=submit]"),message=form.querySelector("[data-request-status]"),values=new FormData(form),parts=[String(values.get("specifications")||"").trim(),["company","event_type","event_date","event_venue","preferred_features"].map(key=>values.get(key)?`${key.replaceAll("_"," ")}: ${String(values.get(key)).trim()}`:"").filter(Boolean).join("\n")].filter(Boolean),specifications=parts.join("\n\n");const submissionId=form.dataset.submissionId||(form.dataset.submissionId=newRequestSubmissionId());button.disabled=true;button.textContent="Submitting…";message.textContent="Submitting your request…";
    try { const {data,error}=await lordblessSupabase.functions.invoke("submit-digital-product-request",{body:{name:values.get("name"),email:values.get("email"),phone:values.get("phone"),type:form.elements.type.value,specifications,submission_id:submissionId,product_id:values.get("product_id")||undefined,product_slug:values.get("product_slug")||undefined}});if(error)throw error;if(!data?.reference)throw new Error("Request reference missing");const confirmation=form.closest("details").querySelector("[data-request-confirmation]");form.hidden=true;message.textContent="";confirmation.innerHTML=`<h3>Your request has been received.</h3><p>Thank you for your interest in LORDBLESS DIGITAL PRODUCTS. Our team will review your requirements and follow up with a quotation.</p><p class="request-reference"><span>Request reference</span><strong data-request-reference>${escape(data.reference)}</strong></p>${data.email_status==="provider_accepted"?"<p>An acknowledgement email was accepted by our email provider; delivery to your inbox is not guaranteed.</p>":""}<div class="request-confirmation-actions"><button class="store-button" type="button" data-copy-reference>Copy Reference</button><a class="store-button request-secondary" href="#products">Return to catalogue</a><button class="store-button request-secondary" type="button" data-new-request>Make another request</button></div><p data-copy-status role="status" aria-live="polite"></p>`;confirmation.hidden=false;confirmation.querySelector("[data-copy-reference]").onclick=async()=>{const status=confirmation.querySelector("[data-copy-status]");try{await navigator.clipboard.writeText(data.reference);status.textContent="Reference copied.";}catch{status.textContent="Clipboard access is unavailable in this browser.";}};confirmation.querySelector("[data-new-request]").onclick=()=>{form.reset();form.dataset.submissionId=newRequestSubmissionId();form.elements.product_id.value="";form.elements.product_slug.value="";form.elements.type.disabled=false;form.elements.phone.required=false;form.elements.phone.previousElementSibling.textContent="(optional)";const company=form.querySelector("[data-company-field]");company.hidden=true;company.querySelector("input").required=false;for(const selector of ["[data-event-type-field]","[data-event-date-field]","[data-event-venue-field]","[data-event-features-field]"])form.querySelector(selector).hidden=true;document.querySelector("[data-request-product]").hidden=true;document.querySelector("[data-request-heading]").textContent="Need something personalised?";document.querySelector("[data-request-description]").textContent="Tell us what you have in mind. We’ll review your specifications and provide a quotation before you decide.";confirmation.hidden=true;form.hidden=false;button.disabled=false;button.textContent="Submit Request";form.elements.name.focus();}; }
    catch(error){message.textContent="Request could not be submitted. Please try again or contact our team.";button.disabled=false;button.textContent="Submit Request";}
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
    event.preventDefault(); const form=event.currentTarget;const button=form.querySelector('[type="submit"]');const message=form.querySelector("[data-checkout-status]");if(!state.checkoutEnabled||!state.cart.length||!state.cart.every(line=>canCheckout(state.products.find(item=>item.slug===line.slug)))){message.textContent="Secure checkout is unavailable for the current payment environment. No order or payment has been initiated.";return;}const values=new FormData(form);const lines=state.cart.map(item=>{const product=state.products.find(row=>row.slug===item.slug);return{slug:item.slug,quantity:1,expected_unit_price:productPrice(product)};});button.disabled=true;button.textContent="Preparing secure payment…";message.textContent="Checking the current catalogue prices…";
    try {const session=await getCheckoutSession(values,lines);const result=await lordblessSupabase.functions.invoke("initialize-digital-order",{body:{name:values.get("name"),email:values.get("email"),phone:values.get("phone"),consent:values.get("consent")==="on",items:lines,checkout_key:session.checkout_key,return_token:session.return_token}});let data=result.data;if(result.error){const failureData=await responseDataFromError(result.error);if(failureData?.price_confirmation_required||Array.isArray(failureData?.unavailable_slugs)||failureData?.initialization_pending)data=failureData;else throw result.error;}if(Array.isArray(data?.unavailable_slugs)){const names=data.unavailable_slugs.map(slug=>state.products.find(product=>product.slug===slug)?.name||slug);message.textContent=`These products are no longer available for direct checkout: ${names.join(", ")}. Remove them from this order and try again.`;button.disabled=false;button.textContent="Pay Securely";return;}if(data?.price_confirmation_required){for(const item of data.items||[])state.checkoutPriceOverrides[item.slug]=Number(item.unit_price);state.priceConfirmationPending=true;openCheckout();message.textContent="A product price changed. Review the updated total above, then select Confirm Updated Total and Pay to continue.";button.textContent="Confirm Updated Total and Pay";button.disabled=false;return;}if(data?.initialization_pending){message.textContent="Your secure payment setup is still being confirmed. Wait briefly, then select Pay Securely again; no duplicate order has been created.";button.disabled=false;button.textContent="Pay Securely";return;}if(data?.already_paid){const {data:payment,error}=await lordblessSupabase.functions.invoke("check-digital-order-status",{body:{reference:data.payment_reference,return_token:session.return_token}});if(error)throw error;if(payment?.state==="verified"&&payment.order&&payment.receipt){showPurchaseConfirmation(payment,session);removePurchasedCartItems(session.slugs);clearCheckoutSession();return;}message.textContent="Payment was already verified. Use Retrieve My Purchase below if the receipt or delivery is not ready yet.";document.querySelector("[data-checkout]").hidden=true;document.body.classList.remove("store-overlay-open");return;}if(!data?.authorization_url)throw new Error(data?.error||"Secure checkout did not return a payment link.");try{sessionStorage.setItem("lbc.digital-products.return-email",String(values.get("email")||"").trim().toLowerCase());}catch{}location.assign(data.authorization_url);}catch(error){message.textContent="Checkout is temporarily unavailable. Please try again or contact our team.";button.disabled=false;button.textContent=state.priceConfirmationPending?"Confirm Updated Total and Pay":"Pay Securely";}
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
  function handleLegacyCartLink(){const raw=location.hash;const match=raw.match(/^#(restore|unsubscribe)=([^&]+)$/);if(!match)return;let token="";try{token=decodeURIComponent(match[2]);}catch{return;}history.replaceState(null,"",location.pathname+location.search);const dialog=document.querySelector("[data-legacy-cart-action]");const restore=match[1]==="restore";document.querySelector("[data-legacy-cart-title]").textContent=restore?"Restore saved cart":"Stop cart reminders";document.querySelector("[data-legacy-cart-message]").textContent=restore?"Restore this previously saved cart to this device? This link is valid only for its intended secure action.":"Stop cart reminder emails for the address associated with this secure link? Order and delivery messages are unaffected.";const button=dialog.querySelector("[data-legacy-cart-confirm]");const status=dialog.querySelector("[data-legacy-cart-status]");button.onclick=async()=>{button.disabled=true;status.textContent=restore?"Restoring your cart…":"Updating reminder preference…";try{const body=restore?{action:"restore",restore_token:token}:{action:"unsubscribe",unsubscribe_token:token};const {data,error}=await lordblessSupabase.functions.invoke("manage-digital-product-cart",{body});if(error)throw error;if(restore){const items=data?.cart?.items;if(!Array.isArray(items))throw new Error("The restored cart is unavailable.");state.cart=items.filter(item=>item.state==="active"&&typeof item.slug==="string").map(item=>({slug:item.slug,quantity:1}));saveCart();status.textContent="Saved cart restored on this device.";dialog.close();openCart();}else{status.textContent=data?.message||"Cart reminders have been stopped.";button.hidden=true;}}catch{status.textContent="This secure link could not be completed. Contact support or use the purchase-support options.";}finally{button.disabled=false;}};dialog.showModal();}
  saveCart(); void load();
})();
