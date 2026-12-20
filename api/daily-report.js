// Daily sales report to the owner, sent just after midnight Manila by a Vercel
// cron (Authorization: Bearer <CRON_SECRET>, added by Vercel itself).
// Read-only: it only reads sb_orders. Totals only, no customer details.
// Same sales rule as the admin dashboard: every order that is not cancelled,
// by the date it was created.
import { sendBrandedEmail } from '../server/mailer.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const CRON_SECRET = process.env.CRON_SECRET || '';
const OWNER = process.env.ORDER_ALERT_EMAIL || '';
const DAY = 86400000;
const MNL = 8 * 3600000;
const PAGE = 1000;

const peso = (c) => '₱' + Math.round((c || 0) / 100).toLocaleString('en-PH');
const manilaDate = (t) => new Date(+new Date(t) + MNL).toISOString().slice(0, 10);

// now → { day, monthStart, prevStart, prevEnd } as YYYY-MM-DD, Manila dates.
// `day` is yesterday. The comparison is the same number of days last month.
export function period(now) {
  const day = manilaDate(+now - DAY);
  const [y, m, d] = day.split('-').map(Number);
  const iso = (Y, M, D) => new Date(Date.UTC(Y, M, D)).toISOString().slice(0, 10);
  const lastOfPrev = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return { day, monthStart: iso(y, m - 1, 1), prevStart: iso(y, m - 2, 1), prevEnd: iso(y, m - 2, Math.min(d, lastOfPrev)) };
}

export function summarize(orders, p) {
  const sum = (from, to) => {
    const l = orders.filter((o) => { const d = manilaDate(o.created_at); return d >= from && d <= to; });
    const ok = l.filter((o) => o.status !== 'cancelled');
    return { orders: ok.length, cancelled: l.length - ok.length, total: ok.reduce((s, o) => s + (o.total || 0), 0) };
  };
  return { day: sum(p.day, p.day), month: sum(p.monthStart, p.day), prev: sum(p.prevStart, p.prevEnd) };
}

async function readOrders(query) {
  const all = [];
  for (let offset = 0; ; offset += PAGE) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/sb_orders?${query}&order=id.asc&limit=${PAGE}&offset=${offset}`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` }, signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`orders read failed (${r.status})`);
    const rows = await r.json();
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}

export default async function handler(req, res) {
  if (!CRON_SECRET || String(req.headers.authorization || '') !== `Bearer ${CRON_SECRET}`) return res.status(401).json({ error: 'unauthorized' });
  if (!OWNER || !SERVICE_KEY) { console.error('daily report: not configured'); return res.status(500).json({ error: 'not configured' }); }
  try {
    const p = period(new Date());
    const since = new Date(`${p.prevStart}T00:00:00+08:00`).toISOString();
    const [orders, open] = await Promise.all([
      readOrders(`select=status,total,created_at&created_at=gte.${encodeURIComponent(since)}`),
      readOrders('select=status&status=in.(pending,paid,processing)'),
    ]);
    const s = summarize(orders, p);
    const count = (st) => open.filter((o) => o.status === st).length;
    const change = s.prev.total ? Math.round((s.month.total / s.prev.total - 1) * 1000) / 10 : null;
    const rows = [
      ['Sales', peso(s.day.total)], ['Orders', s.day.orders], ['Cancelled', s.day.cancelled],
      [`Month to date (${p.monthStart} to ${p.day})`, `${peso(s.month.total)}, ${s.month.orders} orders`],
      [`Same days last month (${p.prevStart} to ${p.prevEnd})`, `${peso(s.prev.total)}, ${s.prev.orders} orders${change === null ? '' : `, change ${change}%`}`],
      ['New, not yet paid', count('pending')], ['Paid', count('paid')], ['To pack', count('processing')],
    ];
    const out = await sendBrandedEmail({
      to: OWNER,
      subject: `SoleBlessing Daily Report ${p.day}: ${peso(s.day.total)}, ${s.day.orders} orders`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#0d2430"><h2 style="margin:0 0 14px">SoleBlessing Daily Report, ${p.day}</h2>
<table cellpadding="0" cellspacing="0" style="width:100%;font-size:14px">${rows.map(([k, v]) => `<tr><td style="padding:7px 12px 7px 0;color:#6b7278">${k}</td><td style="padding:7px 0"><b>${v}</b></td></tr>`).join('')}</table>
<p style="font-size:13px;color:#6b7278">Sales are all orders that are not cancelled, the same as the admin dashboard.</p></div>`,
    });
    if (!out.success) throw new Error(out.message);
    console.log(`daily report ${p.day}: sent`);
    return res.status(200).json({ ok: true, date: p.day });
  } catch (e) {
    console.error('daily report: FAILED', e && e.message);
    return res.status(500).json({ error: 'report failed' });
  }
}
