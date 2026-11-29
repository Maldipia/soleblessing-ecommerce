// Scan Station — scan-to-sell / scan-to-pack / scan-to-ship + QR sticker queue.
// Every action is validated HERE (server-side) and written to sb_order_log with
// the authenticated actor, so the scan log is trustworthy regardless of device.
//
// Order lifecycle used (same statuses the rest of the system already knows):
//   pending/paid  →  processing (= PACKED, every pair scanned)  →  shipped  →  delivered
// Stock is untouched here: a pair already leaves stock when its order is created
// (sb_place_order), and cancelling still restocks via the existing trigger.
import { logOrderEvent } from './auth.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const H = () => ({ apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' });

export const normCode = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');
// A QR sticker holds https://soleblessingofficial.com/inventory/<CODE>; accept that or a bare code.
export const codeFromScan = (raw) => {
  const s = String(raw || '').trim();
  const m = s.match(/\/inventory\/([^/?#\s]+)/i);
  return normCode(m ? decodeURIComponent(m[1]) : s);
};
const isPO = (id) => !id || normCode(id) === 'PO';
const itemCodes = (o) => (Array.isArray(o?.items) ? o.items : []).map((i) => normCode(i && i.id)).filter((c) => !isPO(c));
const OPEN = 'status=not.in.(cancelled,delivered)';
const ORDER_COLS = 'order_number,customer_name,facebook_name,customer_email,status,payment_status,payment_method,items,courier,tracking_reference,city,region,source,created_at,packed_at,packed_by,shipped_at,shipped_by';

async function get(path) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: H() });
  if (!r.ok) throw new Error(`read failed (${r.status})`);
  return r.json();
}
// PostgREST caps a response at 1000 rows — page through anything that can be bigger
async function getAll(path, page = 1000) {
  const out = [];
  for (let off = 0; off < 20000; off += page) {
    const rows = await get(`${path}&limit=${page}&offset=${off}`);
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}
async function patch(path, data) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: 'PATCH', headers: { ...H(), Prefer: 'return=representation' }, body: JSON.stringify(data),
  });
  if (!r.ok) throw new Error(`update failed (${r.status}): ${(await r.text()).slice(0, 160)}`);
  return r.json();
}
async function orderByNumber(no) {
  const [o] = await get(`sb_orders?order_number=eq.${encodeURIComponent(no)}&select=${ORDER_COLS}&limit=1`);
  return o || null;
}
// open order(s) holding this pair — items is jsonb [{id, name, ...}]
async function openOrdersForCode(code) {
  const variants = [...new Set([code, code.toLowerCase()])];
  const out = [];
  for (const v of variants) {
    const rows = await get(`sb_orders?items=cs.${encodeURIComponent(JSON.stringify([{ id: v }]))}&${OPEN}&select=${ORDER_COLS}&order=created_at.desc&limit=5`);
    for (const r of rows) if (!out.find((x) => x.order_number === r.order_number)) out.push(r);
  }
  return out;
}

