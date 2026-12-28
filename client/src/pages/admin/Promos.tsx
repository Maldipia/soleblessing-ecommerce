import { useState, useEffect } from "react";
import { sbAdmin as sb } from "@/lib/supabaseAdmin";
import { Plus, Edit2, Trash2, X, Save, CheckCircle, Tag, TrendingUp, Users, Clock } from "lucide-react";
import { toast } from "sonner";

type Promo = {
  id: string; code: string; description: string;
  discount_type: "percent" | "fixed"; discount_value: number;
  min_order: number; max_uses: number | null; uses_count: number;
  active: boolean; expires_at: string | null; applies_to: string;
  created_at: string;
};

const fmtDate = (d: string | null) => d ? new Date(d).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }) : "Never";
const fmt = (c: number) => `₱${(c / 100).toLocaleString("en-PH")}`;
// Hype models (name-based) — flagged so the owner can spot them in broad sales.
const HYPE_RE = /\b(jordan|dunk|yeezy|travis|off[-\s]?white|sacai|panda|samba|gazelle|new balance\s*(550|990|992|993|997|998|2002|9060)|nb\s*(550|990|2002|9060))\b/i;
const isExpired = (d: string | null) => d ? new Date(d) < new Date() : false;

function PromoModal({ promo, onClose, onSave }: { promo?: Promo; onClose: () => void; onSave: () => void }) {
  const [form, setForm] = useState({
    code: promo?.code || "",
    description: promo?.description || "",
    discount_type: promo?.discount_type || "percent",
    discount_value: promo ? String(promo.discount_type === "fixed" ? promo.discount_value / 100 : promo.discount_value) : "",
    min_order: promo ? String(promo.min_order / 100) : "0",
    max_uses: promo?.max_uses ? String(promo.max_uses) : "",
    applies_to: promo?.applies_to || "all",
    active: promo?.active ?? true,
    expires_at: promo?.expires_at ? promo.expires_at.split("T")[0] : "",
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }));

  const generateCode = () => {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const code = Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
    set("code", code);
  };

  const handleSave = async () => {
    if (!form.code || !form.discount_value) { setErr("Code and discount are required."); return; }
    setSaving(true); setErr("");
    try {
      const discVal = form.discount_type === "fixed"
        ? Math.round(parseFloat(form.discount_value) * 100)
        : parseInt(form.discount_value);
      if (form.discount_type === "percent" && (discVal < 1 || discVal > 100)) { setErr("Percent must be 1–100"); return; }

      const payload = {
        code: form.code.toUpperCase().trim(),
        description: form.description || null,
        discount_type: form.discount_type,
        discount_value: discVal,
        min_order: Math.round(parseFloat(form.min_order || "0") * 100),
        max_uses: form.max_uses ? parseInt(form.max_uses) : null,
        applies_to: form.applies_to,
        active: form.active,
        expires_at: form.expires_at ? new Date(form.expires_at + "T23:59:59+08:00").toISOString() : null,
        updated_at: new Date().toISOString(),
      };

      if (promo?.id) {
        await sb.update("sb_promos", `id=eq.${promo.id}`, payload);
        toast.success("Promo code updated!");
      } else {
        await sb.insert("sb_promos", payload);
        toast.success("Promo code created!");
      }
      onSave();
    } catch(e: any) {
      if (e.message?.includes("unique")) setErr("Code already exists. Try another.");
      else setErr(e.message || "Save failed");
    } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
          <div>
            <h2 className="font-black text-[#0d2430] text-lg">{promo ? "Edit Promo Code" : "Create Promo Code"}</h2>
            <p className="text-xs text-gray-400 mt-0.5">Create discounts for your customers</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors"><X className="h-5 w-5" /></button>
        </div>

        <div className="p-6 space-y-5">
          {/* Code */}
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Promo Code *</label>
            <div className="flex gap-2">
              <input value={form.code} onChange={e => set("code", e.target.value.toUpperCase())}
                placeholder="e.g. SUMMER20" maxLength={20}
                className="flex-1 border border-gray-200 rounded-xl px-4 py-3 text-sm font-bold tracking-widest uppercase outline-none focus:border-[#0d2430] font-mono" />
              <button onClick={generateCode}
                className="px-4 py-3 bg-gray-100 text-gray-600 text-xs font-semibold rounded-xl hover:bg-gray-200 transition-colors whitespace-nowrap">
                Generate
              </button>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Description (shown to admin)</label>
            <input value={form.description} onChange={e => set("description", e.target.value)}
              placeholder="e.g. Summer sale 20% off for all orders"
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#0d2430]" />
          </div>

          {/* Discount Type + Value */}
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-2">Discount *</label>
            <div className="flex gap-2 mb-3">
              {[
                { val: "percent", label: "% Percent Off" },
                { val: "fixed", label: "₱ Fixed Amount" },
              ].map(t => (
                <button key={t.val} onClick={() => set("discount_type", t.val)}
                  className={`flex-1 py-2.5 text-xs font-bold rounded-xl border transition-all ${
                    form.discount_type === t.val ? "bg-[#0d2430] text-white border-[#0d2430]" : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
                  }`}>
                  {t.label}
                </button>
              ))}
            </div>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">
                {form.discount_type === "percent" ? "%" : "₱"}
              </span>
              <input type="number" value={form.discount_value} onChange={e => set("discount_value", e.target.value)}
                placeholder={form.discount_type === "percent" ? "20" : "200"}
                min="0" max={form.discount_type === "percent" ? "100" : undefined}
                className="w-full border border-gray-200 rounded-xl pl-9 pr-4 py-3 text-sm font-bold outline-none focus:border-[#0d2430]" />
            </div>
            {form.discount_value && (
              <p className="text-[11px] text-[#C9A84C] font-semibold mt-1.5 pl-1">
                {form.discount_type === "percent"
                  ? `${form.discount_value}% off every qualifying order`
                  : `₱${form.discount_value} off every qualifying order`}
              </p>
            )}
          </div>

          {/* Min Order + Max Uses */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Min. Order (₱)</label>
              <input type="number" value={form.min_order} onChange={e => set("min_order", e.target.value)}
                placeholder="0 = no minimum"
                className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#0d2430]" />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Max Uses (blank = unlimited)</label>
              <input type="number" value={form.max_uses} onChange={e => set("max_uses", e.target.value)}
                placeholder="Unlimited"
                className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#0d2430]" />
            </div>
          </div>

          {/* Applies To + Expiry */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Applies To</label>
              <select value={form.applies_to} onChange={e => set("applies_to", e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#0d2430]">
                {["all","sneakers","apparel","perfume","shoe care"].map(o => (
                  <option key={o} value={o}>{o.charAt(0).toUpperCase() + o.slice(1)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">Expiry Date</label>
              <input type="date" value={form.expires_at} onChange={e => set("expires_at", e.target.value)}
                min={new Date().toISOString().split("T")[0]}
                className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#0d2430]" />
            </div>
          </div>

          {/* Active Toggle */}
          <div className="flex items-center justify-between py-3 px-4 bg-gray-50 rounded-xl">
            <div>
              <div className="text-sm font-semibold text-[#0d2430]">Active Status</div>
              <div className="text-xs text-gray-400">{form.active ? "Customers can use this code" : "Code is disabled"}</div>
            </div>
            <button onClick={() => set("active", !form.active)}
              className={`w-12 h-6 rounded-full transition-all relative ${form.active ? "bg-green-500" : "bg-gray-300"}`}>
              <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${form.active ? "left-6" : "left-0.5"}`} />
            </button>
          </div>

          {err && <p className="text-red-500 text-xs bg-red-50 px-4 py-2 rounded-lg">{err}</p>}

          <div className="flex gap-3 pt-1">
            <button onClick={onClose} className="flex-1 border border-gray-200 py-3 text-sm font-semibold text-gray-600 hover:bg-gray-50 rounded-xl transition-colors">
              Cancel
            </button>
            <button onClick={handleSave} disabled={saving}
              className="flex-1 bg-[#0d2430] text-white py-3 text-sm font-bold tracking-wide rounded-xl hover:bg-[#122d3a] disabled:opacity-50 flex items-center justify-center gap-2">
              {saving ? "Saving…" : <><Save className="h-4 w-4" /> {promo ? "Update Code" : "Create Code"}</>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


// ─── On Sale Now: every pair currently discounted (sale < SRP) ──────────────
// One line per pair. ✕ pulls it out of the sale: restores the price it had
// before the 12/12 cuts (from the activity log) or SRP when no record exists.
export function OnSaleNow() {
  const [rows, setRows] = useState<any[]>([]);
  const [wasMap, setWasMap] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [deep, setDeep] = useState(false);
  const [shown, setShown] = useState(60);
  const [busy, setBusy] = useState<string | null>(null);
  const [edit, setEdit] = useState<Record<string, string>>({}); // in-progress Xmas price edits (pesos)
  const [countdown, setCountdown] = useState<any>(null); // active countdown campaign (sb_flash_sales)
  const [groupEdit, setGroupEdit] = useState<Record<string, string>>({}); // per-SKU "set all sizes" price (pesos)

  const load = async () => {
    setLoading(true);
    try {
      const inv = await sb.select("sb_inventory",
        "select=item_code,name,sku,size,srp,selling_price,clearance_price,unit_cost,stock,status&status=eq.Available&stock=gt.0&order=item_code.asc&limit=5000");
      const sale = (inv || []).filter((r: any) => (r.selling_price || 0) > 0 && (r.srp || 0) > r.selling_price);
      setRows(sale);
      // "Was" = price before the first 12/12-era change (earliest old_value since Dec 8)
      try {
        const log = await sb.select("sb_activity_log",
          "select=item_code,old_value,at&table_name=eq.sb_inventory&field=eq.selling_price&at=gte.2026-12-08T16:00:00Z&order=at.asc&limit=5000");
        const m: Record<string, number> = {};
        (log || []).forEach((l: any) => { if (!(l.item_code in m)) { const v = parseInt(l.old_value, 10); if (v > 0) m[l.item_code] = v; } });
        setWasMap(m);
      } catch { /* list still works without history */ }
      // active countdown campaign (for the banner + revert context)
      try {
        const now = new Date().toISOString();
        const cd = await sb.select("sb_flash_sales",
          `select=id,name,ends_at,status&status=eq.active&ends_at=gt.${now}&order=ends_at.asc&limit=1`);
        setCountdown((cd && cd[0]) || null);
      } catch { /* banner optional */ }
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const clrOf = (r: any) => (r.clearance_price && r.clearance_price > r.selling_price) ? r.clearance_price : r.selling_price;
  const pct = (r: any) => { const c = clrOf(r); return c > r.selling_price ? Math.round(100 * (c - r.selling_price) / c) : 0; };
  const filtered = rows.filter(r => {
    if (deep && pct(r) < 50) return false;
    const s = q.trim().toLowerCase();
    return !s || `${r.name} ${r.item_code} ${r.sku}`.toLowerCase().includes(s);
  }).sort((a, b) =>                                    // group same SKU together (all sizes adjacent)
    (a.sku || "~~~").localeCompare(b.sku || "~~~") ||
    (a.name || "").localeCompare(b.name || "") ||
    (a.item_code || "").localeCompare(b.item_code || "")
  );
  const retail = filtered.reduce((s, r) => s + r.selling_price, 0);
  const deepest = filtered.reduce((m, r) => Math.max(m, pct(r)), 0);
  const belowCost = filtered.filter(r => (r.unit_cost || 0) > 0 && r.selling_price < r.unit_cost).length;
  // group the (already SKU-sorted) list into one block per SKU (sizes together)
  const groups: [string, any[]][] = (() => {
    const m = new Map<string, any[]>();
    for (const r of filtered) {
      const k = (r.sku && String(r.sku).trim()) ? String(r.sku).trim() : "name::" + (r.name || r.item_code);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    }
    return [...m.entries()];
  })();

  const removeFromSale = async (r: any) => {
    const target = (r.clearance_price && r.clearance_price > r.selling_price)
      ? r.clearance_price
      : (wasMap[r.item_code] && wasMap[r.item_code] > r.selling_price ? wasMap[r.item_code] : r.srp);
    if (!confirm(`Remove from sale?\n\n${r.name} · ${r.size} · ${r.item_code}\nNow ${fmt(r.selling_price)} → restore to clearance ${fmt(target)}`)) return;
    setBusy(r.item_code);
    try {
      await sb.update("sb_inventory", `item_code=eq.${encodeURIComponent(r.item_code)}`, { selling_price: target });
      toast.success(`${r.item_code} restored to clearance — ${fmt(target)}`);
      load();
    } catch (e: any) { toast.error("Failed: " + (e.message || e)); }
    finally { setBusy(null); }
  };

  // Christmas worksheet: edit the Xmas price (pesos) → posts live as the new
  // selling_price (centavos). No Save button: commits on blur / Enter. Guards
  // against empty/zero (reverts) and below-cost (confirm). Logged via sb.update.
  const commitXmas = async (r: any, raw: string) => {
    const clear = () => setEdit(e => { const n = { ...e }; delete n[r.item_code]; return n; });
    const pesos = Math.round(parseFloat(raw));
    if (!pesos || pesos <= 0) { clear(); return; }      // invalid → revert to posted
    const cent = pesos * 100;
    if (cent === r.selling_price) { clear(); return; }  // unchanged → no write
    // No confirmation popup — edits post live immediately; the red Net flags below-cost.
    setBusy(r.item_code);
    try {
      await sb.update("sb_inventory", `item_code=eq.${encodeURIComponent(r.item_code)}`, { selling_price: cent });
      toast.success(`${r.item_code} → ${fmt(cent)} · live on site in ~1 min`);
      setRows(rs => rs.map(x => x.item_code === r.item_code ? { ...x, selling_price: cent } : x)
                      .filter(x => (x.srp || 0) > (x.selling_price || 0))); // drops off if ≥ SRP
      clear();
    } catch (e: any) { toast.error("Failed: " + (e.message || e)); clear(); }
    finally { setBusy(null); }
  };

  // Set one Countdown price for every size of a SKU at once.
  const applyGroupPrice = async (key: string, items: any[], raw: string) => {
    const pesos = Math.round(parseFloat(raw));
    if (!pesos || pesos <= 0) return;
    const cent = pesos * 100;
    if (!confirm(`Set Countdown Sale ₱${pesos.toLocaleString()} for ALL ${items.length} size(s) of ${items[0].name}?`)) return;
    setBusy("group:" + key);
    try {
      const codes = items.map(i => i.item_code).join(",");
      await sb.update("sb_inventory", `item_code=in.(${codes})`, { selling_price: cent });
      toast.success(`${items[0].name}: ${items.length} size(s) → ${fmt(cent)} · live in ~1 min`);
      const inGroup = new Set(items.map(i => i.item_code));
      setRows(rs => rs.map(x => inGroup.has(x.item_code) ? { ...x, selling_price: cent } : x)
                      .filter(x => (x.srp || 0) > (x.selling_price || 0))); // drops off if ≥ SRP
      setGroupEdit(g => { const n = { ...g }; delete n[key]; return n; });
    } catch (e: any) { toast.error("Failed: " + (e.message || e)); }
    finally { setBusy(null); }
  };

  return (
    <div className="mt-10">
      <h2 className="text-sm font-black uppercase tracking-wider text-[#0d2430] mb-3">🏷️ On Sale Now <span className="text-gray-400 font-bold normal-case">— grouped by SKU · every pair below SRP</span></h2>
      <div className="bg-[#0d2430] text-white rounded-2xl px-5 py-3.5 flex items-center gap-7 flex-wrap mb-3">
        <div><p className="text-[9px] font-bold uppercase tracking-[.12em] text-white/60">Pairs on sale</p><p className="text-base font-black">{filtered.length.toLocaleString()}</p></div>
        <div><p className="text-[9px] font-bold uppercase tracking-[.12em] text-white/60">Retail if all sold</p><p className="text-base font-black">{fmt(retail)}</p></div>
        <div><p className="text-[9px] font-bold uppercase tracking-[.12em] text-white/60">Deepest cut</p><p className="text-base font-black text-[#C9A84C]">-{deepest}%</p></div>
        <div><p className="text-[9px] font-bold uppercase tracking-[.12em] text-white/60">Below cost</p><p className={`text-base font-black ${belowCost ? "text-[#ff8f8f]" : "text-white"}`}>{belowCost}</p></div>
      </div>
      {countdown && (
        <div className="bg-[#15202b] text-white rounded-2xl px-5 py-3 flex items-center gap-4 flex-wrap mb-3 border border-[#C9A84C]/40">
          <span className="inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-wider"><span className="w-2 h-2 rounded-full bg-green-400 inline-block" />Countdown live</span>
          <span className="text-sm font-black text-[#C9A84C]">{countdown.name}</span>
          <span className="text-[11px] text-white/70 flex-1 min-w-[220px] leading-relaxed">Customers pay the <b className="text-white">Countdown Sale ₱</b> until {new Date(countdown.ends_at).toLocaleString()}. When it ends, prices revert to <b className="text-white">Clearance ₱</b>.</span>
        </div>
      )}
      <div className="flex gap-2 flex-wrap items-center mb-3">
        <input value={q} onChange={e => { setQ(e.target.value); setShown(60); }} placeholder="🔍 Search name, code, SKU…"
          className="flex-1 min-w-[190px] bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-[13px] outline-none focus:border-[#C9A84C]" />
        <button onClick={() => setDeep(false)} className={`px-3.5 py-2 rounded-full text-xs font-bold border ${!deep ? "bg-[#0d2430] text-white border-[#0d2430]" : "bg-white text-gray-500 border-gray-200"}`}>All</button>
        <button onClick={() => setDeep(true)} className={`px-3.5 py-2 rounded-full text-xs font-bold border ${deep ? "bg-[#0d2430] text-white border-[#0d2430]" : "bg-white text-gray-500 border-gray-200"}`}>-50% and deeper</button>
      </div>
      {loading && <div className="py-10 text-center text-sm text-gray-400">Loading…</div>}
      {!loading && groups.length === 0 && <div className="py-10 text-center text-sm text-gray-400 bg-white border border-gray-100 rounded-2xl">No pairs on sale match.</div>}
      <div className="space-y-3">
        {!loading && groups.slice(0, shown).map(([key, items]) => {
          const head = items[0];
          const hype = HYPE_RE.test(head.name || "");
          const clrs = items.map(clrOf);
          const clrMin = Math.min(...clrs), clrMax = Math.max(...clrs);
          const gval = key in groupEdit ? groupEdit[key] : "";
          const headUrl = `/inventory/${encodeURIComponent(head.item_code)}`;
          const gBusy = busy === "group:" + key;
          return (
          <div key={key} className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
            <div className="bg-[#15202b] text-white px-4 py-2.5 flex items-center gap-3 flex-wrap">
              {head.sku
                ? <a href={headUrl} target="_blank" rel="noopener noreferrer" className="bg-white/15 hover:bg-white/25 rounded-md px-2 py-0.5 text-[11px] font-black">{head.sku} ↗</a>
                : <span className="bg-white/10 rounded-md px-2 py-0.5 text-[11px] font-bold text-white/50">no SKU</span>}
              <span className={`font-black text-sm ${hype ? "text-[#c9a7ff]" : "text-white"}`}>{head.name}</span>
              {hype && <span className="text-[8px] font-black bg-[#EDE4FB] text-[#6D28D9] rounded px-1.5 py-0.5">HYPE</span>}
              <span className="text-[11px] text-white/55">· {items.length} size{items.length > 1 ? "s" : ""} · Clearance {clrMin === clrMax ? fmt(clrMin) : `${fmt(clrMin)}–${fmt(clrMax)}`}</span>
              <div className="ml-auto flex items-center gap-2">
                <span className="text-[9px] uppercase tracking-[.08em] text-white/55 font-bold hidden sm:inline">Countdown ₱ — all sizes</span>
                <input inputMode="numeric" value={gval} placeholder="price" disabled={gBusy}
                  onChange={e => { const v = e.target.value.replace(/[^\d]/g, ""); setGroupEdit(m => ({ ...m, [key]: v })); }}
                  onKeyDown={e => { if (e.key === "Enter") applyGroupPrice(key, items, gval); }}
                  className="w-[92px] text-right font-black text-[#0d2430] border-[1.6px] border-[#C9A84C] bg-[#FFFDF5] rounded-lg px-2 py-1.5 outline-none disabled:opacity-50" />
                <button disabled={gBusy || !gval} onClick={() => applyGroupPrice(key, items, gval)}
                  className="bg-[#C9A84C] text-[#15202b] rounded-lg px-3 py-1.5 text-[11px] font-black hover:brightness-95 disabled:opacity-40">Apply to {items.length}</button>
              </div>
            </div>
            <div className="overflow-x-auto"><div className="min-w-[780px]">
              <div className="grid grid-cols-[82px_56px_82px_84px_96px_118px_58px_88px_44px] items-center gap-x-3 px-4 h-8 bg-gray-50/80 text-[9px] font-black uppercase tracking-[.1em] text-gray-400">
                <span>Code</span><span>Size</span><span className="text-right">SRP</span><span className="text-right text-[#C9A84C]">Unit Cost</span><span className="text-right">Clearance ₱</span><span className="text-right text-[#C9A84C]">Countdown Sale ₱</span><span className="text-right">% Off</span><span className="text-right text-[#C9A84C]">Net</span><span className="text-center">✕</span>
              </div>
              {items.map(r => {
                const posted = Math.round(r.selling_price / 100);
                const val = r.item_code in edit ? edit[r.item_code] : String(posted);
                const pesos = parseFloat(val);
                const xCent = Number.isFinite(pesos) ? Math.round(pesos * 100) : r.selling_price;
                const hasCost = (r.unit_cost || 0) > 0;
                const netCent = xCent - (r.unit_cost || 0);
                const clrCent = clrOf(r);
                const sameAsClr = r.selling_price >= clrCent;
                const rUrl = `/inventory/${encodeURIComponent(r.item_code)}`;
                return (
                <div key={r.item_code} className="grid grid-cols-[82px_56px_82px_84px_96px_118px_58px_88px_44px] items-center gap-x-3 px-4 h-[44px] text-xs border-t border-gray-50">
                  <a href={rUrl} target="_blank" rel="noopener noreferrer" className="text-[10px] font-black bg-gray-100 text-gray-500 rounded-md px-1 py-0.5 text-center truncate hover:bg-gray-200">{r.item_code}</a>
                  <span className="font-bold text-gray-600">{r.size}</span>
                  <span className="text-right font-bold text-gray-400 line-through">{fmt(r.srp)}</span>
                  <span className="text-right font-bold text-gray-600">{hasCost ? fmt(r.unit_cost) : "—"}</span>
                  <span className="text-right font-black text-[#0d2430]">{fmt(clrCent)}</span>
                  <span className="text-right">
                    <input inputMode="numeric" value={val} disabled={busy === r.item_code}
                      onChange={e => { const v = e.target.value.replace(/[^\d]/g, ""); setEdit(m => ({ ...m, [r.item_code]: v })); }}
                      onFocus={e => e.currentTarget.select()}
                      onKeyDown={e => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }}
                      onBlur={() => commitXmas(r, val)}
                      title={sameAsClr ? "Same as clearance — not discounted. Type a lower price to put this size on the countdown." : ""}
                      className={`w-full text-right font-black rounded-lg px-2 py-1.5 outline-none focus:border-[#0d2430] focus:bg-white disabled:opacity-50 ${sameAsClr ? "text-gray-400 border-[1.5px] border-dashed border-gray-300 bg-transparent" : "text-[#0d2430] border-[1.5px] border-[#C9A84C] bg-[#FFFDF5]"}`} />
                  </span>
                  <span className="text-right font-black">{pct(r) > 0 ? <span className="text-green-600">-{pct(r)}%</span> : <span className="text-gray-300">—</span>}</span>
                  <span className={`text-right font-black ${!hasCost ? "text-gray-400" : netCent < 0 ? "text-red-600" : "text-green-700"}`}>
                    {!hasCost ? "—" : (netCent >= 0 ? "+" : "−") + fmt(Math.abs(netCent))}
                  </span>
                  <button title="Remove from sale" disabled={busy === r.item_code} onClick={() => removeFromSale(r)}
                    className="h-[28px] w-[30px] rounded-lg border-[1.5px] border-red-200 text-red-500 text-[13px] font-black hover:bg-red-50 disabled:opacity-40">✕</button>
                </div>
                );
              })}
            </div></div>
          </div>
          );
        })}
      </div>
      {!loading && groups.length > shown && (
        <div className="p-3 text-center">
          <button onClick={() => setShown(x => x + 40)} className="text-xs font-black text-[#C9A84C] hover:underline">Show more ({groups.length - shown} SKUs left)</button>
        </div>
      )}
      <p className="text-[10px] text-gray-400 mt-2">Each <b>SKU</b> is one block with all its sizes. Set the <b>Countdown ₱ for every size at once</b> using the gold box + Apply in the block header, or edit a single size's box below. <b>Clearance ₱</b> is the normal price (the fallback); <b>Countdown Sale ₱</b> defaults to clearance (dashed = not discounted). <b>% Off</b> is vs clearance; when the countdown ends, prices revert to clearance. <b>Net</b> = Countdown − Unit Cost. ✕ restores a pair to its clearance price. Changes reach the website in ~1 minute.</p>
    </div>
  );
}

