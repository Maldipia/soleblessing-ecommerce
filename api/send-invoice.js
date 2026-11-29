// Admin-only: email an order's invoice to the customer via NSB SYSTEM's own
// branded Gmail sender (sendInvoiceEmail). Marks invoice_sent_at on sb_orders
// so the dashboard shows the green "Sent" state. Sheet column P also gets SENT.
import { verifyCredential, guardedVerify, isOwnerOrManager, cors, logOrderEvent } from '../server/auth.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const GAS_HOOK = process.env.GAS_ORDER_WEBHOOK || '';

export default async function handler(req, res) {
  cors(req, res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!SERVICE_KEY || !ADMIN_PASSWORD) return res.status(500).json({ error: 'server not configured' });
  if (!GAS_HOOK) return res.status(500).json({ error: 'GAS_ORDER_WEBHOOK not set' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const { password, order_number } = body || {};
  const cred = await guardedVerify(req, { password, token: body && body.token }, 'send-invoice');
  if (!isOwnerOrManager(cred)) return res.status(401).json({ error: 'unauthorized' });
  if (!order_number) return res.status(400).json({ error: 'order_number required' });

  try {
    const r = await fetch(GAS_HOOK, {
      method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'send_invoice', orderId: order_number }),
    });
    const text = await r.text();
    let out; try { out = JSON.parse(text); } catch { out = { success: false, message: 'GAS returned non-JSON' }; }
    if (!out.success) return res.status(422).json({ error: out.message || out.error || 'send failed' });

    const sentAt = new Date().toISOString();
    await fetch(`${SUPABASE_URL}/rest/v1/sb_orders?order_number=eq.${encodeURIComponent(order_number)}`, {
      method: 'PATCH',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_sent_at: sentAt, updated_at: sentAt }),
    }).catch(() => {});

    // Audit: who approved & sent the invoice.
    const actor = cred.kind === 'owner' ? 'OWNER' : (cred.staff && cred.staff.id) || 'STAFF';
    await logOrderEvent({ order_number, actor, action: 'invoice_sent', new_value: { email: out.email || null } });

    // If this order came from a native order-form request, move that request
    // forward: converted → invoiced (linkage via converted_order_number).
    // Awaited: an un-awaited write can be lost when the serverless function
    // freezes right after the response.
    await fetch(`${SUPABASE_URL}/rest/v1/sb_order_requests?converted_order_number=eq.${encodeURIComponent(order_number)}&status=eq.converted`, {
      method: 'PATCH',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'invoiced' }),
    }).catch(() => {});

    return res.status(200).json({ ok: true, email: out.email, sent_at: sentAt });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message || e) });
  }
}
