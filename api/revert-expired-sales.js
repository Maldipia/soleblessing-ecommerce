// Auto-revert expired countdowns: when a countdown campaign (sb_flash_sales)
// passes its ends_at, every pair that is still below its clearance_price is
// restored to clearance_price (the sale ends and prices go back to normal).
// Runs on a Vercel cron; Vercel sends Authorization: Bearer <CRON_SECRET>.
//
// Safety: the DB function only acts on a campaign whose status is 'active' AND
// whose ends_at passed within the last 36h, so a stale/old 'active' record can
// never trigger a mass revert. Pass ?dry=1 to preview without changing prices.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const CRON_SECRET = process.env.CRON_SECRET || '';

export default async function handler(req, res) {
  const auth = String(req.headers.authorization || '');
  const ok = CRON_SECRET && auth === `Bearer ${CRON_SECRET}`;
  if (!ok) return res.status(401).json({ error: 'unauthorized' });

  const dry = String(req.query?.dry || '') === '1' || req.query?.dry === true;

  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/revert_expired_countdowns`, {
      method: 'POST',
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        'Content-Type': 'application/json',
        'x-sb-actor': 'countdown-revert (cron)',
      },
      body: JSON.stringify({ dry }),
    });
    const out = await r.json().catch(() => null);
    if (!r.ok) return res.status(502).json({ error: 'rpc failed', status: r.status, detail: out });
    return res.status(200).json({ ok: true, result: out });
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}
