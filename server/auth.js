// Shared credential verification for all admin-gated API endpoints.
// Lives OUTSIDE api/ so Vercel doesn't expose it as a route; endpoints import it.
//
// P1 session hardening: the browser no longer stores the admin password.
// Login issues a signed, 7-day token (HMAC-SHA256). Every gated endpoint
// accepts { token } — and still accepts { password } so sessions created
// before this change keep working until their next login.
// The HMAC secret includes ADMIN_PASSWORD, so rotating the owner password
// in Vercel env invalidates every outstanding token at once.
import { createHmac, timingSafeEqual } from 'node:crypto';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days — phones stay signed in

const secret = () => `sb-session|${SERVICE_KEY}|${ADMIN_PASSWORD}`;
const b64u = (s) => Buffer.from(s).toString('base64url');
const sign = (payload) => createHmac('sha256', secret()).update(payload).digest('base64url');

export function safeEq(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  const max = Math.max(Buffer.byteLength(a), Buffer.byteLength(b), 1);
  const ba = Buffer.alloc(max), bb = Buffer.alloc(max);
  ba.write(a); bb.write(b);
  return timingSafeEqual(ba, bb) && a.length === b.length;
}

export function makeToken(identity, role) {
  const payload = b64u(JSON.stringify({ i: identity, r: role, exp: Date.now() + TOKEN_TTL_MS }));
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  try {
    const [payload, sig] = String(token || '').split('.');
    if (!payload || !sig || !safeEq(sign(payload), sig)) return null;
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!d || typeof d.exp !== 'number' || d.exp < Date.now()) return null;
    return d; // { i, r, exp }
  } catch { return null; }
}

async function staffList() {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/sb_settings?key=eq.staff_admins&select=value`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    });
    const [row] = r.ok ? await r.json() : [];
    return row ? JSON.parse(row.value || '[]') : [];
  } catch { return []; }
}

// → null | { kind:'owner' } | { kind:'staff', staff:{ id, role, color, ... } }
export async function verifyCredential({ password, token } = {}) {
  if (token) {
    const d = readToken(token);
    if (!d) return null;
    if (d.i === 'OWNER') return { kind: 'owner' };
    // staff token: honor later deactivation by re-checking the live list
    const s = (await staffList()).find((x) => x && x.active !== false && String(x.id) === String(d.i));
    return s ? { kind: 'staff', staff: s } : null;
  }
  if (password != null && password !== '') {
    if (ADMIN_PASSWORD && safeEq(password, ADMIN_PASSWORD)) return { kind: 'owner' };
    const s = (await staffList()).find((x) => x && x.active !== false && String(x.pin) === String(password));
    return s ? { kind: 'staff', staff: s } : null;
  }
  return null;
}

// Convenience: owner or manager (what most gated endpoints require).
export const isOwnerOrManager = (v) => !!v && (v.kind === 'owner' || v.staff?.role === 'manager');

// CORS: the admin and store APIs are only ever called from the site itself.
const ORIGINS = new Set(['https://www.soleblessingofficial.com', 'https://soleblessingofficial.com']);
export function cors(req, res) {
  const o = String(req.headers.origin || '');
  res.setHeader('Access-Control-Allow-Origin', ORIGINS.has(o) ? o : 'https://www.soleblessingofficial.com');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST,GET,OPTIONS');
}

// Best-effort order activity logging (actor attribution for the audit trail).
export async function logOrderEvent(entries) {
  try {
    const rows = (Array.isArray(entries) ? entries : [entries]).filter((e) => e && e.order_number && e.action);
    if (!rows.length) return;
    await fetch(`${SUPABASE_URL}/rest/v1/sb_order_log`, {
      method: 'POST',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(rows),
    });
  } catch { /* logging must never break the operation */ }
}

// ── Brute-force guard shared by EVERY endpoint that accepts a password / PIN ──
// Same rules as /api/admin: per-IP 5 failures / 10 min on this instance, or 10
// failures across all instances (sb_auth_events) → 15-min lockout. Without this,
// the non-admin endpoints (invoice, email, upload, receipt…) were an unthrottled
// side door for guessing the owner password or the 6-digit staff PINs.
const G_WINDOW_MS = 10 * 60 * 1000, G_LOCK_MS = 15 * 60 * 1000, G_MEM_MAX = 5, G_DB_MAX = 10;
const gMem = (globalThis.__sbAuthRL ||= new Map());
const gIp = (req) => String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
const gH = () => ({ apikey: process.env.SUPABASE_SERVICE_ROLE_KEY || '', Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY || ''}`, 'Content-Type': 'application/json' });
const G_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
async function gDbFails(ip) {
  try {
    const since = new Date(Date.now() - G_WINDOW_MS).toISOString();
    const r = await fetch(`${G_URL}/rest/v1/sb_auth_events?ip=eq.${encodeURIComponent(ip)}&ok=eq.false&created_at=gte.${encodeURIComponent(since)}&select=id&limit=${G_DB_MAX + 1}`, { headers: gH() });
    const rows = r.ok ? await r.json().catch(() => []) : [];
    return Array.isArray(rows) ? rows.length : 0;
  } catch { return 0; }
}
export async function guardedVerify(req, creds = {}, op = 'endpoint') {
  const ip = gIp(req), now = Date.now();
  let e = gMem.get(ip);
  if (!e) { e = { fails: [], lockUntil: 0 }; gMem.set(ip, e); }
  e.fails = e.fails.filter((t) => now - t < G_WINDOW_MS);
  if (e.lockUntil > now) return null;
  const supplied = (creds.password != null && creds.password !== '') || !!creds.token;
  // a password/PIN guess is refused outright once the IP is over the shared limit
  if (supplied && !creds.token && (await gDbFails(ip)) >= G_DB_MAX) { e.lockUntil = now + G_LOCK_MS; return null; }
  const cred = await verifyCredential(creds);
  if (!cred && supplied) {
    e.fails.push(now);
    try { await fetch(`${G_URL}/rest/v1/sb_auth_events`, { method: 'POST', headers: { ...gH(), Prefer: 'return=minimal' }, body: JSON.stringify({ ip, ok: false, role: null, op }) }); } catch {}
    if (e.fails.length >= G_MEM_MAX) e.lockUntil = now + G_LOCK_MS;
  } else if (cred) e.fails = [];
  return cred;
}
