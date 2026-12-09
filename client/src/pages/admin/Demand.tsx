// Demand — what shoppers want, by exact pair + size. Owner/manager only.
// Light theme to match the main dashboard (Sales & Reports look).
// Reads cart/checkout behaviour (add_to_cart / begin_checkout / purchase) through
// /api/admin op=demand -> security-definer SQL fns; raw tables stay RLS-locked.
import { useEffect, useMemo, useState } from "react";
import { sbAdmin } from "@/lib/supabaseAdmin";

const peso = (c: number) => `₱${Math.round((c || 0) / 100).toLocaleString("en-PH")}`;
const INK = "#0d2430";

type Row = {
  item_code: string; size: string | null; sku: string | null;
  times_added: number; shoppers: number; session_abandoned: number;
  cart_price: number | null; last_added: string | null; days_since: number;
  name: string | null; brand: string | null; status: string | null;
  stock: number | null; selling_price: number | null; ever_sold: number;
};
type Cards = {
  total_atc: number; atc_24h: number; distinct_pairs: number;
  checkouts: number; purchases: number; wanted_unsold: number;
};

function verdict(r: Row): { label: string; cls: string } {
  const avail = r.status === "Available" && (r.stock || 0) > 0;
  if (avail && r.ever_sold === 0) {
    if (r.selling_price != null && r.cart_price != null && r.selling_price < r.cart_price)
      return { label: "PRICED DOWN", cls: "bg-amber-50 text-amber-700 border-amber-200" };
    return { label: "CUT PRICE", cls: "bg-red-50 text-red-700 border-red-200" };
  }
  if (!avail && r.ever_sold > 0 && r.shoppers > r.ever_sold)
    return { label: "RESTOCK", cls: "bg-amber-50 text-amber-700 border-amber-200" };
  if (r.ever_sold > 0 && avail)
    return { label: "CONVERTS", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  return { label: "—", cls: "bg-gray-100 text-gray-400 border-gray-200" };
}

const EV: Record<string, { label: string; cls: string }> = {
  add_to_cart:     { label: "Added to cart",  cls: "bg-sky-50 text-sky-700 border-sky-200" },
  remove_from_cart:{ label: "Removed",        cls: "bg-gray-100 text-gray-400 border-gray-200" },
  begin_checkout:  { label: "Checkout start", cls: "bg-violet-50 text-violet-700 border-violet-200" },
  purchase:        { label: "Purchased",      cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
};

const szPill = "inline-block min-w-[30px] text-center bg-gray-100 border border-gray-200 rounded px-1.5 py-0.5 text-[12px] font-bold text-gray-700";

export default function AdminDemand() {
  const [sub, setSub] = useState<"wanted" | "lookup" | "feed">("wanted");
  const [cards, setCards] = useState<Cards | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [feed, setFeed] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const [brand, setBrand] = useState("all");
  const [onlyActionable, setOnlyActionable] = useState(false);

  const [q, setQ] = useState("");
  const [lk, setLk] = useState<any | null>(null);
  const [lkLoading, setLkLoading] = useState(false);
  const [lkErr, setLkErr] = useState("");

  const loadOverview = async () => {
    setLoading(true); setErr("");
    try {
      const out = await sbAdmin.demand("overview");
      setCards(out?.data?.cards || null);
      setRows(out?.data?.rows || []);
    } catch { setErr("Couldn't load demand data."); }
    setLoading(false);
  };
  const loadFeed = async () => {
    try { const out = await sbAdmin.demand("feed", { limit: 80 }); setFeed(out?.data || []); }
    catch { /* best-effort */ }
  };
  useEffect(() => { loadOverview(); loadFeed(); }, []);

  const runLookup = async () => {
    const term = q.trim();
    if (term.length < 2) { setLkErr("Type at least 2 characters."); return; }
    setLkLoading(true); setLkErr(""); setLk(null);
    try {
      const out = await sbAdmin.demand("lookup", { q: term });
      setLk(out?.data || { events: [], meta: null });
      if (!out?.data?.events?.length) setLkErr("No cart activity found for that pair.");
    } catch { setLkErr("Lookup failed."); }
    setLkLoading(false);
  };

  const brands = useMemo(() => {
    const s = new Set<string>();
    rows.forEach(r => { if (r.brand) s.add(r.brand); });
    return ["all", ...Array.from(s).sort()];
  }, [rows]);

  const shown = useMemo(() => rows.filter(r => {
    if (brand !== "all" && (r.brand || "") !== brand) return false;
    if (onlyActionable) {
      const v = verdict(r).label;
      if (v !== "CUT PRICE" && v !== "PRICED DOWN" && v !== "RESTOCK") return false;
    }
    return true;
  }), [rows, brand, onlyActionable]);

  const Th = ({ children, c = "" }: any) => (
    <th className={`px-2.5 py-2.5 text-[10px] font-bold uppercase tracking-wider text-gray-400 whitespace-nowrap ${c}`}>{children}</th>
  );

  return (
    <div className="text-gray-700">
      <div className="mb-4">
        <h2 className="text-lg font-bold" style={{ color: INK }}>Demand</h2>
        <p className="text-[12px] text-gray-400">What shoppers want, by exact pair &amp; size · updates live from site activity</p>
      </div>

      {/* sub-tabs */}
      <div className="flex gap-1 border-b border-gray-200 mb-4">
        {([["wanted", "Wanted · Not Bought"], ["lookup", "Per-Pair Lookup"], ["feed", "Live Cart Feed"]] as const).map(([id, l]) => (
          <button key={id} onClick={() => setSub(id)}
            className={`px-4 py-2.5 text-[13px] border-b-2 -mb-px transition-colors ${sub === id ? "font-semibold" : "text-gray-400 border-transparent hover:text-gray-600"}`}
            style={sub === id ? { color: INK, borderColor: INK } : {}}>{l}</button>
        ))}
      </div>

      {loading && <div className="text-xs text-gray-400 font-semibold mb-4">Loading demand…</div>}
      {err && <div className="text-xs text-red-600 font-semibold mb-4">{err}</div>}

      {/* ===== WANTED ===== */}
      {sub === "wanted" && cards && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5 mb-4">
            {[
              { n: cards.total_atc, l: "Add-to-carts", d: "all time" },
              { n: cards.atc_24h, l: "Last 24 hours", d: "fresh demand" },
              { n: cards.distinct_pairs, l: "Pairs + sizes", d: "picked" },
              { n: cards.checkouts, l: "Checkouts", d: `${cards.purchases} bought` },
              { n: cards.purchases, l: "Purchases", d: "completed" },
              { n: cards.wanted_unsold, l: "In-stock · unsold", d: "action list", hot: true },
            ].map((k, i) => (
              <div key={i} className={`rounded-2xl border p-3 shadow-sm ${k.hot ? "border-red-200 bg-red-50" : "border-gray-100 bg-white"}`}>
                <div className="text-2xl font-extrabold" style={{ color: k.hot ? "#dc2626" : INK }}>{k.n ?? 0}</div>
                <div className="text-[10px] uppercase tracking-wider text-gray-400 mt-0.5 font-bold">{k.l}</div>
                <div className="text-[10px] text-gray-400">{k.d}</div>
              </div>
            ))}
          </div>

          {/* filters */}
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <select value={brand} onChange={e => setBrand(e.target.value)}
              className="bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-[#0d2430]">
              {brands.map(b => <option key={b} value={b}>{b === "all" ? "All brands" : b}</option>)}
            </select>
            <button onClick={() => setOnlyActionable(v => !v)}
              className={`px-3 py-1.5 rounded-xl text-[12px] font-bold border ${onlyActionable ? "bg-red-50 text-red-700 border-red-200" : "bg-white text-gray-500 border-gray-200"}`}>
              Action items only
            </button>
            <span className="text-[11px] text-gray-400 ml-auto">{shown.length} pairs</span>
          </div>

          <div className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-[#F7F4EF] border-b border-gray-100 text-left">
                  <Th>Code</Th><Th>Pair</Th><Th>Brand</Th><Th c="text-center">Size</Th><Th c="text-right">Cart price</Th>
                  <Th c="text-center">Added</Th><Th c="text-center">Shoppers</Th>
                  <Th c="text-center">Abandoned</Th><Th c="text-center">Sold ever</Th>
                  <Th c="text-center">Stock</Th><Th c="text-center">Last</Th><Th c="text-center">Verdict</Th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => {
                  const v = verdict(r);
                  const avail = r.status === "Available" && (r.stock || 0) > 0;
                  return (
                    <tr key={i} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                      <td className="px-2.5 py-2 font-mono text-[11px] text-gray-400 whitespace-nowrap">{r.item_code}</td>
                      <td className="px-2.5 py-2 font-semibold text-[12.5px] whitespace-nowrap" style={{ color: INK }}>{r.name || "—"}</td>
                      <td className="px-2.5 py-2 text-[11px] text-gray-500 whitespace-nowrap">{r.brand || "—"}</td>
                      <td className="px-2.5 py-2 text-center"><span className={szPill}>{r.size || "—"}</span></td>
                      <td className="px-2.5 py-2 text-right tabular-nums whitespace-nowrap">
                        {peso(r.cart_price || 0)}
                        {avail && r.selling_price != null && r.cart_price != null && r.selling_price < r.cart_price &&
                          <span className="text-amber-600 text-[10px] ml-1">→{peso(r.selling_price)}</span>}
                      </td>
                      <td className="px-2.5 py-2 text-center font-bold tabular-nums">{r.times_added}</td>
                      <td className="px-2.5 py-2 text-center tabular-nums">{r.shoppers}</td>
                      <td className="px-2.5 py-2 text-center font-bold tabular-nums">{r.session_abandoned}</td>
                      <td className={`px-2.5 py-2 text-center font-bold tabular-nums ${r.ever_sold === 0 ? "text-red-600" : "text-emerald-600"}`}>{r.ever_sold}</td>
                      <td className="px-2.5 py-2 text-center">
                        {avail
                          ? <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">{r.stock}</span>
                          : <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-400 border border-gray-200">{r.status === "Sold" ? "Sold out" : (r.status || "—")}</span>}
                      </td>
                      <td className="px-2.5 py-2 text-center text-[11px] text-gray-400 whitespace-nowrap">{r.days_since === 0 ? "today" : `${r.days_since}d`}</td>
                      <td className="px-2.5 py-2 text-center">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${v.cls}`}>{v.label}</span>
                      </td>
                    </tr>
                  );
                })}
                {!shown.length && !loading && (
                  <tr><td colSpan={12} className="px-3 py-8 text-center text-gray-400 text-xs">No pairs match this filter.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] text-gray-400 leading-relaxed">
            <b className="text-gray-600">Abandoned</b> = picked this size but left without buying that visit. &nbsp;
            <b className="text-gray-600">Sold ever</b> = how many of this exact pair + size have actually been ordered, all-time — a red <span className="text-red-600 font-bold">0</span> is real demand that still hasn't converted.
          </p>
        </>
      )}

      {/* ===== LOOKUP ===== */}
      {sub === "lookup" && (
        <div className="max-w-3xl">
          <div className="flex gap-2 mb-4">
            <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && runLookup()}
              placeholder="Item code, SKU, or model name…"
              className="flex-1 bg-white border border-gray-200 rounded-xl px-3 py-2 text-[13px] text-gray-700 placeholder-gray-400 outline-none focus:border-[#0d2430]" />
            <button onClick={runLookup} className="px-4 py-2 rounded-xl text-white text-[13px] font-bold" style={{ background: INK }}>Search</button>
          </div>
          {lkLoading && <div className="text-xs text-gray-400 font-semibold">Searching…</div>}
          {lkErr && <div className="text-xs text-amber-600 font-semibold mb-3">{lkErr}</div>}
          {lk?.meta && (
            <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4 mb-3">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="font-bold text-[15px]" style={{ color: INK }}>{lk.meta.name || "—"}</span>
                <span className="font-mono text-[11px] text-gray-400">{lk.meta.item_code}</span>
                {lk.meta.sku && <span className="text-[11px] text-gray-400">SKU {lk.meta.sku}</span>}
                <span className="ml-auto text-[12px] text-gray-600 font-semibold">{lk.meta.selling_price != null ? peso(lk.meta.selling_price) : ""}</span>
              </div>
              <div className="text-[11px] text-gray-400 mt-1">
                {lk.meta.brand || ""} · {lk.meta.status || "—"}{lk.meta.stock != null ? ` · stock ${lk.meta.stock}` : ""} · {lk.events.length} add-to-cart events
              </div>
            </div>
          )}
          {lk?.events?.length > 0 && (
            <div className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-[#F7F4EF] border-b border-gray-100 text-left">
                    <Th c="text-center">Size</Th><Th c="text-right">Price shown</Th><Th>When</Th><Th c="text-center">That visit</Th>
                  </tr>
                </thead>
                <tbody>
                  {lk.events.map((e: any, i: number) => (
                    <tr key={i} className="border-b border-gray-100 last:border-0">
                      <td className="px-2.5 py-2 text-center"><span className={szPill}>{e.size || "—"}</span></td>
                      <td className="px-2.5 py-2 text-right tabular-nums">{peso(e.price || 0)}</td>
                      <td className="px-2.5 py-2 text-[12px] text-gray-600 whitespace-nowrap">{new Date(e.ph_time).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}</td>
                      <td className="px-2.5 py-2 text-center">
                        {e.session_bought
                          ? <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Bought</span>
                          : <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">Left</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===== FEED ===== */}
      {sub === "feed" && (
        <div className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-[#F7F4EF] border-b border-gray-100 text-left">
                <Th>When</Th><Th>Event</Th><Th>Pair</Th><Th>Code</Th><Th c="text-center">Size</Th><Th c="text-right">Price</Th>
              </tr>
            </thead>
            <tbody>
              {feed.map((e, i) => {
                const m = EV[e.event_type] || { label: e.event_type, cls: "bg-gray-100 text-gray-500 border-gray-200" };
                return (
                  <tr key={i} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                    <td className="px-2.5 py-2 text-[12px] text-gray-500 whitespace-nowrap">{new Date(e.ph_time).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}</td>
                    <td className="px-2.5 py-2"><span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${m.cls}`}>{m.label}</span></td>
                    <td className="px-2.5 py-2 text-[12.5px] font-semibold whitespace-nowrap" style={{ color: INK }}>{e.name || (e.event_type === "begin_checkout" ? "— (cart)" : "—")}</td>
                    <td className="px-2.5 py-2 font-mono text-[11px] text-gray-400">{e.item_code || "—"}</td>
                    <td className="px-2.5 py-2 text-center">{e.size ? <span className={szPill}>{e.size}</span> : <span className="text-gray-300">—</span>}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{e.price ? peso(e.price) : <span className="text-gray-300">—</span>}</td>
                  </tr>
                );
              })}
              {!feed.length && !loading && <tr><td colSpan={6} className="px-3 py-8 text-center text-gray-400 text-xs">No recent cart activity.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
