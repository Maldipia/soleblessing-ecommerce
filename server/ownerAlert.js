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

export function buildReviewAlert(r) {
  const rows = [['Stars', `${r.rating} of 5`], ['Shoe', r.sku], ['Customer', r.customer_name], ['Comment', r.comment]].filter(([, v]) => v);
  return {
    subject: `${r.rating <= 3 ? '⚠️' : '⭐'} New review: ${r.rating} of 5 stars · SoleBlessing`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#0d2430">
    <h2 style="margin:0 0 14px">New SoleBlessing review</h2>
    <table cellpadding="0" cellspacing="0" style="width:100%;font-size:14px">${rows.map(([k, v]) =>
      `<tr><td style="padding:7px 12px 7px 0;color:#6b7278;vertical-align:top">${esc(k)}</td><td style="padding:7px 0"><b>${esc(v)}</b></td></tr>`).join('')}</table>
    <p style="margin:18px 0"><a href="https://www.soleblessingofficial.com/admin" style="background:#0d2430;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">Open the admin</a></p>
  </div>`,
  };
}

async function send(label, build) {
  const to = process.env.ORDER_ALERT_EMAIL || '';
  if (!to) return;
  let timer;
  try {
    const timeout = new Promise((r) => { timer = setTimeout(() => r({ success: false, message: 'timed out' }), 8000); });
    const out = await Promise.race([sendBrandedEmail({ to, ...build() }), timeout]);
    console.log(`${label}: ${out.success ? 'sent' : `FAILED ${out.message}`}`);
  } catch (e) {
    console.error(`${label}: FAILED`, e && e.message);
  } finally { clearTimeout(timer); }
}

export async function alertOwner(order, opts) {
  if (order) await send(`owner alert ${order.order_number}`, () => buildOwnerAlert(order, opts));
}

// The review form is public: at most 6 review emails in 10 minutes, so a flood
// cannot use up the email allowance that the order alerts need.
let recent = [];
export async function alertOwnerReview(review) {
  const now = Date.now();
  recent = recent.filter((t) => now - t < 600000);
  if (!review || recent.length >= 6) return;
  recent.push(now);
  await send('review alert', () => buildReviewAlert(review));
}
