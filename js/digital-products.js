(() => {
  "use strict";
  const productsHost = document.querySelector("[data-products]");
  const categoriesHost = document.querySelector("[data-categories]");
  const promotionsHost = document.querySelector("[data-promotions]");
  const statusHost = document.querySelector("[data-store-status]");
  const liveCheckoutApproved = false;
  const quoteParams=new URLSearchParams(location.search);const state = { categories: [], products: [], promotions: [], category: "all", query: "", cart: [], gatewayEnvironment: "unknown", quotationReference:quoteParams.get("quotation")||"", quotationToken:quoteParams.get("token")||"", acceptedQuotation:null };
  if(state.quotationReference||state.quotationToken){const cleanUrl=new URL(location.href);cleanUrl.searchParams.delete("quotation");cleanUrl.searchParams.delete("token");history.replaceState(null,"",cleanUrl);}
  const money = (amount, currency) => `${currency || "GHS"} ${Number(amount || 0).toFixed(2)}`;
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const cartKey = "lbc.digital-products.cart.v1";
  try { state.cart = JSON.parse(localStorage.getItem(cartKey) || "[]").filter(item => item && typeof item.slug === "string" && Number.isInteger(item.quantity) && item.quantity > 0); } catch { state.cart = []; }
  function saveCart() { localStorage.setItem(cartKey, JSON.stringify(state.cart)); document.querySelector("[data-cart-count]").textContent = String(state.cart.reduce((n, item) => n + item.quantity, 0)); }
  function imageUrl(asset) { return asset?.url || ""; }
  function canCheckout(product) { return liveCheckoutApproved && state.gatewayEnvironment === "live" && product?.direct_checkout_available === true; }
  async function load() {
    try {
      const { data, error } = await lordblessSupabase.functions.invoke("get-digital-storefront", { body: {} });
      if (error) throw error;
      state.gatewayEnvironment = data?.gateway_environment || "unknown";
      const mode = document.querySelector("[data-store-mode]"); if (mode) { mode.hidden = state.gatewayEnvironment !== "test"; }
      state.categories = Array.isArray(data?.categories) ? data.categories : [];
      state.products = Array.isArray(data?.products) ? data.products : [];
      state.promotions = Array.isArray(data?.promotions) ? data.promotions : [];
      statusHost.textContent = state.products.length ? `${state.products.length} published product${state.products.length === 1 ? "" : "s"} available.` : "Our digital resources are being prepared. Please check back soon.";
      renderPromotions(); renderCategories(); renderProducts();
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
        returnStatus.textContent = "Checking your payment with our secure records…";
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
    } catch (error) {
      statusHost.textContent = "Our digital catalogue is temporarily unavailable. Please try again later.";
    }
  }
  function renderPromotions() {
    if (!promotionsHost) return;
    promotionsHost.hidden = !state.promotions.length;
    promotionsHost.innerHTML = state.promotions.map(item => `<a class="store-promotion" href="#products" data-promotion-product="${escape(item.product_id)}"><img src="${escape(item.banner_url || "")}" alt="" loading="lazy"><span>${escape(item.title)}</span><strong>Explore offer <span aria-hidden="true">&rarr;</span></strong></a>`).join("");
  }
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
      const buttonText = canCheckout(item) ? "Buy now" : item.product_type === "personalised" ? "Request personalisation" : "Request details";
      const newArrival = item.published_at && (Date.now() - new Date(item.published_at).getTime()) < 30 * 86400000;
      const badge = item.is_test_product ? "TEST PRODUCT" : item.promotional_price != null ? "Promotion" : newArrival ? "New arrival" : "";
      return `<article class="product-card"><a class="product-cover" href="digital-products.html?product=${encodeURIComponent(item.slug)}" aria-label="View ${escape(item.name)}">${badge ? `<span class="product-badge">${badge}</span>` : ""}${url ? `<img src="${escape(url)}" alt="${escape(item.name)} cover" loading="lazy">` : `<span class="cover-fallback">${escape(category)}</span>`}</a><div class="product-info"><span class="product-category">${escape(category)}</span><h3><a href="digital-products.html?product=${encodeURIComponent(item.slug)}">${escape(item.name)}</a></h3><p>${escape(item.short_description)}</p><span class="product-meta">${escape(item.format || (item.product_type === "software" ? "Digital solution" : "Digital product"))}</span>${item.software_compatibility?`<span class="product-meta">Compatibility: ${escape(item.software_compatibility)}</span>`:""}${/^https:\/\//i.test(item.demo_url||"")?`<a class="product-demo-link" href="${escape(item.demo_url)}" target="_blank" rel="noopener noreferrer">View demonstration</a>`:""}<div class="product-price">${actual == null ? "Request a quotation" : `${money(actual,item.currency)}${item.promotional_price != null ? ` <del>${money(item.price,item.currency)}</del>` : ""}`}</div><button type="button" class="store-button" data-product-action="${escape(item.slug)}">${buttonText}</button></div></article>`;
    }).join("");
  }
  function showProduct(product) {
    const dialog = document.createElement("dialog");
    const assets = (product.assets || []).filter(asset => asset.asset_type === "cover" || asset.asset_type === "preview");
    dialog.className = "product-detail-dialog";
    dialog.innerHTML = `<form method="dialog"><button class="checkout-close" aria-label="Close product details">×</button></form><p class="store-kicker">${escape(state.categories.find(row=>row.id===product.category_id)?.name || "DIGITAL PRODUCT")}</p><h2>${escape(product.name)}${product.is_test_product ? " (TEST PRODUCT)" : ""}</h2><p>${escape(product.description || product.short_description)}</p>${product.software_compatibility?`<p class="product-meta">Compatibility: ${escape(product.software_compatibility)}</p>`:""}<div class="product-previews">${assets.map(asset => `<img src="${escape(imageUrl(asset))}" alt="${escape(asset.display_name || product.name)} preview" loading="lazy">`).join("")}</div>${/^https:\/\//i.test(product.demo_url||"")?`<p><a href="${escape(product.demo_url)}" target="_blank" rel="noopener noreferrer">Open product demonstration ↗</a></p>`:""}<p class="product-price">${product.promotional_price != null ? money(product.promotional_price,product.currency) : product.price == null ? "Request a quotation" : money(product.price,product.currency)}</p><button class="store-button" type="button" data-detail-action>${canCheckout(product) ? "Add to cart" : product.product_type === "personalised" ? "Request personalisation" : "Request details"}</button>`;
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
  function addToCart(product) {
    if (!canCheckout(product) || product.price == null) { requestProduct(product); return; }
    const found = state.cart.find(item => item.slug === product.slug);
    if (found) found.quantity = Math.min(20, found.quantity + 1); else if(state.cart.length < 20) state.cart.push({ slug: product.slug, quantity: 1 });
    saveCart(); openCheckout();
  }

  function openCheckout() {
    const cart = document.querySelector("[data-checkout]");
    if(state.gatewayEnvironment === "unknown"){statusHost.textContent="Catalogue unavailable. Please refresh and try again.";return;}
    const rows = state.cart.map(line => { const p = state.products.find(row => row.slug === line.slug); return canCheckout(p) ? { ...line, product: p, total: Number(p.promotional_price ?? p.price) * line.quantity } : null; }).filter(Boolean);
    state.cart = rows.map(({slug,quantity}) => ({slug,quantity})); saveCart();
    if (!rows.length) { statusHost.textContent = "Your cart is empty. Select an available product first."; closeCheckout(); return; }
    document.querySelector("[data-checkout-summary]").innerHTML = `${rows.map(row => `<div class="checkout-summary-row"><span>${escape(row.product.name)}${row.product.is_test_product?" (TEST)":""} × ${row.quantity} <button type="button" data-remove-line="${escape(row.slug)}">Remove</button></span><strong>${money(row.total,row.product.currency)}</strong></div>`).join("")}<div class="checkout-summary-row"><strong>Total</strong><strong>${money(rows.reduce((sum,row)=>sum+row.total,0),"GHS")}</strong></div>`;
    cart.querySelectorAll("[data-remove-line]").forEach(button=>button.onclick=()=>{state.cart=state.cart.filter(line=>line.slug!==button.dataset.removeLine);saveCart();openCheckout();}); cart.hidden = false; document.body.style.overflow = "hidden";
  }
  function closeCheckout() { document.querySelector("[data-checkout]").hidden = true; document.body.style.overflow = ""; }
  categoriesHost.addEventListener("click", event => { const button = event.target.closest("[data-category]"); if (!button) return; state.category = button.dataset.category; renderCategories(); renderProducts(); });
  productsHost.addEventListener("click", event => { const button = event.target.closest("[data-product-action]"); if (button) { const product = state.products.find(item => item.slug === button.dataset.productAction); if(product) addToCart(product); } });
  promotionsHost?.addEventListener("click", event => { const link = event.target.closest("[data-promotion-product]"); if (!link) return; const product = state.products.find(item => item.id === link.dataset.promotionProduct); if (product) { event.preventDefault(); showProduct(product); } });
  document.querySelector("[data-product-search]").addEventListener("input", event => { state.query = event.target.value.trim().toLowerCase(); renderProducts(); });
  document.querySelector("[data-open-cart]").addEventListener("click", openCheckout);
  document.querySelector("[data-close-checkout]").addEventListener("click", closeCheckout);
  document.querySelector("[data-checkout]").addEventListener("click", event => { if (event.target === event.currentTarget) closeCheckout(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape" && !document.querySelector("[data-checkout]").hidden) closeCheckout(); });
  document.querySelector(".store-menu").addEventListener("click", event => { const open = event.currentTarget.getAttribute("aria-expanded") !== "true"; event.currentTarget.setAttribute("aria-expanded",String(open)); document.querySelector(".store-header nav").classList.toggle("is-open",open); });
  document.querySelector("[data-request-form]").addEventListener("submit", async event => {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector("[type=submit]"); const message = form.querySelector("[data-request-status]"); button.disabled = true; message.textContent = "Sending your request…";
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
        button.textContent = "Requesting recovery code…";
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
      button.textContent = "Verifying…";
      const { data, error } = await lordblessSupabase.functions.invoke("verify-digital-order", {
        body: { reference, email, code: String(values.get("code") || "").trim() },
      });
      if (error) throw error;
      if (data?.status !== "paid") throw new Error(data?.error || "The purchase could not be verified.");
      const receipt = data.receipt || {};
      const isTest = data.environment === "test" || receipt.environment === "test";
      message.textContent = isTest ? "Test payment verified. No real money was received; test purchases do not unlock commercial files." : "Payment verified. Your receipt and available downloads are ready.";
      result.innerHTML = `<div class="receipt-print"><img class="receipt-logo" src="LORDBLESS_Brand_Assets/PNG/02_Horizontal_No_Tagline.png" alt="LORDBLESS CONSULTANCY"><h3>${isTest ? "TEST RECEIPT - NO REAL PAYMENT" : "Official Digital Product Receipt"}</h3><div>Receipt reference: ${escape(receipt.receipt_number)}</div><div>Order reference: ${escape(data.order_reference)}</div><div>Customer: ${escape(data.customer_name && data.customer_name.toLowerCase() !== email ? data.customer_name : email)}</div>${data.customer_name && data.customer_name.toLowerCase() !== email ? `<div>Purchaser email: ${escape(email)}</div>` : ""}<div>Amount paid: ${escape(receipt.currency)} ${Number(receipt.amount_paid || 0).toFixed(2)}</div><div>Payment date: ${escape(data.paid_at ? new Date(data.paid_at).toLocaleString("en-GB") : "Not recorded")}</div><div>Payment reference: ${escape(receipt.payment_reference)}</div><div>Status: ${isTest ? "TEST PAID - NO COMMERCIAL ENTITLEMENT" : "PAID"}</div><div class="receipt-items">${(receipt.snapshot?.items || []).map(item => `<div>${escape(item.name)} x ${Number(item.quantity || 1)} - ${escape(item.currency)} ${Number(item.line_total || 0).toFixed(2)}</div>`).join("")}</div><p>Verified digital product purchase.</p></div><button type="button" class="store-button" data-print-receipt>Print / Save as PDF</button>${(data.products || []).map(product => `<div class="recovery-download"><span>${escape(product.name)} x ${Number(product.quantity || 1)}</span>${(product.files || []).map(file => `<a href="${escape(file.url)}" rel="noopener" target="_blank">Download ${escape(file.name || "product")} (5 min)</a>`).join("") || "Delivery details will be sent separately."}</div>`).join("")}`;
      result.querySelector("[data-print-receipt]")?.addEventListener("click", () => window.print());
    } catch (error) {
      message.textContent = codeLabel.hidden
        ? "We could not send a recovery code. Check the payment reference and purchaser email, then try again later or contact support."
        : "That code is invalid, expired or already used. Check it or request a new code.";
    } finally {
      button.disabled = false;
      button.textContent = codeLabel.hidden ? "Email recovery code" : "Verify code and retrieve purchase";
    }
  });  document.querySelector("[data-checkout-form]").addEventListener("submit", async event => {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector("[type=submit]"); const message = form.querySelector("[data-checkout-status]"); const values = new FormData(form); const lines = state.cart.map(item => ({ slug: item.slug, quantity: item.quantity })); button.disabled = true; message.textContent = "Creating a secure order…";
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
    event.currentTarget.hidden = true;
    form.querySelector("[data-recovery-status]").textContent = "";
    document.querySelector("[data-recovery-result]").replaceChildren();
    form.querySelector('[type="submit"]').textContent = "Email recovery code";
  });
  document.querySelector("[data-quotation-form]").addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget;const button=form.querySelector("[type=submit]");const message=document.querySelector("[data-quotation-message]");const email=String(new FormData(form).get("email")||"").trim().toLowerCase();button.disabled=true;message.textContent="Checking the secure quotation link…";try{const {data,error}=await lordblessSupabase.functions.invoke("accept-digital-product-quotation",{body:{quotation_reference:state.quotationReference,email,token:state.quotationToken}});if(error)throw error;if(!data?.accepted||!data?.quotation)throw new Error(data?.error||"This quotation cannot be accepted.");state.acceptedQuotation={...data.quotation,email};document.querySelector("[data-quotation-details]").innerHTML=`<article class="lbc-dp-detail"><h3>${escape(data.quotation.quotation_reference)}</h3><p>Request ${escape(data.quotation.request_reference)} · ${escape(data.quotation.product_name)}</p><p>${escape(data.quotation.details)}</p><strong>${money(data.quotation.amount,data.quotation.currency)}</strong><p>${data.quotation.request_status==="paid"?"Payment has already been verified for this quotation.":"Quotation accepted."} ${data.quotation.valid_until?`Valid until ${new Date(data.quotation.valid_until).toLocaleDateString("en-GB")}.`:""}</p></article>`;message.textContent=data.quotation.request_status==="paid"?"This quotation has already been paid; use the purchase recovery form to retrieve the receipt.":"Your quotation acceptance has been recorded.";const pay=document.querySelector("[data-quotation-pay]");pay.hidden=!data.quotation.payment_available;pay.onclick=async()=>{pay.disabled=true;message.textContent="Preparing secure payment…";try{const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(state.quotationToken)));const tokenHash=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");const result=await lordblessSupabase.functions.invoke("initialize-digital-quotation",{body:{quotation_reference:state.quotationReference,email,token_hash:tokenHash}});if(result.error)throw result.error;if(!result.data?.authorization_url)throw new Error(result.data?.error||"Secure payment is not available yet.");location.assign(result.data.authorization_url);}catch(error){message.textContent=error?.message||"Secure payment could not be prepared. Please contact our team.";pay.disabled=false;}};}catch(error){message.textContent=error?.message||"The quotation could not be verified. Please contact our team.";}finally{button.disabled=false;}});
  saveCart(); void load();
})();
