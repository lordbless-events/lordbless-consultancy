(() => {
  "use strict";
  const esc = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const money = (currency,value) => esc(currency || "") + " " + Number(value || 0).toFixed(2);
  function markup(receipt, details = {}) {
    const snapshot=receipt?.snapshot||{},items=Array.isArray(snapshot.items)?snapshot.items:[];
    const test=receipt?.environment==="test"||details.environment==="test";
    const date=receipt?.issued_at?new Date(receipt.issued_at).toLocaleDateString("en-GB"):"Not recorded";
    const paid=details.paid_at?new Date(details.paid_at).toLocaleString("en-GB"):"Not recorded";
    return '<div class="lbc-digital-receipt"><div class="receipt-controls"><label>Paper size <select data-receipt-size><option value="A5">A5 portrait</option><option value="A4">A4 portrait</option></select></label><button type="button" data-receipt-print>Print / Save as PDF</button></div><article class="receipt-print"><header class="receipt-header"><img class="receipt-logo" src="LORDBLESS_Brand_Assets/PNG/02_Horizontal_No_Tagline.png" alt="LORDBLESS CONSULTANCY"><div><strong>LORDBLESS CONSULTANCY</strong><small>Connecting People. Moving Possibilities.</small></div><span class="receipt-label">'+(test?"TEST RECEIPT":"PAYMENT RECEIPT")+'</span></header>'+(test?'<p class="receipt-test-warning">TEST TRANSACTION · NO REAL PAYMENT RECEIVED</p>':"")+'<div class="receipt-title"><h3>Digital Product Payment Receipt</h3><span>'+(test?"TEST PAID":"PAID")+'</span></div><div class="receipt-meta"><div><small>Receipt number</small><strong>'+esc(receipt?.receipt_number||"Not recorded")+'</strong></div><div><small>Issue date</small><strong>'+esc(date)+'</strong></div><div><small>Order reference</small><strong>'+esc(details.order_reference||"Not recorded")+'</strong></div></div><div class="receipt-customer"><h4>Customer</h4><p><strong>'+esc(details.customer_name&&details.customer_name.trim()?details.customer_name:"Purchaser")+'</strong><br>'+esc(details.customer_email||"")+'</p></div><div class="receipt-table-wrap"><table class="receipt-table"><thead><tr><th>Product</th><th>Qty</th><th>Unit price</th><th>Discount</th><th>Total</th></tr></thead><tbody>'+(
      items.map(item=>'<tr><td>'+esc(item.name||"Digital product")+'</td><td>'+Number(item.quantity||1)+'</td><td>'+money(item.currency||receipt?.currency,item.unit_price)+'</td><td>'+money(item.currency||receipt?.currency,item.discount)+'</td><td>'+money(item.currency||receipt?.currency,item.line_total)+'</td></tr>').join("")
      ||'<tr><td colspan="5">Item details are not present in the receipt snapshot.</td></tr>')+'</tbody></table></div><div class="receipt-totals"><p><span>Subtotal</span><strong>'+money(receipt?.currency,snapshot.subtotal)+'</strong></p><p><span>Discount</span><strong>− '+money(receipt?.currency,snapshot.discount)+'</strong></p><p class="receipt-paid"><span>Total paid</span><strong>'+money(receipt?.currency,receipt?.amount_paid)+'</strong></p></div><div class="receipt-payment"><p><span>Payment provider</span><strong>Paystack</strong></p><p><span>Payment method</span><strong>'+esc(receipt?.payment_method||"Not recorded")+'</strong></p><p><span>Payment reference</span><strong>'+esc(receipt?.payment_reference||"Not recorded")+'</strong></p><p><span>Payment date</span><strong>'+esc(paid)+'</strong></p><p><span>Status</span><strong>'+(test?"TEST · NO COMMERCIAL ENTITLEMENT":"Verified / Paid")+'</strong></p></div><footer class="receipt-footer"><strong>Thank you for choosing LORDBLESS CONSULTANCY.</strong><span>lordblessconsultancy.com · info@lordblessconsultancy.com</span><span>Learn. Create. Grow. · Electronic receipt for your records.</span><a href="https://lordblessconsultancy.com/digital-products.html">Explore additional digital products</a></footer></article></div>';
  }
  function mount(host,receipt,details={}){
    host.innerHTML=markup(receipt,details);
    host.querySelector("[data-receipt-print]")?.addEventListener("click",()=>{
      const paper=host.querySelector("[data-receipt-size]")?.value||"A5";
      const printWindow=window.open("","_blank");
      if(!printWindow){window.alert("Allow the receipt print window, then try again.");return;}
      const article=host.querySelector(".receipt-print").outerHTML;
      printWindow.document.open();
      const styleUrl=new URL(document.body.classList.contains("digital-store")?"css/digital-receipt.css":"../css/digital-receipt.css",location.href).href;
      printWindow.document.write('<!doctype html><html><head><meta charset="utf-8"><title>LORDBLESS Payment Receipt</title><link rel="stylesheet" href="'+styleUrl+'"></head><body class="receipt-print-window '+(paper==="A4"?"receipt-paper-a4":"receipt-paper-a5")+'">'+article+'</body></html>');
      printWindow.document.close();printWindow.focus();
      printWindow.addEventListener("load",()=>{printWindow.print();},{once:true});
    });
  }
  window.LBCDigitalReceipt={markup,mount};
})();
