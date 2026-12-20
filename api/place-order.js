// Public checkout endpoint — atomic order placement via Postgres RPC:
// stock decrement + order insert + promo usage + loyalty points in ONE transaction.
import { cors, logOrderEvent, guardedVerify } from '../server/auth.js';
import { alertOwner } from '../server/ownerAlert.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const H = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' };

export default async function handler(req, res) {
  cors(req, res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'POST only' });
  if (!SERVICE_KEY)            return res.status(500).json({ error: 'service key missing' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  // ── Voucher check for the checkout promo box (codes are no longer publicly readable)
  if (body && body.check_promo) {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const now = Date.now(); const rl = (globalThis.__sbPromoRL ||= new Map());
    const hits = (rl.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000); hits.push(now); rl.set(ip, hits);
    if (hits.length > 20) return res.status(429).json({ error: 'Too many tries — please wait a few minutes.' });
    const code = String(body.check_promo).trim().toUpperCase().slice(0, 40);
    const r = await fetch(`${SUPABASE_URL}/rest/v1/sb_promos?code=eq.${encodeURIComponent(code)}&active=eq.true&select=code,discount_type,discount_value,min_order,max_uses,uses_count,expires_at&limit=1`, { headers: H });
    const [p] = r.ok ? await r.json() : [];
    if (!p) return res.status(404).json({ error: 'Invalid or expired promo code.' });
    if (p.expires_at && new Date(p.expires_at).getTime() < now) return res.status(410).json({ error: 'This promo code has expired.' });
    if (p.max_uses > 0 && (p.uses_count || 0) >= p.max_uses) return res.status(410).json({ error: 'This promo code has reached its usage limit.' });
    return res.status(200).json({ promo: { code: p.code, discount_type: p.discount_type, discount_value: p.discount_value, min_order: p.min_order || 0 } });
  }
  const { orderData, promo } = body || {};
  if (!orderData || !orderData.order_number || !orderData.customer_name)
    return res.status(400).json({ error: 'invalid order' });
  delete orderData.id;

  // ── SECURITY (2026-12-14): never trust money fields from a browser ──────────
  // Only a logged-in admin (owner / staff — Create Order, Walk-in, Scan Station,
  // prepare-order) may set source manual/walkin, custom shipping or a discount.
  // A public checkout gets shipping computed HERE from settings + inventory and
  // no client discount; every item must be a priced inventory item.
  const hasCred = !!(body.token || body.password);
  const cred = hasCred ? await guardedVerify(req, { password: body.password, token: body.token }, 'place-order') : null;
  if (hasCred && !cred) return res.status(401).json({ error: 'unauthorized' });
  let serverPromo = promo || null;
  if (!cred) {
    try {
      const fixed = await secureWebsiteOrder(orderData);
      if (fixed.error) return res.status(fixed.status || 400).json({ error: fixed.error, item_code: fixed.item_code });
    } catch (e) {
      return res.status(503).json({ error: 'checkout temporarily unavailable — please try again' });
    }
    serverPromo = null;
  }

  try {
    // P1: duplicate-checkout protection. A double-click or network retry sends
    // the same cart again with a NEW order number — catch it server-side: same
    // contact, same item set, same total within 10 minutes ⇒ return the order
    // that already exists instead of charging stock twice.
    try {
      const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const dq = await fetch(
        `${SUPABASE_URL}/rest/v1/sb_orders?contact_number=eq.${encodeURIComponent(orderData.contact_number || '')}` +
        `&status=neq.cancelled&created_at=gte.${encodeURIComponent(since)}&select=order_number,total,items,invoice_url&limit=5`,
        { headers: H },
      );
      if (dq.ok) {
        const newIds = (orderData.items || []).map((i) => String(i.id)).sort().join('|');
        const dup = (await dq.json()).find((o) =>
          o.total === orderData.total &&
          (o.items || []).map((i) => String(i.id)).sort().join('|') === newIds && newIds !== '');
        if (dup) {
          logOrderEvent({ order_number: dup.order_number, actor: 'customer', action: 'duplicate_checkout_blocked', new_value: { attempted_order_number: orderData.order_number } });
          return res.status(200).json({ order: { ...orderData, order_number: dup.order_number, invoice_url: dup.invoice_url || null }, duplicate: true });
        }
      }
    } catch { /* duplicate check is best-effort — never blocks a real checkout */ }

    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/sb_place_order`, {
      method: 'POST', headers: H,
      body: JSON.stringify({ order_data: orderData, promo: serverPromo }),
    });
    const text = await r.text();
    if (!r.ok) {
      const m = text.match(/OUT_OF_STOCK:([^"\\]+)/);
      if (m) return res.status(409).json({ error: 'out_of_stock', item_code: m[1] });
      if (/PROMO_INVALID/.test(text)) return res.status(400).json({ error: 'That promo code is invalid, expired, used up, or below its minimum order.' });
      if (/UNPRICED_ITEM/.test(text)) return res.status(409).json({ error: 'item not available online' });
      return res.status(r.status).json({ error: text });
    }
    const order = JSON.parse(text || 'null');

    // GAS retired (2026-11-26, Pia's call): the old Google-Sheet mirror and the
    // GAS generate_invoice wait are gone — they were the 15–20 s "Placing
    // order…" hang. Invoices are native (admin Generate Invoice / auto flows);
    // only the instant confirmation email remains here.
    // Owner alert for customer checkouts only (not orders made by the admin or staff).
    // Runs next to the customer email, so it adds little or no waiting time.
    const ownerAlert = order && !cred ? alertOwner(order) : null;
    if (order) {
      // Nike/Adidas-style "order received" email with photos, right away.
      // Non-fatal; sb_email_log keeps the record either way.
      if (order.customer_email) {
        try {
          const host = req.headers['x-forwarded-host'] || req.headers.host;
          await fetch(`https://${host}/api/send-order-email`, {
            method: 'POST', signal: AbortSignal.timeout(12000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: process.env.ADMIN_PASSWORD, order_number: order.order_number, type: 'order_received' }),
          });
        } catch (e) { /* non-fatal */ }
      }
    }
    await ownerAlert;
    // P1 audit trail: order creation entry
    logOrderEvent({ order_number: order.order_number, actor: cred ? (cred.kind === 'owner' ? 'OWNER' : cred.staff.id) : 'customer', action: 'create',
      new_value: { total: order.total, items: (order.items || []).length, payment_method: order.payment_method, source: order.source || 'website' } });

    // Analytics: trusted server-side purchase event (anonymous ids from the client;
    // unique index on order_number prevents duplicates; failures never block the order)
    try {
      const a = body.analytics || {};
      await fetch(`${SUPABASE_URL}/rest/v1/sb_visitor_events`, {
        method: 'POST',
        headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          session_id: String(a.session_id || 'unknown').slice(0, 64),
          visitor_id: String(a.visitor_id || 'unknown').slice(0, 64),
          event_type: 'purchase',
          order_number: order.order_number,
          item_code: (order.items && order.items[0] && String(order.items[0].id || '').slice(0, 40)) || null,
          event_data: { total: order.total || 0, items: (order.items || []).length, payment_method: order.payment_method || '' },
        }),
      });
    } catch { /* analytics is never load-bearing */ }

    return res.status(200).json({ order });
  } catch (e) {
    return res.status(500).json({ error: String(e) });
  }
}


