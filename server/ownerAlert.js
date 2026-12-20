// "New order" email to the store owner. The address comes from the
// ORDER_ALERT_EMAIL environment variable (this repo is public, so it is never
// written here); without it, no alert is sent.
// Strictly non-fatal: never throws, and gives up after 8 seconds, so a mail
// problem can never block or break a customer's checkout.
import { sendBrandedEmail } from './mailer.js';

const peso = (c) => '₱' + Math.round((c || 0) / 100).toLocaleString('en-PH');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));

export function buildOwnerAlert(o, { form = false } = {}) {
  const items = Array.isArray(o.items) ? o.items : [];
  const rows = [
    ['Order', o.order_number],
    ['Customer', o.customer_name],
    ['Contact', o.contact_number],
    ['Payment', o.payment_method],
    ...(form ? [] : [['Total', peso(o.total)]]),
    ...items.map((i) => ['Item', `${i.name || i.id || ''} · Size ${i.size || '-'} · Qty ${i.qty || 1}`]),
    ...(form ? [['Next step', 'Order form only: add the items and prices in the admin.']] : []),
  ];
  const subject = (form
    ? `🛒 New order form: ${o.order_number} · ${o.customer_name || ''} · SoleBlessing`
    : `🛒 New order: ${o.order_number} · ${peso(o.total)} · SoleBlessing`).replace(/[\r\n]+/g, ' ');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#0d2430">
    <h2 style="margin:0 0 14px">New SoleBlessing order</h2>
    <table cellpadding="0" cellspacing="0" style="width:100%;font-size:14px">${rows.map(([k, v]) =>
      `<tr><td style="padding:7px 12px 7px 0;color:#6b7278;vertical-align:top">${esc(k)}</td><td style="padding:7px 0"><b>${esc(v)}</b></td></tr>`).join('')}</table>
    <p style="margin:18px 0"><a href="https://www.soleblessingofficial.com/admin" style="background:#0d2430;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">Open the admin</a></p>
  </div>`;
  return { subject, html };
}

export async function alertOwner(order, opts) {
  const to = process.env.ORDER_ALERT_EMAIL || '';
  if (!to || !order) return;
  let timer;
  try {
    const timeout = new Promise((r) => { timer = setTimeout(() => r({ success: false, message: 'timed out' }), 8000); });
    const out = await Promise.race([sendBrandedEmail({ to, ...buildOwnerAlert(order, opts) }), timeout]);
    console.log(`owner alert ${order.order_number}: ${out.success ? 'sent' : `FAILED ${out.message}`}`);
  } catch (e) {
    console.error(`owner alert ${order.order_number}: FAILED`, e && e.message);
  } finally { clearTimeout(timer); }
}