export async function handleFulfill({ body, actor, ownerOrManager, req, res }) {
  const action = String(body.action || '');
  try {
    // ── look up a scanned pair (QR, typed code, or box barcode) ───────────────
    if (action === 'lookup') {
      const raw = String(body.code || '').trim();
      if (!raw) return res.status(400).json({ error: 'code required' });
      const code = codeFromScan(raw);
      const cols = 'item_code,name,sku,size,brand,srp,selling_price,status,condition,barcode,qr_printed_at';
      let [pair] = await get(`sb_inventory?item_code=eq.${encodeURIComponent(code)}&select=${cols}&limit=1`);
      if (!pair) {
        // a factory box barcode is per model+size, not per pair → offer the matches
        const digits = raw.replace(/\D/g, '');
        const cands = digits.length >= 8
          ? await get(`sb_inventory?barcode=eq.${encodeURIComponent(digits)}&status=eq.Available&select=${cols}&order=item_code.asc&limit=10`)
          : [];
        if (cands.length === 1) pair = cands[0];
        else return res.status(200).json({ found: false, code, candidates: cands });
      }
      const orders = await openOrdersForCode(normCode(pair.item_code));
      return res.status(200).json({ found: true, pair, open_orders: orders });
    }

    // ── queues for the Pack and Ship tabs ────────────────────────────────────
    if (action === 'queue') {
      const since = new Date(Date.now() - 60 * 86400000).toISOString();
      const rows = await get(`sb_orders?status=in.(pending,paid,processing)&created_at=gte.${encodeURIComponent(since)}&select=${ORDER_COLS}&order=created_at.asc&limit=300`);
      const cod = (o) => /\bcod\b|cash on delivery/i.test(String(o.payment_method || ''));
      const withPairs = rows.filter((o) => itemCodes(o).length);
      return res.status(200).json({
        to_pack: withPairs.filter((o) => o.status === 'paid' || (o.status === 'pending' && cod(o))),
        to_ship: withPairs.filter((o) => o.status === 'processing'),
      });
    }

    // ── packing: one scan ────────────────────────────────────────────────────
    if (action === 'pack_scan') {
      const code = codeFromScan(body.code);
      let o = body.order_number ? await orderByNumber(String(body.order_number)) : null;
      if (!o) {
        // no order picked yet: the first scanned pair selects its open order
        const open = (await openOrdersForCode(code)).filter((x) => !['shipped', 'processing'].includes(x.status));
        if (!open.length) {
          await logOrderEvent({ order_number: 'SCAN', actor, action: 'pack_scan', new_value: { code, ok: false, reason: 'no open order' } });
          return res.status(200).json({ ok: false, code, reason: `${code} is not in any order waiting to be packed` });
        }
        o = open[0];
      }
      const codes = itemCodes(o);
      const ok = codes.includes(code);
      await logOrderEvent({ order_number: o.order_number, actor, action: 'pack_scan', new_value: { code, ok } });
      return res.status(200).json({ ok, code, order: o, codes,
        reason: ok ? null : `${code} is not in ${o.order_number} — put it back, nothing changed` });
    }

    // ── packing: confirm (every pair must have been scanned) ─────────────────
    if (action === 'pack') {
      const o = await orderByNumber(String(body.order_number || ''));
      if (!o) return res.status(404).json({ error: 'order not found' });
      if (['shipped', 'delivered', 'cancelled'].includes(o.status)) return res.status(409).json({ error: `order is already ${o.status}` });
      const scanned = new Set((Array.isArray(body.codes) ? body.codes : []).map(normCode));
      const missing = itemCodes(o).filter((c) => !scanned.has(c));
      if (missing.length) return res.status(409).json({ error: `scan the remaining pair(s) first: ${missing.join(', ')}`, missing });
      const at = new Date().toISOString();
      const [u] = await patch(`sb_orders?order_number=eq.${encodeURIComponent(o.order_number)}`,
        { status: 'processing', packed_at: at, packed_by: actor, updated_at: at });
      await logOrderEvent({ order_number: o.order_number, actor, action: 'packed',
        old_value: { status: o.status }, new_value: { status: 'processing', codes: [...scanned] } });
      return res.status(200).json({ ok: true, order: u });
    }

    // ── shipping: tracking saved → shipped (+ customer email when configured) ─
    if (action === 'ship') {
      const o = await orderByNumber(String(body.order_number || ''));
      if (!o) return res.status(404).json({ error: 'order not found' });
      if (['shipped', 'delivered', 'cancelled'].includes(o.status)) return res.status(409).json({ error: `order is already ${o.status}` });
      if (!o.packed_at && !(ownerOrManager && body.force)) return res.status(409).json({ error: 'not packed yet — scan-pack this order first' });
      const courier = String(body.courier || '').trim();
      const tracking = String(body.tracking || '').trim().toUpperCase();
      if (!courier) return res.status(400).json({ error: 'courier required' });
      if (tracking.length < 6) return res.status(400).json({ error: 'tracking number required' });
      const at = new Date().toISOString();
      const data = { status: 'shipped', courier, tracking_reference: tracking, shipped_at: at, shipped_by: actor, updated_at: at };
      if (body.receipt_url) data.shipping_receipt_url = String(body.receipt_url);
      const [u] = await patch(`sb_orders?order_number=eq.${encodeURIComponent(o.order_number)}`, data);
      await logOrderEvent({ order_number: o.order_number, actor, action: 'shipped',
        old_value: { status: o.status }, new_value: { status: 'shipped', courier, tracking } });
      // customer email (same native sender the Orders tab uses); never blocks shipping
      let email = { sent: false, reason: o.customer_email ? null : 'no email on this order' };
      if (o.customer_email && ADMIN_PASSWORD) {
        try {
          const host = req.headers['x-forwarded-host'] || req.headers.host || 'www.soleblessingofficial.com';
          const r = await fetch(`https://${host}/api/send-order-email`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: ADMIN_PASSWORD, order_number: o.order_number, type: 'shipped' }),
          });
          const out = await r.json().catch(() => ({}));
          email = r.ok ? { sent: true, to: o.customer_email } : { sent: false, reason: out.error || 'send failed' };
        } catch (e) { email = { sent: false, reason: String(e && e.message || e) }; }
      }
      return res.status(200).json({ ok: true, order: u, email });
    }

    // ── a scanned sale was created (Create Order happens in the usual modal) ──
    if (action === 'sell_log') {
      const no = String(body.order_number || '');
      if (!no) return res.status(400).json({ error: 'order_number required' });
      await logOrderEvent({ order_number: no, actor, action: 'scan_sell', new_value: { codes: (body.codes || []).map(normCode) } });
      return res.status(200).json({ ok: true });
    }

    // ── QR stickers: which Available pairs still need one, and mark printed ──
    if (action === 'qr_pending') {
      const rows = await getAll(`sb_inventory?status=eq.Available&qr_printed_at=is.null&select=item_code,name,size,sku&order=item_code.asc`);
      return res.status(200).json({ rows });
    }
    if (action === 'qr_mark') {
      const codes = (Array.isArray(body.codes) ? body.codes : []).map(normCode).filter(Boolean).slice(0, 500);
      if (!codes.length) return res.status(400).json({ error: 'codes required' });
      const list = codes.map((c) => `"${c.replace(/"/g, '')}"`).join(',');
      const rows = await patch(`sb_inventory?item_code=in.(${encodeURIComponent(list)})`, { qr_printed_at: new Date().toISOString() });
      return res.status(200).json({ ok: true, marked: rows.length });
    }

    // ── today's scan log (owner / manager) ───────────────────────────────────
    if (action === 'scan_log') {
      if (!ownerOrManager) return res.status(403).json({ error: 'not allowed' });
      const since = new Date(Date.now() - 2 * 86400000).toISOString();
      const rows = await get(`sb_order_log?action=in.(scan_sell,pack_scan,packed,shipped)&created_at=gte.${encodeURIComponent(since)}&select=order_number,actor,action,new_value,created_at&order=created_at.desc&limit=150`);
      const counts = {};
      for (const o of await getAll('sb_orders?select=status&order=id.asc')) counts[o.status] = (counts[o.status] || 0) + 1;
      return res.status(200).json({ rows, counts });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message || e) });
  }
}