export default function AdminPromos() {
  const [promos, setPromos] = useState<Promo[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<{ open: boolean; promo?: Promo }>({ open: false });
  const [usagePromo, setUsagePromo] = useState<string | null>(null);
  const [usage, setUsage] = useState<any[]>([]);

  const load = async () => {
    setLoading(true);
    try { setPromos(await sb.select("sb_promos", "order=created_at.desc")); }
    catch(e) { console.error(e); }
    finally { setLoading(false); }
  };

  const loadUsage = async (promoId: string) => {
    try {
      const data = await sb.select("sb_promo_uses", `promo_id=eq.${promoId}&order=created_at.desc&limit=20`);
      setUsage(data);
    } catch(e) { setUsage([]); }
  };

  useEffect(() => { load(); }, []);

  const deletePromo = async (id: string, code: string) => {
    if (!confirm(`Delete promo code "${code}"? This cannot be undone.`)) return;
    await sb.delete("sb_promos", `id=eq.${id}`);
    toast.success("Promo code deleted");
    load();
  };

  const toggleActive = async (p: Promo) => {
    await sb.update("sb_promos", `id=eq.${p.id}`, { active: !p.active, updated_at: new Date().toISOString() });
    toast.success(p.active ? "Code deactivated" : "Code activated");
    load();
  };

  const stats = {
    total: promos.length,
    active: promos.filter(p => p.active && !isExpired(p.expires_at)).length,
    totalUses: promos.reduce((s, p) => s + p.uses_count, 0),
    expired: promos.filter(p => isExpired(p.expires_at)).length,
  };

  return (
    <div className="space-y-6">
      {modal.open && (
        <PromoModal promo={modal.promo} onClose={() => setModal({ open: false })}
          onSave={() => { setModal({ open: false }); load(); }} />
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "Total Codes", value: stats.total, icon: Tag, color: "text-blue-600", bg: "bg-blue-50" },
          { label: "Active", value: stats.active, icon: CheckCircle, color: "text-green-600", bg: "bg-green-50" },
          { label: "Total Uses", value: stats.totalUses, icon: Users, color: "text-purple-600", bg: "bg-purple-50" },
          { label: "Expired", value: stats.expired, icon: Clock, color: "text-amber-600", bg: "bg-amber-50" },
        ].map(s => (
          <div key={s.label} className="bg-white border border-gray-100 rounded-xl p-5">
            <div className={`w-9 h-9 ${s.bg} rounded-lg flex items-center justify-center mb-3`}>
              <s.icon className={`h-4 w-4 ${s.color}`} />
            </div>
            <div className="text-2xl font-black text-[#0d2430]">{s.value}</div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Header + Create */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-[#0d2430] uppercase tracking-wide">All Promo Codes</h3>
          <p className="text-xs text-gray-400 mt-0.5">Create and manage discount codes for your customers</p>
        </div>
        <button onClick={() => setModal({ open: true })}
          className="flex items-center gap-2 bg-[#C9A84C] text-[#050f12] px-5 py-2.5 text-xs font-bold rounded-xl hover:opacity-90 transition-opacity">
          <Plus className="h-4 w-4" /> Create Promo Code
        </button>
      </div>

      {/* Promo cards */}
      {loading ? (
        <div className="bg-white border border-gray-100 rounded-xl py-16 text-center">
          <div className="flex gap-2 justify-center">{[0,1,2].map(i=><div key={i} className="w-2 h-2 bg-[#C9A84C] rounded-full animate-bounce" style={{animationDelay:`${i*.15}s`}}/>)}</div>
        </div>
      ) : promos.length === 0 ? (
        <div className="bg-white border border-gray-100 rounded-xl py-20 text-center">
          <Tag className="h-12 w-12 text-gray-200 mx-auto mb-4" />
          <p className="text-sm font-semibold text-[#0d2430] mb-1">No promo codes yet</p>
          <p className="text-xs text-gray-400 mb-6">Create your first discount code to boost sales</p>
          <button onClick={() => setModal({ open: true })}
            className="bg-[#0d2430] text-white px-6 py-3 text-xs font-bold rounded-xl hover:bg-[#122d3a]">
            Create First Code
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {promos.map(p => {
            const expired = isExpired(p.expires_at);
            const exhausted = p.max_uses !== null && p.uses_count >= p.max_uses;
            const live = p.active && !expired && !exhausted;

            return (
              <div key={p.id} className="bg-white border border-gray-100 rounded-xl overflow-hidden">
                <div className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-4">
                      {/* Code badge */}
                      <div className={`px-4 py-3 rounded-xl font-black font-mono text-lg tracking-widest flex-shrink-0 ${
                        live ? "bg-[#0d2430] text-white" : "bg-gray-100 text-gray-400"
                      }`}>
                        {p.code}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            live ? "bg-green-100 text-green-700" :
                            expired ? "bg-amber-100 text-amber-700" :
                            exhausted ? "bg-blue-100 text-blue-700" :
                            "bg-gray-100 text-gray-500"
                          }`}>
                            {live ? "✓ Active" : expired ? "Expired" : exhausted ? "Used Up" : "Inactive"}
                          </span>
                          <span className="text-[10px] text-gray-400 capitalize">{p.applies_to === "all" ? "All categories" : p.applies_to}</span>
                        </div>
                        <div className="text-xl font-black text-[#C9A84C] mb-0.5">
                          {p.discount_type === "percent" ? `${p.discount_value}% OFF` : `${fmt(p.discount_value)} OFF`}
                        </div>
                        {p.description && <p className="text-xs text-gray-500 mb-2">{p.description}</p>}
                        <div className="flex flex-wrap gap-3 text-[10px] text-gray-400">
                          {p.min_order > 0 && <span>Min order: {fmt(p.min_order)}</span>}
                          <span>Used: <strong className="text-[#0d2430]">{p.uses_count}</strong>{p.max_uses ? ` / ${p.max_uses}` : " times"}</span>
                          <span>Expires: <strong className={expired ? "text-red-500" : "text-[#0d2430]"}>{fmtDate(p.expires_at)}</strong></span>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button onClick={() => { setUsagePromo(usagePromo === p.id ? null : p.id); if (usagePromo !== p.id) loadUsage(p.id); }}
                        className="text-[11px] font-semibold text-[#C9A84C] hover:underline flex items-center gap-1">
                        <TrendingUp className="h-3 w-3" /> Usage
                      </button>
                      <button onClick={() => toggleActive(p)}
                        className={`text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-colors ${
                          p.active ? "bg-red-50 text-red-500 hover:bg-red-100" : "bg-green-50 text-green-600 hover:bg-green-100"
                        }`}>
                        {p.active ? "Deactivate" : "Activate"}
                      </button>
                      <button onClick={() => setModal({ open: true, promo: p })}
                        className="w-8 h-8 flex items-center justify-center bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 transition-colors">
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => deletePromo(p.id, p.code)}
                        className="w-8 h-8 flex items-center justify-center bg-gray-100 text-gray-400 rounded-lg hover:bg-red-50 hover:text-red-500 transition-colors">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Usage drawer */}
                  {usagePromo === p.id && (
                    <div className="mt-4 pt-4 border-t border-gray-50">
                      <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Usage History</h4>
                      {usage.length === 0 ? (
                        <p className="text-xs text-gray-400 text-center py-4">No uses yet</p>
                      ) : (
                        <div className="space-y-2">
                          {usage.map(u => (
                            <div key={u.id} className="flex justify-between items-center text-xs text-gray-600 py-2 border-b border-gray-50">
                              <span><strong>{u.order_number}</strong> · {u.customer_name}</span>
                              <span className="text-green-600 font-semibold">Saved {fmt(u.discount_applied)}</span>
                              <span className="text-gray-400">{fmtDate(u.created_at)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
