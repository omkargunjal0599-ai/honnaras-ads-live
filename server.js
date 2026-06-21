/**
 * Honnaras Arts & Lifestyle — Live Meta Ads Dashboard
 * -----------------------------------------------------
 * A tiny Express server that fetches FRESH data from the Meta Marketing API
 * on every visit (with a short cache to stay within rate limits) and serves
 * a static dashboard that auto-loads it.
 *
 * Required environment variables (see .env.example):
 *   META_ACCESS_TOKEN  - a long-lived Meta access token with ads_read scope
 *   AD_ACCOUNT_ID      - your ad account id WITHOUT the "act_" prefix
 *   (optional) PORT, CACHE_TTL_SECONDS, GRAPH_VERSION
 */

const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const TOKEN = process.env.META_ACCESS_TOKEN || "";
const AD_ACCOUNT_ID = (process.env.AD_ACCOUNT_ID || "1550627399601408").replace(/^act_/, "");
const GRAPH = process.env.GRAPH_VERSION || "v21.0";
const CACHE_TTL = (parseInt(process.env.CACHE_TTL_SECONDS, 10) || 60) * 1000;
const BASE = `https://graph.facebook.com/${GRAPH}`;

app.use(express.static(path.join(__dirname, "public")));

/* ---------- tiny in-memory cache so we don't hammer Meta ---------- */
const cache = new Map();
function cacheGet(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_TTL) return hit.v;
  return null;
}
function cacheSet(key, v) { cache.set(key, { t: Date.now(), v }); }

/* ---------- helpers to read Meta's "actions" arrays ---------- */
function actionVal(actions, types) {
  if (!Array.isArray(actions)) return 0;
  for (const t of types) {
    const row = actions.find((a) => a.action_type === t);
    if (row) return Number(row.value) || 0;
  }
  return 0;
}
const ADD_TO_CART = ["omni_add_to_cart", "add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"];
const CHECKOUT = ["omni_initiated_checkout", "initiate_checkout", "offsite_conversion.fb_pixel_initiate_checkout"];
const PURCHASE = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"];
const LINK_CLICK = ["link_click"];

async function graph(pathPart, params) {
  const url = new URL(`${BASE}/${pathPart}`);
  url.searchParams.set("access_token", TOKEN);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url.toString());
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || "Meta API error");
  return json;
}

const INSIGHT_FIELDS =
  "spend,impressions,reach,clicks,ctr,cpc,cpm,frequency,actions,action_values,purchase_roas";

function shapeRow(r) {
  const spend = Number(r.spend) || 0;
  const purchases = actionVal(r.actions, PURCHASE);
  const revenue = actionVal(r.action_values, PURCHASE);
  const roasArr = Array.isArray(r.purchase_roas) ? Number(r.purchase_roas[0]?.value) : 0;
  const roas = roasArr || (spend ? revenue / spend : 0);
  return {
    spend,
    impressions: Number(r.impressions) || 0,
    reach: Number(r.reach) || 0,
    clicks: Number(r.clicks) || 0,
    ctr: Number(r.ctr) || 0,
    cpc: Number(r.cpc) || 0,
    cpm: Number(r.cpm) || 0,
    frequency: Number(r.frequency) || 0,
    linkClicks: actionVal(r.actions, LINK_CLICK),
    addToCart: actionVal(r.actions, ADD_TO_CART),
    checkout: actionVal(r.actions, CHECKOUT),
    purchases,
    revenue,
    roas,
  };
}

