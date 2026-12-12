export type DigitalEmailInput = {
  preheader: string; heading: string; name?: string; bodyHtml: string; textBody: string;
  actionUrl?: string; actionLabel?: string; security?: boolean;
};
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character] || character));

export function renderDigitalEmail(input: DigitalEmailInput) {
  const name = input.name ? escapeHtml(input.name) : "there";
  const heading = escapeHtml(input.heading);
  const preheader = escapeHtml(input.preheader);
  const action = input.actionUrl && input.actionLabel
    ? '<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:22px 0"><tr><td bgcolor="#006b54" style="border-radius:7px"><a href="' + escapeHtml(input.actionUrl) + '" style="display:inline-block;padding:13px 20px;color:#ffffff;text-decoration:none;font-family:Arial,sans-serif;font-size:15px;font-weight:bold">' + escapeHtml(input.actionLabel) + '</a></td></tr></table>'
    : "";
  const securityNote = input.security
    ? '<p style="margin:18px 0 0;padding:12px;background:#fff3e8;border-left:3px solid #f46a25;color:#513522;font-size:13px">This is a security message. LORDBLESS will never ask you to forward or disclose a one-time code.</p>'
    : "";
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="x-apple-disable-message-reformatting"><title>' + heading + '</title></head><body style="margin:0;padding:0;background:#fcf7ef"><div style="display:none;max-height:0;overflow:hidden;opacity:0">' + preheader + '</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#fcf7ef"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#fffdfa;border:1px solid #e7e2d9;border-radius:12px;overflow:hidden"><tr><td style="padding:20px 24px;background:#004d3c"><img src="https://lordblessconsultancy.com/LORDBLESS_Brand_Assets/PNG/02_Horizontal_No_Tagline.png" width="210" alt="LORDBLESS CONSULTANCY" style="display:block;width:210px;max-width:80%;height:auto;background:#ffffff;border-radius:4px;padding:4px 7px"></td></tr><tr><td style="padding:28px 28px 12px;font-family:Arial,sans-serif;color:#262a28"><p style="margin:0 0 8px;color:#f46a25;font-size:11px;font-weight:bold;letter-spacing:1.5px">DIGITAL PRODUCTS &amp; RESOURCES</p><h1 style="margin:0 0 18px;color:#004d3c;font-size:25px;line-height:1.25">' + heading + '</h1><p style="margin:0 0 18px;font-size:15px;line-height:1.6">Hello ' + name + ',</p><div style="font-size:15px;line-height:1.65">' + input.bodyHtml + '</div>' + action + securityNote + '</td></tr><tr><td style="padding:18px 28px 22px;border-top:1px solid #e7e2d9;font-family:Arial,sans-serif;color:#59635f;font-size:12px;line-height:1.6"><strong style="color:#004d3c">LORDBLESS CONSULTANCY</strong><br>Connecting People. Moving Possibilities.<br><a href="https://lordblessconsultancy.com/digital-products.html" style="color:#006b54">Digital Products &amp; Resources</a> · <a href="mailto:info@lordblessconsultancy.com" style="color:#006b54">Contact support</a><br><span style="font-size:11px">Learn. Create. Grow. · This service email relates to your purchase or request.</span></td></tr></table></td></tr></table></body></html>';
  const text = input.heading + '\n\nHello ' + (input.name || "there") + ',\n\n' + input.textBody + (input.actionUrl && input.actionLabel ? '\n\n' + input.actionLabel + ': ' + input.actionUrl : "") + '\n\nLORDBLESS CONSULTANCY\nConnecting People. Moving Possibilities.\nSupport: info@lordblessconsultancy.com';
  return { html, text };
}
