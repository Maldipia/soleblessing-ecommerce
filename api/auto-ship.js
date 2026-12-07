// Auto-ship: an order that has a waybill (tracking_reference) but is not yet
// shipped gets marked shipped and the customer gets the shipped email.
// Owner's rule (2026-12-07): "if there's waybill then auto shipped already
// then send email." Runs on a Vercel cron; Vercel authenticates cron calls
// with Authorization: Bearer <CRON_SECRET> automatically.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const CRON_SECRET = process.env.CRON_SECRET || '';

const H = () => ({
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  'Content-Type': 'application/json',
  'x-sb-actor': 'auto-ship (waybill)', // sb_activity_log attribution
});

const DONE = new Set(['shipped', 'delivered', 'completed', 'cancelled', 'refunded']);

export default async function handler(req, res) {
  const auth = String(req.headers.authorization || '');
  const ok = CRON_SECRET && auth === `Bearer ${CRON_SECRET}`;
  if (!ok) return res.status(401).json({ error: 'unauthorized' });

  // Orders with a waybill that are not yet shipped
  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/sb_orders?tracking_reference=not.is.null&select=order_number,customer_name,customer_email,status,courier,tracking_reference`,
    { headers: H() },
  );
  const rows = (await r.json().catch(() => [])) || [];
  const todo = rows.filter((o) => o.tracking_reference && String(o.tracking_reference).trim().length >= 6 && !DONE.has(String(o.status || '').toLowerCase()));

  const results = [];
  for (const o of todo) {
    const at = new Date().toISOString();
    const up = await fetch(`${SUPABASE_URL}/rest/v1/sb_orders?order_number=eq.${encodeURIComponent(o.order_number)}`, {
      method: 'PATCH',
      headers: { ...H(), Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'shipped', shipped_at: at, shipped_by: 'auto (waybill)', updated_at: at }),
    });
    let email = { sent: false, reason: o.customer_email ? null : 'no email on order' };
    if (up.ok && o.customer_email && ADMIN_PASSWORD) {
      try {
        const host = req.headers['x-forwarded-host'] || req.headers.host || 'www.soleblessingofficial.com';
        const er = await fetch(`https://${host}/api/send-order-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: ADMIN_PASSWORD, order_number: o.order_number, type: 'shipped' }),
        });
        const out = await er.json().catch(() => ({}));
        email = er.ok ? { sent: true, to: o.customer_email } : { sent: false, reason: out.error || `send failed (${er.status})` };
      } catch (e) {
        email = { sent: false, reason: String((e && e.message) || e) };
      }
    }
    // order log (same table the Orders tab reads)
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/sb_order_log`, {
        method: 'POST',
        headers: { ...H(), Prefer: 'return=minimal' },
        body: JSON.stringify({ order_number: o.order_number, actor: 'auto-ship (waybill)', action: 'shipped',
          old_value: { status: o.status }, new_value: { status: 'shipped', courier: o.courier, tracking: o.tracking_reference, email } }),
      });
    } catch { /* log is best-effort */ }
    results.push({ order: o.order_number, shipped: up.ok, email });
  }
  return res.status(200).json({ checked: rows.length, shipped: results.length, results });
}
