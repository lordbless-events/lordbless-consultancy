import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
const paystackEnvironment = Deno.env.get("PAYSTACK_ENVIRONMENT") || "test";
const publicCheckoutEnabled = Deno.env.get("DIGITAL_PUBLIC_CHECKOUT_ENABLED") === "true";
const returnSalt = Deno.env.get("DIGITAL_PURCHASE_RETURN_SALT") || "";
const origins = new Set(["https://lordblessconsultancy.com", "http://127.0.0.1:5500", "http://localhost:5500", ...(Deno.env.get("PORTAL_ALLOWED_ORIGINS") || "").split(",").map(v => v.trim()).filter(Boolean)]);
function reply(status: number, body: unknown, origin?: string) {
  const headers = new Headers({ "Content-Type": "application/json", "Vary": "Origin" });
  if (origin && origins.has(origin)) { headers.set("Access-Control-Allow-Origin", origin); headers.set("Access-Control-Allow-Headers", "authorization, x-client-info, apikey, content-type"); headers.set("Access-Control-Allow-Methods", "POST, OPTIONS"); }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}
Deno.serve(async request => {
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") return reply(204, {}, origin);
  if (origin && !origins.has(origin)) return reply(403, { error: "Origin is not allowed." });
  if (request.method !== "POST" || !url || !key) return reply(503, { error: "The product catalogue service is unavailable." }, origin);
  try {
    const service = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await service.rpc("list_published_digital_storefront");
    if (error) throw error;
    const { data: settings, error: settingsError } = await service.from("digital_product_settings")
      .select("gateway_environment").eq("id", true).maybeSingle();
    if (settingsError) throw settingsError;
    for (const product of data?.products || []) {
      for (const asset of product.assets || []) {
        const { data: signed, error: signingError } = await service.storage.from("lbc-digital-previews").createSignedUrl(asset.storage_path, 3600);
        if (signingError) throw signingError;
        asset.url = signed.signedUrl;
        delete asset.storage_path;
      }
    }
    for (const promotion of data?.promotions || []) {
      if (!promotion.banner_path) { promotion.banner_url = ""; continue; }
      const { data: signed, error: signingError } = await service.storage.from("lbc-digital-previews").createSignedUrl(promotion.banner_path, 3600);
      if (signingError) throw signingError;
      promotion.banner_url = signed.signedUrl;
      delete promotion.banner_path;
    }
    const placements = ["storefront","product_detail","cart","recovery","delivery","footer"];
    const campaignResults = await Promise.all(placements.map(p_placement => service.rpc("list_active_digital_product_campaigns", { p_placement })));
    const campaignError = campaignResults.find(result => result.error)?.error;
    if (campaignError) console.warn("Optional campaign query unavailable");
    const internalCampaigns = [...new Map(campaignResults.flatMap(result => result.error ? [] : (result.data || [])).map(campaign => [campaign.id, campaign])).values()];
    for (const campaign of internalCampaigns) {
      if (campaign.banner_path) {
        const { data: signed, error: signingError } = await service.storage.from("lbc-digital-previews").createSignedUrl(campaign.banner_path, 3600);
        if (signingError) console.warn("Optional campaign image unavailable");
        campaign.banner_url = signed?.signedUrl || "";
      }
    }
    const campaigns = internalCampaigns.map(({id,campaign_type,title,body,product_id,destination_url,placements,priority,starts_at,ends_at,banner_url}) =>
      ({id,campaign_type,title,body,product_id,destination_url,placements,priority,starts_at,ends_at,banner_url}));
    const storefront = data || { categories: [], products: [], promotions: [] };
    storefront.gateway_environment = settings?.gateway_environment || "unknown";
    storefront.checkout_enabled = settings?.gateway_environment === "live"
      && paystackEnvironment === "live" && paystackKey.startsWith("sk_live_")
      && publicCheckoutEnabled && returnSalt.length >= 32;
    storefront.campaigns = campaigns;
    return reply(200, storefront, origin);
  } catch (error) { return reply(500, { error: (error as Error)?.message || "Published products could not be loaded." }, origin); }
});
