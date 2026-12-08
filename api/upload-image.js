// Product photo upload — gated by ADMIN_PASSWORD. Stores in the product-images
// bucket keyed by item_code and upserts product_image_cache so the exact product
// row shows the exact photo. Service key never reaches the browser.
import { verifyCredential, guardedVerify, isOwnerOrManager, cors } from '../server/auth.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://akualfrqzaierqsfcnkp.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

export const config = { api: { bodyParser: { sizeLimit: '6mb' } } };

export default async function handler(req, res) {
  cors(req, res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!SERVICE_KEY) return res.status(500).json({ error: 'service key missing' });
  if (!ADMIN_PASSWORD) return res.status(500).json({ error: 'admin password not configured' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const { password, sku = '', content_type = 'image/jpeg', base64 } = body || {};
  // Canonical code: uppercase, whitespace stripped — photo lands on the exact item
  const item_code = String((body || {}).item_code || '').replace(/\s+/g, '').toUpperCase();
  // Gallery mode (apparel multi-photo): position 1..8 stores the photo as
  // products/<CODE>-<pos> and upserts sb_product_images; position 1 also
  // becomes the catalog thumbnail for every inventory row of that SKU.
  const gallery_position = parseInt((body || {}).gallery_position, 10) || 0;

  const cred = await guardedVerify(req, { password, token: body && body.token }, 'upload-image');
  if (!(cred)) return res.status(401).json({ error: 'unauthorized' });
  if (!item_code || !/^[A-Z0-9_-]{1,32}$/.test(item_code)) return res.status(400).json({ error: 'bad item_code' });
  if (!base64) return res.status(400).json({ error: 'missing image data' });
  if (!/^image\/(jpeg|png|webp)$/.test(content_type)) return res.status(400).json({ error: 'jpeg/png/webp only' });

  try {
    const buf = Buffer.from(base64, 'base64');
    if (buf.length > 5 * 1024 * 1024) return res.status(413).json({ error: 'max 5MB' });

    const ext = content_type === 'image/png' ? 'png' : content_type === 'image/webp' ? 'webp' : 'jpg';
    const path = gallery_position > 0
      ? `products/${item_code}-${gallery_position}.${ext}`
      : `products/${item_code}.${ext}`;

    const up = await fetch(`${SUPABASE_URL}/storage/v1/object/product-images/${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SERVICE_KEY}`,
        'Content-Type': content_type,
        'x-upsert': 'true',
      },
      body: buf,
    });
    if (!up.ok) return res.status(502).json({ error: await up.text() });

    const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/product-images/${path}?v=${Date.now()}`;

    if (gallery_position > 0 && gallery_position <= 8) {
      // gallery photo: upsert sb_product_images (keyed by SKU-level code)
      const g = await fetch(`${SUPABASE_URL}/rest/v1/sb_product_images?on_conflict=item_code,position`, {
        method: 'POST',
        headers: {
          apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
          'x-sb-actor': 'admin photo upload',
        },
        body: JSON.stringify({ item_code, position: gallery_position, url: publicUrl.split('?')[0] }),
      });
      if (!g.ok) return res.status(502).json({ error: await g.text() });
      if (gallery_position === 1) {
        // first photo doubles as the catalog thumbnail on every row of the SKU
        const rows = await fetch(`${SUPABASE_URL}/rest/v1/sb_inventory?select=item_code,sku&sku=eq.${encodeURIComponent(sku || item_code)}`, {
          headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
        }).then(r => r.ok ? r.json() : []);
        for (const r of rows) {
          await fetch(`${SUPABASE_URL}/rest/v1/product_image_cache?on_conflict=item_code`, {
            method: 'POST',
            headers: {
              apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`,
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates,return=minimal',
              'x-sb-actor': 'admin photo upload',
            },
            body: JSON.stringify({ item_code: r.item_code, sku: r.sku, supabase_url: publicUrl, sync_status: 'OK', synced_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
          });
        }
      }
      return res.status(200).json({ ok: true, url: publicUrl, gallery_position });
    }

    const cache = await fetch(`${SUPABASE_URL}/rest/v1/product_image_cache?on_conflict=item_code`, {
      method: 'POST',
      headers: {
        apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        item_code, sku,
        supabase_url: publicUrl,
        file_size: buf.length,
        sync_status: 'OK',
        synced_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }),
    });
    if (!cache.ok) return res.status(502).json({ error: await cache.text() });

    return res.status(200).json({ ok: true, url: publicUrl });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message || e) });
  }
}
