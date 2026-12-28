// Demand — what shoppers want, by exact pair + size. Owner/manager only.
// Dark theme (matches the approved mockup). Renders as a self-contained dark
// panel so it reads correctly even on the light dashboard.
// Reads cart/checkout behaviour through /api/admin op=demand -> security-definer
// SQL fns; raw tables stay RLS-locked.
import { useEffect, useMemo, useState } from "react";
import { sbAdmin } from "@/lib/supabaseAdmin";

const peso = (c: number) => `₱${Math.round((c || 0) / 100).toLocaleString("en-PH")}`;

type Row = {
  item_code: string; size: string | null; sku: string | null;
  times_added: number; shoppers: number; session_abandoned: number;
  cart_price: number | null; last_added: string | null; days_since: number;
  name: string | null; brand: string | null; status: string | null;
  stock: number | null; selling_price: number | null; unit_cost: number | null;
  srp: number | null; ever_sold: number; is_money: boolean; is_hype: boolean;
  suggested_move: string; target_price: number | null;
};
type Cards = {
  total_atc: number; atc_24h: number; distinct_pairs: number;
  checkouts: number; purchases: number; wanted_unsold: number; to_reprice: number;
};

// Rule-based move -> chip. Target price (floor) rendered beside Down/Raise.
function moveMeta(m: string): { label: string; cls: string; note?: string } {
  switch (m) {
    case "Down":     return { label: "↓ Down", cls: "bg-amber-500/15 text-amber-300 border-amber-500/40" };
    case "Raise":    return { label: "↑ Raise", cls: "bg-sky-500/15 text-sky-300 border-sky-500/40" };
    case "Restock":  return { label: "Restock", cls: "bg-violet-500/15 text-violet-300 border-violet-500/40" };
    case "Hold":     return { label: "Hold", cls: "bg-slate-400/15 text-slate-200 border-slate-400/40", note: "money size" };
    case "Converts": return { label: "Converts", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40" };
    case "At floor": return { label: "At floor", cls: "bg-white/5 text-white/45 border-white/15" };
    case "Down?":    return { label: "↓ Down", cls: "bg-amber-500/10 text-amber-300/80 border-amber-500/25", note: "add cost" };
    case "Ignore":   return { label: "Ignore", cls: "bg-white/5 text-white/30 border-white/10", note: "1 shopper" };
    default:         return { label: m || "—", cls: "bg-white/5 text-white/40 border-white/10" };
  }
}
const ACTION_MOVES = new Set(["Down", "Raise", "Restock"]);

const EV: Record<string, { label: string; cls: string }> = {
  add_to_cart:     { label: "Added to cart",  cls: "bg-sky-500/15 text-sky-300 border-sky-500/30" },
  remove_from_cart:{ label: "Removed",        cls: "bg-white/5 text-white/40 border-white/10" },
  begin_checkout:  { label: "Checkout start", cls: "bg-violet-500/15 text-violet-300 border-violet-500/30" },
  purchase:        { label: "Purchased",      cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
};

const szPill = "inline-block min-w-[30px] text-center bg-white/[0.06] border border-white/10 rounded px-1.5 py-0.5 text-[12px] font-bold text-white/90";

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
    if (onlyActionable && !ACTION_MOVES.has(r.suggested_move)) return false;
    return true;
  }), [rows, brand, onlyActionable]);

  const Th = ({ children, c = "" }: any) => (
    <th className={`px-2.5 py-2.5 text-[10px] font-bold uppercase tracking-wider text-white/40 whitespace-nowrap ${c}`}>{children}</th>
  );

  return (
    <div className="rounded-2xl p-5 text-gray-200" style={{ background: "#0b0f14" }}>
      <div className="mb-4">
        <h2 className="text-lg font-bold text-white">Demand</h2>
        <p className="text-[12px] text-white/40">What shoppers want, by exact pair &amp; size · updates live from site activity</p>
      </div>

      {/* sub-tabs */}
      <div className="flex gap-1 border-b border-white/10 mb-4">
        {([["wanted", "Wanted · Not Bought"], ["lookup", "Per-Pair Lookup"], ["feed", "Live Cart Feed"]] as const).map(([id, l]) => (
          <button key={id} onClick={() => setSub(id)}
            className={`px-4 py-2.5 text-[13px] border-b-2 -mb-px transition-colors ${sub === id ? "text-white border-sky-400 font-semibold" : "text-white/45 border-transparent hover:text-white/70"}`}>{l}</button>
        ))}
      </div>

      {loading && <div className="text-xs text-white/40 font-semibold mb-4">Loading demand…</div>}
      {err && <div className="text-xs text-red-300 font-semibold mb-4">{err}</div>}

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
              { n: cards.to_reprice, l: "Needs repricing", d: "down / raise", hot: true },
            ].map((k, i) => (
              <div key={i} className={`rounded-xl border p-3 ${k.hot ? "border-red-500/30 bg-red-500/5" : "border-white/10 bg-white/[0.03]"}`}>
                <div className={`text-2xl font-extrabold ${k.hot ? "text-red-400" : "text-white"}`}>{k.n ?? 0}</div>
                <div className="text-[10px] uppercase tracking-wider text-white/40 mt-0.5 font-bold">{k.l}</div>
                <div className="text-[10px] text-white/30">{k.d}</div>
              </div>
            ))}
          </div>

          {/* filters */}
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <select value={brand} onChange={e => setBrand(e.target.value)}
              className="bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-1.5 text-[12px] text-white/80 outline-none">
              {brands.map(b => <option key={b} value={b} className="bg-[#111]">{b === "all" ? "All brands" : b}</option>)}
            </select>
            <button onClick={() => setOnlyActionable(v => !v)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-bold border ${onlyActionable ? "bg-red-500/15 text-red-300 border-red-500/30" : "bg-white/[0.04] text-white/60 border-white/10"}`}>
              Action items only
            </button>
            <span className="text-[11px] text-white/35 ml-auto">{shown.length} pairs</span>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/[0.02] overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-white/[0.03] border-b border-white/10 text-left">
                  <Th>Code</Th><Th>Pair</Th><Th>Brand</Th><Th c="text-center">Size</Th><Th c="text-right">Cart price</Th>
                  <Th c="text-center">Added</Th><Th c="text-center">Shoppers</Th>
                  <Th c="text-center">Abandoned</Th><Th c="text-center">Sold ever</Th>
                  <Th c="text-center">Stock</Th><Th c="text-center">Last</Th><Th c="text-center">Suggested move</Th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => {
                  const mv = moveMeta(r.suggested_move);
                  const avail = r.status === "Available" && (r.stock || 0) > 0;
                  return (
                    <tr key={i} className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]">
                      <td className="px-2.5 py-2 font-mono text-[11px] text-white/40 whitespace-nowrap">{r.item_code}</td>
                      <td className="px-2.5 py-2 font-semibold text-[12.5px] text-white whitespace-nowrap">{r.name || "—"}</td>
                      <td className="px-2.5 py-2 text-[11px] text-white/50 whitespace-nowrap">{r.brand || "—"}</td>
                      <td className="px-2.5 py-2 text-center"><span className={szPill}>{r.size || "—"}</span></td>
                      <td className="px-2.5 py-2 text-right tabular-nums whitespace-nowrap text-white/80">
                        {peso(r.cart_price || 0)}
                        {avail && r.selling_price != null && r.cart_price != null && r.selling_price < r.cart_price &&
                          <span className="text-amber-400 text-[10px] ml-1">→{peso(r.selling_price)}</span>}
                      </td>
                      <td className="px-2.5 py-2 text-center font-bold tabular-nums text-white">{r.times_added}</td>
                      <td className="px-2.5 py-2 text-center tabular-nums text-white/70">{r.shoppers}</td>
                      <td className="px-2.5 py-2 text-center font-bold tabular-nums text-white">{r.session_abandoned}</td>
                      <td className={`px-2.5 py-2 text-center font-bold tabular-nums ${r.ever_sold === 0 ? "text-red-400" : "text-emerald-400"}`}>{r.ever_sold}</td>
                      <td className="px-2.5 py-2 text-center">
                        {avail
                          ? <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">{r.stock}</span>
                          : <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 text-white/40 border border-white/10">{r.status === "Sold" ? "Sold out" : (r.status || "—")}</span>}
                      </td>
                      <td className="px-2.5 py-2 text-center text-[11px] text-white/40 whitespace-nowrap">{r.days_since === 0 ? "today" : `${r.days_since}d`}</td>
                      <td className="px-2.5 py-2 text-center whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${mv.cls}`}>{mv.label}</span>
                        {r.target_price != null && <span className="ml-1 text-[11px] font-bold text-white/80">{peso(r.target_price)}</span>}
                        {r.target_price == null && mv.note && <span className="ml-1 text-[10px] text-white/35">{mv.note}</span>}
                      </td>
                    </tr>
                  );
                })}
                {!shown.length && !loading && (
                  <tr><td colSpan={12} className="px-3 py-8 text-center text-white/35 text-xs">No pairs match this filter.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="mt-3 text-[11px] text-white/35 leading-relaxed space-y-1.5">
            <p>
              <b className="text-white/55">Abandoned</b> = picked this size but left without buying that visit. &nbsp;
              <b className="text-white/55">Sold ever</b> = how many of this exact pair + size have actually been ordered, all-time — a red <span className="text-red-400 font-bold">0</span> is real demand that still hasn't converted.
            </p>
            <p>
              <b className="text-white/55">Suggested move</b> applies your rules automatically — the price next to it is the target:&nbsp;
              <span className="text-amber-300 font-bold">↓ Down</span> to your floor (non-hype cost −₱300, hype cost −₱1,000); &nbsp;
              <span className="text-sky-300 font-bold">↑ Raise</span> when it's bleeding far below the hype floor; &nbsp;
              <span className="text-violet-300 font-bold">Restock</span> when it's sold out but still wanted; &nbsp;
              <span className="text-slate-200 font-bold">Hold</span> on money sizes (never on sale — use urgency instead); &nbsp;
              <span className="text-white/50 font-bold">Ignore</span> single-browser rows. Always your call — this is a shortlist, not an auto-change.
            </p>
          </div>
        </>
      )}

      {/* ===== LOOKUP ===== */}
      {sub === "lookup" && (
        <div className="max-w-3xl">
          <div className="flex gap-2 mb-4">
            <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && runLookup()}
              placeholder="Item code, SKU, or model name…"
              className="flex-1 bg-white/[0.04] border border-white/10 rounded-lg px-3 py-2 text-[13px] text-white placeholder-white/30 focus:outline-none focus:border-sky-500/50" />
            <button onClick={runLookup} className="px-4 py-2 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-500/30 text-[13px] font-bold">Search</button>
          </div>
          {lkLoading && <div className="text-xs text-white/40 font-semibold">Searching…</div>}
          {lkErr && <div className="text-xs text-amber-300 font-semibold mb-3">{lkErr}</div>}
          {lk?.meta && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 mb-3">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="font-bold text-[15px] text-white">{lk.meta.name || "—"}</span>
                <span className="font-mono text-[11px] text-white/40">{lk.meta.item_code}</span>
                {lk.meta.sku && <span className="text-[11px] text-white/40">SKU {lk.meta.sku}</span>}
                <span className="ml-auto text-[12px] text-white/60">{lk.meta.selling_price != null ? peso(lk.meta.selling_price) : ""}</span>
              </div>
              <div className="text-[11px] text-white/45 mt-1">
                {lk.meta.brand || ""} · {lk.meta.status || "—"}{lk.meta.stock != null ? ` · stock ${lk.meta.stock}` : ""} · {lk.events.length} add-to-cart events
              </div>
            </div>
          )}
          {lk?.events?.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-white/[0.02] overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-white/[0.03] border-b border-white/10 text-left">
                    <Th c="text-center">Size</Th><Th c="text-right">Price shown</Th><Th>When</Th><Th c="text-center">That visit</Th>
                  </tr>
                </thead>
                <tbody>
                  {lk.events.map((e: any, i: number) => (
                    <tr key={i} className="border-b border-white/[0.04] last:border-0">
                      <td className="px-2.5 py-2 text-center"><span className={szPill}>{e.size || "—"}</span></td>
                      <td className="px-2.5 py-2 text-right tabular-nums text-white/80">{peso(e.price || 0)}</td>
                      <td className="px-2.5 py-2 text-[12px] text-white/70 whitespace-nowrap">{new Date(e.ph_time).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}</td>
                      <td className="px-2.5 py-2 text-center">
                        {e.session_bought
                          ? <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">Bought</span>
                          : <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/10 text-red-300 border border-red-500/30">Left</span>}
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
        <div className="rounded-xl border border-white/10 bg-white/[0.02] overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-white/[0.03] border-b border-white/10 text-left">
                <Th>When</Th><Th>Event</Th><Th>Pair</Th><Th>Code</Th><Th c="text-center">Size</Th><Th c="text-right">Price</Th>
              </tr>
            </thead>
            <tbody>
              {feed.map((e, i) => {
                const m = EV[e.event_type] || { label: e.event_type, cls: "bg-white/5 text-white/50 border-white/10" };
                return (
                  <tr key={i} className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]">
                    <td className="px-2.5 py-2 text-[12px] text-white/60 whitespace-nowrap">{new Date(e.ph_time).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}</td>
                    <td className="px-2.5 py-2"><span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${m.cls}`}>{m.label}</span></td>
                    <td className="px-2.5 py-2 text-[12.5px] font-semibold whitespace-nowrap">
                      {(e.name || e.item_code)
                        ? <a href={`https://www.soleblessingofficial.com/products?search=${encodeURIComponent(e.sku || e.item_code || e.name)}`} target="_blank" rel="noopener noreferrer" title="Open on the website" className="text-white underline underline-offset-2 decoration-white/20 hover:text-[#C9A84C] hover:decoration-[#C9A84C]">{e.name || "—"} ↗</a>
                        : <span className="text-white">{e.event_type === "begin_checkout" ? "— (cart)" : "—"}</span>}
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[11px] text-white/40">{e.item_code || "—"}</td>
                    <td className="px-2.5 py-2 text-center">{e.size ? <span className={szPill}>{e.size}</span> : <span className="text-white/25">—</span>}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums text-white/80">{e.price ? peso(e.price) : <span className="text-white/25">—</span>}</td>
                  </tr>
                );
              })}
              {!feed.length && !loading && <tr><td colSpan={6} className="px-3 py-8 text-center text-white/35 text-xs">No recent cart activity.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