/* ---------- the one endpoint the frontend calls ---------- */
app.get("/api/insights", async (req, res) => {
  const preset = String(req.query.preset || "today");
  const validPresets = ["today", "yesterday", "last_7d", "last_30d"];
  const datePreset = validPresets.includes(preset) ? preset : "today";

  if (!TOKEN) {
    return res.status(200).json({ demo: true, message: "No META_ACCESS_TOKEN set — showing sample data.", ...SAMPLE(datePreset) });
  }

  const cacheKey = `insights:${datePreset}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json({ ...cached, cached: true });

  try {
    const acct = `act_${AD_ACCOUNT_ID}`;

    // 1) account-level totals for the selected preset
    const accountResp = await graph(`${acct}/insights`, {
      fields: INSIGHT_FIELDS,
      level: "account",
      date_preset: datePreset,
    });
    const account = accountResp.data && accountResp.data[0] ? shapeRow(accountResp.data[0]) : shapeRow({});

    // 2) per-campaign performance for the selected preset
    const campResp = await graph(`${acct}/insights`, {
      fields: "campaign_id,campaign_name," + INSIGHT_FIELDS,
      level: "campaign",
      date_preset: datePreset,
      limit: "100",
    });

    // 3) recent (last_3d) campaign spend → tells us who is actually DELIVERING now
    const recentResp = await graph(`${acct}/insights`, {
      fields: "campaign_id,spend",
      level: "campaign",
      date_preset: "last_3d",
      limit: "100",
    });
    const recentSpend = {};
    (recentResp.data || []).forEach((r) => { recentSpend[r.campaign_id] = Number(r.spend) || 0; });

    // 4) campaign meta (name + status) so we can list paused ones too
    const metaResp = await graph(`${acct}/campaigns`, {
      fields: "id,name,effective_status,status",
      limit: "100",
    });
    const campMeta = {};
    (metaResp.data || []).forEach((c) => { campMeta[c.id] = c; });

    const insightsById = {};
    (campResp.data || []).forEach((r) => { insightsById[r.campaign_id] = r; });

    const campaigns = (metaResp.data || []).map((c) => {
      const r = insightsById[c.id];
      const delivering = (recentSpend[c.id] || 0) > 0;
      const shaped = r ? shapeRow(r) : shapeRow({});
      return {
        id: c.id,
        name: c.name,
        effectiveStatus: c.effective_status,
        delivering,
        ...shaped,
      };
    }).sort((a, b) => b.spend - a.spend);

    const payload = {
      demo: false,
      preset: datePreset,
      account,
      campaigns,
      fetchedAt: new Date().toISOString(),
    };
    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    res.status(502).json({ error: true, message: err.message });
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true, hasToken: !!TOKEN, account: AD_ACCOUNT_ID }));

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => console.log(`Honnaras Meta Ads dashboard running on http://localhost:${PORT}`));

/* ---------- sample fallback (only used when no token is configured) ---------- */
function SAMPLE(preset) {
  const scale = preset === "today" ? 0.05 : preset === "yesterday" ? 0.08 : preset === "last_7d" ? 0.5 : 1;
  const s = (n) => Math.round(n * scale);
  const account = {
    spend: s(17090), impressions: s(270987), reach: s(174868), clicks: s(21351),
    ctr: 7.88, cpc: 0.8, cpm: 63.1, frequency: 1.55,
    linkClicks: s(6644), addToCart: s(486), checkout: s(112), purchases: s(14),
    revenue: s(24600), roas: 1.44,
  };
  const campaigns = [
    { id: "1", name: "North India Campaign", effectiveStatus: "ACTIVE", delivering: true,
      spend: s(12376), impressions: s(208895), reach: s(129948), clicks: s(11647), ctr: 5.58, cpc: 1.06, cpm: 59.24, frequency: 1.61,
      linkClicks: s(5556), addToCart: s(412), checkout: s(96), purchases: s(13), revenue: s(21287), roas: 1.72 },
    { id: "2", name: "Karnataka Campaign", effectiveStatus: "ACTIVE", delivering: false,
      spend: s(4714), impressions: s(62092), reach: s(44920), clicks: s(9704), ctr: 15.63, cpc: 0.49, cpm: 75.92, frequency: 1.38,
      linkClicks: s(1088), addToCart: s(74), checkout: s(16), purchases: s(1), revenue: s(707), roas: 0.15 },
    { id: "3", name: "Advantage+ Sales | Customer Signal + DD Test", effectiveStatus: "PAUSED", delivering: false, spend: 0, impressions: 0, reach: 0, clicks: 0, ctr: 0, cpc: 0, cpm: 0, frequency: 0, linkClicks: 0, addToCart: 0, checkout: 0, purchases: 0, revenue: 0, roas: 0 },
    { id: "4", name: "Honnaras — Retargeting | 10% Off", effectiveStatus: "PAUSED", delivering: false, spend: 0, impressions: 0, reach: 0, clicks: 0, ctr: 0, cpc: 0, cpm: 0, frequency: 0, linkClicks: 0, addToCart: 0, checkout: 0, purchases: 0, revenue: 0, roas: 0 },
  ];
  return { preset, account, campaigns, fetchedAt: new Date().toISOString() };
}