// Rebuild the money fields of a PUBLIC checkout from server data.
async function secureWebsiteOrder(orderData) {
  orderData.source = 'website';
  const items = Array.isArray(orderData.items) ? orderData.items : [];
  if (!items.length) return { error: 'empty cart', status: 400 };
  const norm = (c) => String(c || '').toUpperCase().replace(/\s+/g, '');
  const codes = [...new Set(items.map((i) => norm(i && i.id)))];
  if (codes.some((c) => !c || c === 'PO')) return { error: 'item not available online', status: 409 };
  const list = codes.map((c) => `"${c.replace(/"/g, '')}"`).join(',');
  const [invR, setR] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/sb_inventory?item_code=in.(${encodeURIComponent(list)})&select=item_code,category,selling_price,srp`, { headers: H }),
    fetch(`${SUPABASE_URL}/rest/v1/sb_settings?key=eq.shipping&select=value`, { headers: H }),
  ]);
  if (!invR.ok || !setR.ok) throw new Error('lookup failed');
  const inv = new Map((await invR.json()).map((r) => [norm(r.item_code), r]));
  for (const c of codes) {
    const r = inv.get(c);
    if (!r || !(Number(r.selling_price) > 0 || Number(r.srp) > 0)) return { error: 'item not available online', status: 409, item_code: c };
  }
  // Price every line HERE from inventory (+ the live flash campaign). The DB RPC
  // only re-prices pairs whose whole row is filled in (a NULL unit_cost made it
  // fall back to the browser's price), so the browser's price is never trusted.
  const nowIso = new Date().toISOString();
  const fr = await fetch(`${SUPABASE_URL}/rest/v1/sb_flash_sales?status=eq.active&starts_at=lte.${encodeURIComponent(nowIso)}&ends_at=gt.${encodeURIComponent(nowIso)}&select=item_codes,sale_price,percent,stock_limit,sold,starts_at&order=starts_at.desc`, { headers: H });
  const flashes = fr.ok ? await fr.json() : [];
  for (const it of items) {
    const c = norm(it.id); const r = inv.get(c);
    let price = Number(r.selling_price) > 0 ? Number(r.selling_price) : Number(r.srp);
    const f = flashes.find((x) => (x.stock_limit == null || x.sold < x.stock_limit) && (x.item_codes || []).some((k) => norm(k) === c));
    if (f) price = f.sale_price != null ? Number(f.sale_price) : Math.max(Math.floor(price * (100 - (Number(f.percent) || 0)) / 100), 0);
    it.price = price;
  }
  orderData.subtotal = items.reduce((s, it) => s + it.price * Math.max(1, parseInt(it.qty, 10) || 1), 0);
  const [row] = await setR.json();
  let cfg = {}; try { cfg = typeof row?.value === 'string' ? JSON.parse(row.value) : (row?.value || {}); } catch {}
  const num = (v, d) => (Number(v) > 0 ? Number(v) : d);
  let pairs = 0, apparel = 0;
  for (const it of items) {
    const q = Math.max(1, parseInt(it.qty, 10) || 1);
    const c = norm(it.id);
    const cat = String(inv.get(c)?.category || '').toLowerCase();
    if (cat === 'apparel' || /^AP\d/i.test(c)) apparel += q; else pairs += q;
  }
  orderData.shipping_fee = num(cfg.per_item, 25000) * pairs
    + (apparel > 0 ? num(cfg.apparel_first, 15000) + num(cfg.apparel_addl, 10000) * (apparel - 1) : 0);
  // a voucher code may pass through; the database validates it and computes the
  // discount itself — the browser's discount amount is always discarded
  orderData.discount_amount = 0;
  orderData.total = orderData.subtotal + orderData.shipping_fee;
  if (orderData.promo_code != null) orderData.promo_code = String(orderData.promo_code).trim().toUpperCase().slice(0, 40);
  return {};
}
