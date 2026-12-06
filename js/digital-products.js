(() => {
  "use strict";
  const productsHost = document.querySelector("[data-products]");
  const categoriesHost = document.querySelector("[data-categories]");
  const promotionsHost = document.querySelector("[data-promotions]");
  const statusHost = document.querySelector("[data-store-status]");
  const state = { categories: [], products: [], promotions: [], category: "all", query: "", cart: [], gatewayEnvironment: "unknown" };
  const money = (amount, currency) => `${currency || "GHS"} ${Number(amount || 0).toFixed(2)}`;
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const cartKey = "lbc.digital-products.cart.v1";
  try { state.cart = JSON.parse(localStorage.getItem(cartKey) || "[]").filter(item => item && typeof item.slug === "string" && Number.isInteger(item.quantity) && item.quantity > 0); } catch { state.cart = []; }
  function saveCart() { localStorage.setItem(cartKey, JSON.stringify(state.cart)); document.querySelector("[data-cart-count]").textContent = String(state.cart.reduce((n, item) => n + item.quantity, 0)); }
  function imageUrl(asset) { return asset?.url || ""; }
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
      if (returnedReference) { statusHost.textContent = "Checkout returned. Enter your purchaser email and payment reference to request an emailed recovery code."; document.querySelector('[data-recovery-form] [name="reference"]').value = returnedReference; document.querySelector("[data-recovery-form]").scrollIntoView({ block: "center" }); }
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
    if (!products.length) { productsHost.innerHTML = `<p class="store-status">No published products match this selection.</p>`; return; }
    productsHost.innerHTML = products.map(item => {
      const cover = item.assets?.find(asset => asset.asset_type === "cover");
      const url = imageUrl(cover);
      const category = state.categories.find(row => row.id === item.category_id)?.name || "Digital resource";
      const actual = item.promotional_price ?? item.price;
      const buttonText = item.direct_checkout_available ? "Buy now" : item.product_type === "personalised" ? "Request personalisation" : "Request details";
      const newArrival = item.published_at && (Date.now() - new Date(item.published_at).getTime()) < 30 * 86400000;
      const badge = item.is_test_product ? "TEST PRODUCT" : item.promotional_price != null ? "Promotion" : Number(item.sales_count) > 0 && Number(item.sales_count) === Math.max(...state.products.map(p => Number(p.sales_count)||0)) ? "Best seller" : newArrival ? "New arrival" : "";
      return `<article class="product-card"><a class="product-cover" href="digital-products.html?product=${encodeURIComponent(item.slug)}" aria-label="View ${escape(item.name)}">${badge ? `<span class="product-badge">${badge}</span>` : ""}${url ? `<img src="${escape(url)}" alt="${escape(item.name)} cover" loading="lazy">` : `<span class="cover-fallback">${escape(category)}</span>`}</a><div class="product-info"><span class="product-category">${escape(category)}</span><h3><a href="digital-products.html?product=${encodeURIComponent(item.slug)}">${escape(item.name)}</a></h3><p>${escape(item.short_description)}</p><span class="product-meta">${escape(item.format || (item.product_type === "software" ? "Digital solution" : "Digital product"))}</span><div class="product-price">${actual == null ? "Request a quotation" : `${money(actual,item.currency)}${item.promotional_price != null ? ` <del>${money(item.price,item.currency)}</del>` : ""}`}</div><button type="button" class="store-button" data-product-action="${escape(item.slug)}">${buttonText}</button></div></article>`;
    }).join("");
  }
  function showProduct(product) {
    const dialog = document.createElement("dialog");
    const assets = (product.assets || []).filter(asset => asset.asset_type === "cover" || asset.asset_type === "preview");
    dialog.className = "product-detail-dialog";
    dialog.innerHTML = `<form method="dialog"><button class="checkout-close" aria-label="Close product details">×</button></form><p class="store-kicker">${escape(state.categories.find(row=>row.id===product.category_id)?.name || "DIGITAL PRODUCT")}</p><h2>${escape(product.name)}${product.is_test_product ? " (TEST PRODUCT)" : ""}</h2><p>${escape(product.description || product.short_description)}</p><div class="product-previews">${assets.map(asset => `<img src="${escape(imageUrl(asset))}" alt="${escape(asset.display_name || product.name)} preview" loading="lazy">`).join("")}</div><p class="product-price">${product.promotional_price != null ? money(product.promotional_price,product.currency) : product.price == null ? "Request a quotation" : money(product.price,product.currency)}</p><button class="store-button" type="button" data-detail-action>${product.direct_checkout_available ? "Add to cart" : product.product_type === "personalised" ? "Request personalisation" : "Request details"}</button>`;
    document.body.append(dialog); dialog.showModal(); dialog.addEventListener("close", () => { dialog.remove(); const url = new URL(location.href); url.searchParams.delete("product"); history.replaceState(null,"",url); });
    dialog.querySelector("[data-detail-action]").addEventListener("click", () => { dialog.close(); addToCart(product); });
  }
  function requestProduct(product) {
    const form=document.querySelector("[data-request-form]");
    form.elements.product_slug.value=product.slug;
    form.elements.type.value=product.product_type === "software" ? "software" : product.product_type === "personalised" ? "personalised" : "other";
    form.elements.specifications.value=`Product: ${product.name}\n\n`;
    document.querySelector("#request").scrollIntoView(); form.elements.specifications.focus({preventScroll:true});
  }
  function addToCart(product) {
    if (!product.direct_checkout_available || product.price == null) { requestProduct(product); return; }
    const found = state.cart.find(item => item.slug === product.slug);
    if (found) found.quantity = Math.min(20, found.quantity + 1); else if(state.cart.length < 20) state.cart.push({ slug: product.slug, quantity: 1 });
    saveCart(); openCheckout();
  }

  function openCheckout() {
    const cart = document.querySelector("[data-checkout]");
    if(state.gatewayEnvironment === "unknown"){statusHost.textContent="Catalogue unavailable. Please refresh and try again.";return;}
    const rows = state.cart.map(line => { const p = state.products.find(row => row.slug === line.slug); return p?.direct_checkout_available ? { ...line, product: p, total: Number(p.promotional_price ?? p.price) * line.quantity } : null; }).filter(Boolean);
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
    event.preventDefault(); const form=event.currentTarget; const button=form.querySelector("[type=submit]"); const message=form.querySelector("[data-recovery-status]"); const result=document.querySelector("[data-recovery-result]"); const values=new FormData(form); button.disabled=true; message.textContent="Checking your purchase…"; result.innerHTML="";
    try { const {data,error}=await lordblessSupabase.functions.invoke("verify-digital-order",{body:{reference:String(values.get("reference")||"").trim(),email:String(values.get("email")||"").trim()}}); if(error)throw error; if(data?.status!=="paid"){message.textContent=data?.message||"Payment is not verified yet. Try again shortly."; if(data?.recovery_required){form.elements.reference.value="";form.elements.reference.placeholder="Paste the emailed LBCREC code";form.elements.reference.focus();} return;} const receipt=data.receipt||{}; const isTest=data.environment==="test" || receipt.environment==="test"; message.textContent=isTest?"Test payment verified. No real money was received.":"Payment verified. Your receipt and available downloads are ready."; result.innerHTML=`<div class="receipt-print"><strong>LORDBLESS CONSULTANCY</strong><h3>${isTest?"TEST RECEIPT — No real payment":"Official Digital Product Receipt"}</h3><div>Receipt: ${escape(receipt.receipt_number)}</div><div>Order: ${escape(data.order_reference)}</div><div>Customer email: ${escape(values.get("email"))}</div><div>Amount paid: ${escape(receipt.currency)} ${Number(receipt.amount_paid||0).toFixed(2)}</div><div>Payment reference: ${escape(receipt.payment_reference)}</div><div>Status: ${isTest?"TEST PAID":"PAID"}</div><div class="receipt-items">${(receipt.snapshot?.items||[]).map(item=>`<div>${escape(item.name)} × ${Number(item.quantity||1)} — ${escape(item.currency)} ${Number(item.line_total||0).toFixed(2)}</div>`).join("")}</div><p>Verified digital product purchase.</p></div><button type="button" data-print-receipt>Print / Save as PDF</button>${(data.products||[]).map(product=>`<div class="recovery-download"><span>${escape(product.name)} × ${Number(product.quantity||1)}</span>${(product.files||[]).map(file=>`<a href="${escape(file.url)}" rel="noopener" target="_blank">Download ${escape(file.name||"product")} (5 min)</a>`).join("")||"Delivery details will be sent separately."}</div>`).join("")}`; result.querySelector("[data-print-receipt]")?.addEventListener("click",()=>window.print()); } catch(error){message.textContent="Purchase recovery could not be completed. Check your email and reference or request a new recovery code.";} finally{button.disabled=false;}
  });
  document.querySelector("[data-checkout-form]").addEventListener("submit", async event => {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector("[type=submit]"); const message = form.querySelector("[data-checkout-status]"); const values = new FormData(form); const lines = state.cart.map(item => ({ slug: item.slug, quantity: item.quantity })); button.disabled = true; message.textContent = "Creating a secure order…";
    try { const { data, error } = await lordblessSupabase.functions.invoke("initialize-digital-order", { body: { name: values.get("name"), email: values.get("email"), phone: values.get("phone"), consent: values.get("consent") === "on", items: lines } }); if (error) throw error; if (!data?.authorization_url) throw new Error("Secure checkout did not return a payment link."); location.assign(data.authorization_url); } catch (error) { message.textContent = "Checkout is temporarily unavailable. Please try again or contact our team."; button.disabled = false; }
  });
  saveCart(); void load();
})();
