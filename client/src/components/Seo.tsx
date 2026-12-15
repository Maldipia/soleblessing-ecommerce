// Seo — zero-dependency <head> manager for this Vite SPA (React 19).
// Why not react-helmet: its peer range targets React 16–18 and warns on 19.
// This sets the per-page <title>, meta description, canonical, Open Graph /
// Twitter card, and an optional JSON-LD block. Googlebot renders our JS, so it
// reads these injected tags — the whole point of "compounding Google traffic".
//
// Mechanism: every tag we own carries data-seo="1". On each render we clear the
// previous owned tags and re-write them, so navigating between pages never
// leaves a stale title or product schema behind.
import { useEffect } from "react";

const SITE_NAME = "SoleBlessing";
// Canonical origin. Overridable via VITE env if the domain ever changes.
const ORIGIN =
  (import.meta as any).env?.VITE_PUBLIC_ORIGIN?.replace(/\/$/, "") ||
  "https://soleblessingofficial.com";

export interface SeoProps {
  title: string;                 // page title (we append " · SoleBlessing")
  description?: string;
  /** Path or absolute URL for <link rel="canonical"> + og:url. */
  canonical?: string;
  image?: string;                // absolute og:image URL
  type?: "website" | "product" | "article";
  /** Any JSON-LD object (e.g. a schema.org Product). Rendered as a script tag. */
  jsonLd?: Record<string, any> | Record<string, any>[];
  /** true => emit noindex (cart, checkout, admin, account pages). */
  noindex?: boolean;
}

function abs(u?: string): string | undefined {
  if (!u) return undefined;
  if (/^https?:\/\//i.test(u)) return u;
  return ORIGIN + (u.startsWith("/") ? u : "/" + u);
}

function upsertMeta(attr: "name" | "property", key: string, content: string) {
  // Drop any existing tag for this key — static ones from index.html included —
  // so a product page never ends up with two og:title / description tags.
  document.head
    .querySelectorAll(`meta[${attr}="${CSS.escape(key)}"]`)
    .forEach((n) => n.remove());
  const el = document.createElement("meta");
  el.setAttribute(attr, key);
  el.setAttribute("content", content);
  el.setAttribute("data-seo", "1");
  document.head.appendChild(el);
}

export default function Seo({
  title,
  description,
  canonical,
  image,
  type = "website",
  jsonLd,
  noindex,
}: SeoProps) {
  useEffect(() => {
    const fullTitle = title.includes(SITE_NAME) ? title : `${title} · ${SITE_NAME}`;
    const canonUrl = abs(canonical);
    const imgUrl = abs(image);

    // Clear previously-owned tags so each page fully replaces the last.
    document.head.querySelectorAll('[data-seo="1"]').forEach((n) => n.remove());

    document.title = fullTitle;

    if (description) upsertMeta("name", "description", description);
    upsertMeta("name", "robots", noindex ? "noindex,nofollow" : "index,follow");

    // Open Graph
    upsertMeta("property", "og:site_name", SITE_NAME);
    upsertMeta("property", "og:title", fullTitle);
    upsertMeta("property", "og:type", type);
    if (description) upsertMeta("property", "og:description", description);
    if (canonUrl) upsertMeta("property", "og:url", canonUrl);
    if (imgUrl) upsertMeta("property", "og:image", imgUrl);

    // Twitter
    upsertMeta("name", "twitter:card", imgUrl ? "summary_large_image" : "summary");
    upsertMeta("name", "twitter:title", fullTitle);
    if (description) upsertMeta("name", "twitter:description", description);
    if (imgUrl) upsertMeta("name", "twitter:image", imgUrl);

    // Canonical <link>
    if (canonUrl) {
      document.head
        .querySelectorAll('link[rel="canonical"]')
        .forEach((n) => n.remove());
      const link = document.createElement("link");
      link.setAttribute("rel", "canonical");
      link.setAttribute("href", canonUrl);
      link.setAttribute("data-seo", "1");
      document.head.appendChild(link);
    }

    // JSON-LD structured data
    if (jsonLd) {
      const script = document.createElement("script");
      script.type = "application/ld+json";
      script.setAttribute("data-seo", "1");
      script.textContent = JSON.stringify(jsonLd);
      document.head.appendChild(script);
    }

    return () => {
      document.head.querySelectorAll('[data-seo="1"]').forEach((n) => n.remove());
    };
  }, [title, description, canonical, image, type, noindex, JSON.stringify(jsonLd)]);

  return null;
}

/** Build a schema.org Product object from a sneaker's fields. Price in centavos. */
export function productJsonLd(opts: {
  name: string;
  sku: string;
  brand?: string;
  image?: string;          // absolute URL
  url?: string;            // absolute or path
  priceCentavos: number;
  inStock: boolean;
  description?: string;
}): Record<string, any> {
  const ld: Record<string, any> = {
    "@context": "https://schema.org/",
    "@type": "Product",
    name: opts.name,
    sku: opts.sku,
    offers: {
      "@type": "Offer",
      price: (opts.priceCentavos / 100).toFixed(2),
      priceCurrency: "PHP",
      availability: opts.inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      url: abs(opts.url),
    },
  };
  if (opts.brand) ld.brand = { "@type": "Brand", name: opts.brand };
  if (opts.image) ld.image = abs(opts.image);
  if (opts.description) ld.description = opts.description;
  return ld;
}
