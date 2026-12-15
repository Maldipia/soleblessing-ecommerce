// Dynamic sitemap.xml — one URL per live product plus the key static pages.
// Served at /sitemap.xml via a rewrite in vercel.json. It reuses the public
// /api/inventory JSON (no service key here), so it always reflects current
// stock and needs no rebuild when inventory changes. Products are deduped by
// SKU to the representative itemCode the storefront actually links to, which
// avoids thousands of near-duplicate per-size URLs (a duplicate-content hit).

// Canonical public origin for the <loc> entries (never the vercel.app host).
const SITE = (process.env.VITE_PUBLIC_ORIGIN || 'https://soleblessingofficial.com').replace(/\/$/, '');

// Static, indexable routes. (Admin, cart, checkout, profile, payment are left
// out on purpose — they're noindex / not useful in search.)
const STATIC_PATHS = [
  { path: '/', priority: '1.0', changefreq: 'daily' },
  { path: '/products', priority: '0.9', changefreq: 'daily' },
  { path: '/flash-sale', priority: '0.7', changefreq: 'daily' },
  { path: '/clearance', priority: '0.7', changefreq: 'daily' },
  { path: '/shoe-cleaner', priority: '0.5', changefreq: 'monthly' },
];

function xmlEscape(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]
  ));
}

export default async function handler(req, res) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = [];

  for (const s of STATIC_PATHS) {
    urls.push({ loc: SITE + s.path, lastmod: today, changefreq: s.changefreq, priority: s.priority });
  }

  try {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers.host;
    const r = await fetch(`${proto}://${host}/api/inventory`);
    if (r.ok) {
      const data = await r.json();
      const products = data.products || [];
      // Dedupe by SKU (fallback itemCode) → representative itemCode.
      const seen = new Set();
      for (const p of products) {
        const key = p.sku || p.itemCode;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        if (!p.itemCode) continue;
        const lastmod = (p.createdAt ? String(p.createdAt).slice(0, 10) : today) || today;
        urls.push({
          loc: `${SITE}/inventory/${encodeURIComponent(p.itemCode)}`,
          lastmod,
          changefreq: 'weekly',
          priority: '0.8',
        });
      }
    }
  } catch (e) {
    // If inventory is briefly unavailable, still return the static sitemap
    // rather than a 500 — a partial sitemap beats none for crawlers.
  }

  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) =>
      '  <url>\n' +
      `    <loc>${xmlEscape(u.loc)}</loc>\n` +
      `    <lastmod>${u.lastmod}</lastmod>\n` +
      `    <changefreq>${u.changefreq}</changefreq>\n` +
      `    <priority>${u.priority}</priority>\n` +
      '  </url>'
    ).join('\n') +
    '\n</urlset>\n';

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
  res.status(200).send(body);
}
