import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { sbAdmin } from "../../lib/supabaseAdmin";

// Pre-Order Status worksheet — every PRE-ORDER by size line. The left/top of each
// card (recipient, clean address, contact, SKU · Model · Size · Qty · Supplier) is
// what Pia screenshots to her SUPPLIER; Paid / Net stay to the right.

const peso = (c: number) => "₱" + Math.round(c / 100).toLocaleString("en-PH");

type Line = { idx: number; sku: string | null; sku_saved: boolean; name: string; size: string; qty: number; paid: number; supplier: number | null; supplier_saved: boolean };
type Order = { order_number: string; recipient: string; fb_name?: string; address: string; phone: string; payment_status: string; status: string; stage: string; shipping: number; total: number; created_at: string; lines: Line[] };

const STAGES = [
  { id: "all", label: "All" },
  { id: "awaiting_balance", label: "Awaiting Balance", dot: "bg-red-500" },
  { id: "paid_awaiting", label: "Paid · Awaiting Stock", dot: "bg-blue-500" },
  { id: "shipped", label: "Shipped", dot: "bg-teal-500" },
  { id: "delivered", label: "Delivered", dot: "bg-green-500" },
];

// Region/province noise to drop so addresses read cleanly in a screenshot.
const REGIONS = new Set(["calabarzon", "mimaropa", "soccsksargen", "national capital region", "ncr", "central luzon", "ilocos region", "cagayan valley", "bicol region", "western visayas", "central visayas", "eastern visayas", "zamboanga peninsula", "northern mindanao", "davao region", "caraga", "cordillera administrative region", "car", "bangsamoro", "barmm", "region i", "region ii", "region iii", "region iv-a", "region iv-b", "region v", "region vi", "region vii", "region viii", "region ix", "region x", "region xi", "region xii", "region xiii"]);
function compressAddr(raw: string) {
  if (!raw) return "";
  const parts = raw.replace(/\s*[—–]\s*/g, ", ").split(",").map(s => s.trim()).filter(Boolean);
  const out: string[] = []; const seen = new Set<string>();
  for (const p of parts) {
    const low = p.toLowerCase();
    if (REGIONS.has(low) || seen.has(low)) continue;
    seen.add(low); out.push(p);
  }
  return out.join(", ");
}

