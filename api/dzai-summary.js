// Read-only store totals for the owner's private assistant screen.
// GET with Authorization: Bearer <key>. Only the SHA-256 of the key is stored
// here (DZAI_READ_KEY_HASH), so the key itself is never in Vercel.
// It only reads sb_orders. Counts and totals only: no customer names, contacts,
// addresses, order numbers or payment proofs ever leave this endpoint.
// Same rules as the admin dashboard: sales are every order that is not
// cancelled, by the date it was created; New, Paid and To Pack are its tabs.
import { createHash, timingSafeEqual } from 'node:crypto';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DAY = 86400000;
const MNL = 8 * 3600000;
const PAGE = 1000;
const manilaDate = (t) => new Date(+new Date(t) + MNL).toISOString().slice(0, 10);

export function allowed(header, hash) {
  const m = /^Bearer (\S{32,200})$/.exec(String(header || ''));
  if (!m || !/^[a-f0-9]{64}$/.test(hash || '')) return false;
  return timingSafeEqual(createHash('sha256').update(m[1]).digest(), Buffer.from(hash, 'hex'));
}

// recent: orders since the start of this month or 7 days ago, whichever is earlier.
// open: every order still New, Paid or To Pack, or with a payment proof to check.
export function summary(recent, open, now) {
  const today = manilaDate(now);
  const sales = (from, to = today) => {
    const l = recent.filter((o) => { const d = manilaDate(o.created_at); return o.status !== 'cancelled' && d >= from && d <= to; });
    return { orders: l.length, total: l.reduce((s, o) => s + (o.total || 0), 0) / 100 };
  };
  const group = (test) => {
    const l = open.filter(test);
    const oldest = l.reduce((a, o) => Math.min(a, +new Date(o.created_at)), +now);
    return { orders: l.length, total: l.reduce((s, o) => s + (o.total || 0), 0) / 100, oldestDays: l.length ? Math.floor((+now - oldest) / DAY) : 0 };
  };
  const yesterday = manilaDate(+now - DAY);
  return {
    at: new Date(now).toISOString(), date: today,
    today: sales(today), yesterday: sales(yesterday, yesterday),
    last7: sales(manilaDate(+now - 6 * DAY)), month: sales(`${today.slice(0, 7)}-01`),
    waiting: {
      new: group((o) => o.status === 'pending'),
      paid: group((o) => o.status === 'paid'),
      toPack: group((o) => o.status === 'processing'),
      proofToCheck: group((o) => o.payment_status === 'submitted' && o.status !== 'cancelled'),
    },
  };
}

async function readOrders(query) {
  const all = [];
  for (let offset = 0; ; offset += PAGE) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/sb_orders?select=status,payment_status,total,created_at&${query}&order=id.asc&limit=${PAGE}&offset=${offset}`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` }, signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`orders read failed (${r.status})`);
    const rows = await r.json();
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method not allowed' });
  if (!allowed(req.headers.authorization, process.env.DZAI_READ_KEY_HASH)) return res.status(401).json({ error: 'unauthorized' });
  if (!SERVICE_KEY) { console.error('dzai summary: not configured'); return res.status(500).json({ error: 'not configured' }); }
  try {
    const now = new Date();
    const month = new Date(`${manilaDate(now).slice(0, 7)}-01T00:00:00+08:00`);
    const week = new Date(`${manilaDate(+now - 6 * DAY)}T00:00:00+08:00`);
    const since = new Date(Math.min(+month, +week)).toISOString();
    const [recent, open] = await Promise.all([
      readOrders(`created_at=gte.${encodeURIComponent(since)}`),
      readOrders('or=(status.in.(pending,paid,processing),payment_status.eq.submitted)'),
    ]);
    return res.status(200).json(summary(recent, open, now));
  } catch (e) {
    console.error('dzai summary: FAILED', e && e.message);
    return res.status(500).json({ error: 'summary failed' });
  }
}