export default function PreOrders({ onOpenOrder }: { onOpenOrder: (orderNo: string) => void }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [stage, setStage] = useState("all");
  const [q, setQ] = useState("");
  const [supDraft, setSupDraft] = useState<Record<string, string>>({});
  const [skuDraft, setSkuDraft] = useState<Record<string, string>>({});

  const load = async () => {
    setLoading(true); setErr("");
    try { const out = await sbAdmin.preorders(); setOrders(out.orders || []); }
    catch { setErr("Couldn't load pre-orders."); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const daysAgo = (d: string) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86400000));

  const saveSup = async (ord: string, idx: number, raw: string) => {
    const centavos = Math.max(0, Math.round((parseFloat(String(raw).replace(/[^\d.]/g, "")) || 0) * 100));
    try {
      await sbAdmin.setPreorderCost(ord, idx, centavos);
      setOrders(os => os.map(o => o.order_number !== ord ? o : ({ ...o, lines: o.lines.map(l => l.idx !== idx ? l : ({ ...l, supplier: centavos, supplier_saved: true })) })));
    } catch { /* keep draft for retry */ }
  };
  const saveSku = async (ord: string, idx: number, raw: string) => {
    const sku = String(raw).trim().toUpperCase();
    try {
      await sbAdmin.setPreorderSku(ord, idx, sku);
      setOrders(os => os.map(o => o.order_number !== ord ? o : ({ ...o, lines: o.lines.map(l => l.idx !== idx ? l : ({ ...l, sku: sku || null, sku_saved: !!sku })) })));
    } catch { /* keep draft for retry */ }
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: orders.length, awaiting_balance: 0, paid_awaiting: 0, shipped: 0, delivered: 0 };
    orders.forEach(o => { c[o.stage] = (c[o.stage] || 0) + 1; });
    return c;
  }, [orders]);

  const kpi = useMemo(() => {
    let collected = 0, supplier = 0, net = 0;
    orders.forEach(o => {
      const paidSum = o.lines.reduce((a, l) => a + l.paid, 0);
      const supSum = o.lines.reduce((a, l) => a + (l.supplier || 0), 0);
      const allCosted = o.lines.length > 0 && o.lines.every(l => (l.supplier || 0) > 0);
      collected += paidSum; supplier += supSum;
      if (allCosted) net += paidSum - supSum - o.shipping;
    });
    return { collected, supplier, net };
  }, [orders]);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return orders.filter(o => (stage === "all" || o.stage === stage) && (!t
      || o.order_number.toLowerCase().includes(t)
      || (o.recipient || "").toLowerCase().includes(t)
      || (o.fb_name || "").toLowerCase().includes(t)
      || (o.address || "").toLowerCase().includes(t)
      || (o.phone || "").includes(t)
      || o.lines.some(l => (l.sku || "").toLowerCase().includes(t) || (l.size || "").toLowerCase().includes(t) || (l.name || "").toLowerCase().includes(t))));
  }, [orders, stage, q]);

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="flex gap-2.5 flex-wrap">
        {[
          { l: "Pre-orders", v: String(orders.length) },
          { l: "Collected (paid)", v: peso(kpi.collected) },
          { l: "Supplier owed (entered)", v: peso(kpi.supplier) },
          { l: "Net so far", v: peso(kpi.net), c: kpi.net >= 0 ? "text-green-600" : "text-red-600" },
        ].map((k, i) => (
          <div key={i} className="flex-1 min-w-[120px] bg-white border border-gray-200 rounded-xl px-3.5 py-3">
            <div className="text-[10.5px] font-extrabold uppercase tracking-wide text-gray-500">{k.l}</div>
            <div className={`text-xl font-black mt-0.5 ${k.c || "text-[#0d2430]"}`}>{k.v}</div>
          </div>
        ))}
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input className="w-full border border-gray-200 rounded-xl pl-9 pr-9 py-2.5 text-sm focus:outline-none focus:border-[#C9A84C]"
          placeholder="Search order no, name, FB name, address, SKU or size…" value={q} onChange={e => setQ(e.target.value)} />
        {q && <button onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-bold">✕</button>}
      </div>

      {/* Stage filter */}
      <div className="flex gap-1.5 flex-wrap">
        {STAGES.map(s => (
          <button key={s.id} onClick={() => setStage(s.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border ${stage === s.id ? "bg-[#0d2430] text-white border-[#0d2430]" : "bg-white text-gray-600 border-gray-200"}`}>
            {s.dot && <span className={`w-2 h-2 rounded-full ${s.dot}`} />}
            {s.label} <span className="opacity-60">{counts[s.id] ?? 0}</span>
          </button>
        ))}
      </div>

      {loading && <div className="text-sm text-gray-500 py-8 text-center">Loading pre-orders…</div>}
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{err}</div>}
      {!loading && !err && filtered.length === 0 && <div className="text-sm text-gray-500 py-8 text-center">No pre-orders in this view.</div>}

      {/* Cards */}
      <div className="space-y-3">
        {filtered.map(o => {
          const paidSum = o.lines.reduce((a, l) => a + l.paid, 0);
          const supSum = o.lines.reduce((a, l) => a + (l.supplier || 0), 0);
          const anyCost = o.lines.some(l => (l.supplier || 0) > 0);
          const allCost = o.lines.length > 0 && o.lines.every(l => (l.supplier || 0) > 0);
          const net = paidSum - supSum - o.shipping;
          const paidFull = o.payment_status === "verified";
          const shipped = o.stage === "shipped" || o.stage === "delivered";
          const days = daysAgo(o.created_at);
          const aged = days >= 25 && !shipped;
          const addr = compressAddr(o.address);
          return (
            <div key={o.order_number} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              {/* ship-to header (screenshot zone) */}
              <div className="px-4 pt-3 pb-2.5">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button onClick={() => onOpenOrder(o.order_number)}
                      className={`font-mono text-xs font-extrabold hover:underline underline-offset-2 ${aged ? "text-red-600" : "text-[#C9A84C]"}`}>
                      {o.order_number} ↗
                    </button>
                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${aged ? "bg-red-50 text-red-600" : (!shipped && days >= 15) ? "bg-amber-50 text-amber-600" : "bg-gray-100 text-gray-500"}`}>
                      {aged ? "⚠ " : ""}{days}d{aged ? " · not shipped" : ""}
                    </span>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {o.stage === "awaiting_balance"
                      ? <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-red-50 text-red-600">Awaiting Balance</span>
                      : paidFull
                        ? <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-green-50 text-green-600">Paid in full</span>
                        : <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-50 text-blue-600">{shipped ? (o.stage === "delivered" ? "Delivered" : "Shipped") : "Awaiting Stock"}</span>}
                    {o.fb_name && <span className="text-[11px] text-gray-500 font-semibold">FB: {o.fb_name}</span>}
                  </div>
                </div>
                <div className="font-extrabold text-[#0d2430] text-[15px] mt-1.5">{o.recipient || "—"}</div>
                <div className="text-[12.5px] text-gray-600 leading-snug">{addr || "No address"}</div>
                {o.phone && <div className="text-[12.5px] font-bold text-[#0d2430] mt-0.5 tabular-nums"><span className="text-gray-400 font-semibold">Contact </span>{o.phone}</div>}
              </div>
              {/* lines */}
              <div className="overflow-x-auto border-t border-gray-100">
                <table className="w-full text-sm" style={{ minWidth: 720 }}>
                  <thead>
                    <tr className="text-[9.5px] uppercase tracking-wide text-gray-400 font-extrabold">
                      <th className="text-left px-4 py-2">SKU</th>
                      <th className="text-left px-2 py-2">Model</th>
                      <th className="text-left px-2 py-2">Size</th>
                      <th className="text-right px-2 py-2">Qty</th>
                      <th className="text-right px-2 py-2">Supplier ₱</th>
                      <th className="text-right px-2 py-2 text-gray-300">Paid</th>
                      <th className="text-right px-4 py-2 text-gray-300">Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.lines.map(l => {
                      const key = `${o.order_number}:${l.idx}`;
                      const supShown = supDraft[key] !== undefined ? supDraft[key] : ((l.supplier || 0) > 0 ? String(Math.round((l.supplier || 0) / 100)) : "");
                      const skuShown = skuDraft[key] !== undefined ? skuDraft[key] : (l.sku || "");
                      const lineNet = (l.supplier || 0) > 0 ? l.paid - (l.supplier || 0) : null;
                      return (
                        <tr key={l.idx} className="border-t border-gray-100">
                          <td className="px-4 py-2">
                            <input className={`w-24 font-mono text-[11px] font-bold rounded-lg px-2 py-1 border ${l.sku_saved ? "border-gray-200 bg-gray-50" : "border-blue-300 border-dashed bg-white"}`}
                              placeholder="SKU…" value={skuShown}
                              onChange={e => setSkuDraft(d => ({ ...d, [key]: e.target.value }))}
                              onBlur={e => { const v = e.target.value; setSkuDraft(d => { const n = { ...d }; delete n[key]; return n; }); if (v.trim() !== (l.sku || "")) saveSku(o.order_number, l.idx, v); }}
                              onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                          </td>
                          <td className="px-2 py-2 text-xs font-semibold text-[#0d2430]">{l.name || <span className="text-gray-300 font-normal">—</span>}</td>
                          <td className="px-2 py-2 font-mono text-xs">{l.size || "—"}</td>
                          <td className="px-2 py-2 text-right">{l.qty}</td>
                          <td className="px-2 py-2 text-right">
                            <input className={`w-24 text-right border rounded-lg px-2 py-1 text-xs font-extrabold ${l.supplier_saved ? "border-gray-200 bg-gray-50" : "border-amber-400 border-dashed bg-white"}`}
                              inputMode="decimal" placeholder="—" value={supShown}
                              onChange={e => setSupDraft(d => ({ ...d, [key]: e.target.value }))}
                              onBlur={e => { const v = e.target.value; setSupDraft(d => { const n = { ...d }; delete n[key]; return n; }); if (v.trim() !== "" || (l.supplier || 0) > 0) saveSup(o.order_number, l.idx, v); }}
                              onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                          </td>
                          <td className="px-2 py-2 text-right font-bold text-gray-400">{peso(l.paid)}</td>
                          <td className={`px-4 py-2 text-right font-black ${lineNet == null ? "text-gray-300" : lineNet >= 0 ? "text-green-600" : "text-red-600"}`}>{lineNet == null ? "—" : peso(lineNet)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-gray-200 bg-gray-50/70 text-xs font-extrabold">
                      <td className="px-4 py-2" colSpan={4}></td>
                      <td className="px-2 py-2 text-right">{anyCost ? peso(supSum) : "—"}</td>
                      <td className="px-2 py-2 text-right text-gray-400">{peso(paidSum)}</td>
                      <td className={`px-4 py-2 text-right font-black ${!anyCost ? "text-gray-300" : net >= 0 ? "text-green-600" : "text-red-600"}`}>
                        {!anyCost ? "—" : peso(net)}{anyCost && !allCost ? "*" : ""}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-gray-400">
        Screenshot the top of a card down to the <b className="text-amber-600">Supplier ₱</b> column to send your supplier what to prepare (clean address + what you owe). <b className="text-blue-500">SKU</b> and <b className="text-amber-600">Supplier ₱</b> are editable (save on blur). <b>Paid</b> and <b>Net</b> are your internal numbers, kept to the right. Order numbers turn <b className="text-red-600">red</b> at 25+ days if not shipped.
      </p>
    </div>
  );
}
