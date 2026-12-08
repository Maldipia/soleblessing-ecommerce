// Apparels Inventory — one line per size row (same feel as Latest Inventory):
// click ✏️ and edit everything inline (name, size, qty, SRP, sale, cost,
// status). "+ Add Apparel" creates the next AP-code with one row per size;
// the 📸 thumb opens the gallery (up to 6 photos, first = catalog thumbnail).
import { useEffect, useMemo, useState } from "react";
import { sbAdmin as sb, adminCred } from "@/lib/supabaseAdmin";
import { toast } from "sonner";

type Row = {
  item_code: string; name: string; sku: string; size: string;
  srp: number | null; selling_price: number | null; unit_cost: number | null;
  stock: number | null; status: string; notes?: string | null;
};

const peso = (c: number | null | undefined) => (c || c === 0) ? Math.round((c || 0) / 100).toLocaleString("en-PH") : "—";
const toC = (p: string) => { const v = Math.round(parseFloat(p || "0") * 100); return isNaN(v) ? 0 : v; };
const STATUSES = ["Available", "Reserved", "Sold", "Returned", "Damaged", "Archived"];

export default function ApparelInventory() {
  const [rows, setRows] = useState<Row[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});   // sku -> first photo
  const [counts, setCounts] = useState<Record<string, number>>({});   // sku -> photo count
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [ev, setEv] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [galSku, setGalSku] = useState<string | null>(null);
  const [gal, setGal] = useState<{ position: number; url: string }[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [add, setAdd] = useState({ name: "", type: "Casual", sizes: "XS,S,M,L,XL", srp: "", sale: "", cost: "" });

  const load = async () => {
    setLoading(true);
    try {
      const inv: Row[] = await sb.select("sb_inventory",
        "select=item_code,name,sku,size,srp,selling_price,unit_cost,stock,status,notes&category=eq.Apparel&order=item_code");
      setRows(inv || []);
      const imgs: any[] = await sb.select("sb_product_images", "select=item_code,position,url&order=item_code,position");
      const t: Record<string, string> = {}; const c: Record<string, number> = {};
      (imgs || []).forEach(g => { c[g.item_code] = (c[g.item_code] || 0) + 1; if (!t[g.item_code]) t[g.item_code] = g.url; });
      setThumbs(t); setCounts(c);
    } catch (e: any) { toast.error("Load failed: " + (e.message || e)); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const keyOf = (r: Row) => (r.sku || r.item_code).replace(/\s+/g, "");
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter(r => !s || r.item_code.toLowerCase().includes(s) || (r.name || "").toLowerCase().includes(s) || (r.sku || "").toLowerCase().includes(s));
  }, [rows, q]);
  const pieces = rows.reduce((n, r) => n + (r.status === "Available" ? (r.stock || 0) : 0), 0);

  const startEdit = (r: Row) => {
    setEditing(r.item_code);
    setEv({ name: r.name, size: r.size, stock: String(r.stock ?? 0), srp: String(Math.round((r.srp || 0) / 100)), sale: String(Math.round((r.selling_price || 0) / 100)), cost: String(Math.round((r.unit_cost || 0) / 100)), status: r.status || "Available" });
  };
  const saveEdit = async (r: Row) => {
    setBusy(true);
    try {
      await sb.update("sb_inventory", `item_code=eq.${encodeURIComponent(r.item_code)}`, {
        name: ev.name, size: ev.size, stock: parseInt(ev.stock) || 0,
        srp: toC(ev.srp), selling_price: toC(ev.sale), unit_cost: toC(ev.cost),
        status: ev.status, updated_at: new Date().toISOString(),
      });
      toast.success(`${r.item_code} saved`);
      setEditing(null); load();
    } catch (e: any) { toast.error("Save failed: " + (e.message || e)); }
    finally { setBusy(false); }
  };

  const openGallery = async (r: Row) => {
    const key = keyOf(r); setGalSku(key);
    try { setGal(await sb.select("sb_product_images", `select=position,url&item_code=eq.${encodeURIComponent(key)}&order=position`)); }
    catch { setGal([]); }
  };
  const uploadSlot = async (position: number, file: File) => {
    if (!galSku) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast.error("JPEG/PNG/WebP only"); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("Max 5MB"); return; }
    setBusy(true);
    try {
      const base64: string = await new Promise((ok, err) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1]); fr.onerror = () => err(new Error("read failed")); fr.readAsDataURL(file); });
      const res = await fetch("/api/upload-image", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...adminCred(), item_code: galSku, sku: galSku, content_type: file.type, base64, gallery_position: position }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "upload failed");
      toast.success(`Photo ${position} saved`);
      const r = rows.find(x => keyOf(x) === galSku); if (r) openGallery(r);
      load();
    } catch (e: any) { toast.error(e.message || "Upload failed"); }
    finally { setBusy(false); }
  };

  const createApparel = async () => {
    if (!add.name.trim()) { toast.error("Name required"); return; }
    const sizes = add.sizes.split(",").map(s => s.trim()).filter(Boolean);
    if (!sizes.length) { toast.error("At least one size"); return; }
    setBusy(true);
    try {
      // next AP code from existing apparel SKUs
      const all: any[] = await sb.select("sb_inventory", "select=sku&category=eq.Apparel");
      const nums = (all || []).map(r => { const m = /^AP(\d+)/i.exec((r.sku || "").replace(/\s/g, "")); return m ? parseInt(m[1]) : 0; });
      const code = "AP" + String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, "0");
      for (const sz of sizes) {
        await sb.insert("sb_inventory", {
          item_code: `${code}-${sz.toUpperCase().replace(/\s+/g, "")}`, name: add.name.trim().toUpperCase(), sku: code,
          size: sz.toUpperCase(), srp: toC(add.srp), selling_price: toC(add.sale), unit_cost: toC(add.cost),
          stock: 0, status: "Available", condition: "New", brand: "SoleBlessing", category: "Apparel", tab: "APPAREL",
          notes: `Type: ${add.type}`,
        });
      }
      toast.success(`${code} created — ${sizes.length} size rows. Set quantities, then click 📸 to add photos.`);
      setShowAdd(false); setAdd({ name: "", type: "Casual", sizes: "XS,S,M,L,XL", srp: "", sale: "", cost: "" });
      load();
    } catch (e: any) { toast.error("Create failed: " + (e.message || e)); }
    finally { setBusy(false); }
  };

  const inp = "w-full border border-gray-200 rounded-md px-1.5 py-1 text-[11px] outline-none focus:border-[#C9A84C]";
  return (
    <div>
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div>
          <h2 className="text-lg font-black text-[#0d2430]">Apparels Inventory 👕</h2>
          <p className="text-[11px] text-gray-400">{rows.length} size rows · <b className="text-green-600">{pieces} pieces sellable</b> · qty 0 sa lahat ng sizes = hidden sa site</p>
        </div>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="🔍 Search code / name…"
          className="ml-auto border border-gray-200 rounded-lg px-3 py-2 text-[12px] outline-none focus:border-[#C9A84C] w-56" />
        <button onClick={() => setShowAdd(true)} className="bg-[#0d2430] text-white text-[11px] font-black px-4 py-2.5 rounded-full">+ Add Apparel</button>
      </div>

      <div className="bg-white border border-gray-100 rounded-xl overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead><tr className="text-[9px] uppercase tracking-[.1em] text-gray-400 text-left border-b border-gray-100">
            <th className="py-2.5 pl-3">📸</th><th>Item Code</th><th>Model</th><th>Size</th><th className="text-right">Qty</th>
            <th className="text-right">SRP ₱</th><th className="text-right bg-green-50/60 px-1">Sale ₱</th><th className="text-right">Cost ₱</th><th>Status</th><th></th>
          </tr></thead>
          <tbody>
            {filtered.map(r => {
              const ed = editing === r.item_code; const key = keyOf(r);
              return (
                <tr key={r.item_code} className="border-b border-gray-50 hover:bg-gray-50/60">
                  <td className="pl-3 py-2">
                    <button onClick={() => openGallery(r)} className="w-9 h-9 rounded-lg bg-[#F7F4EF] overflow-hidden flex items-center justify-center" title="Photos">
                      {thumbs[key] ? <img src={thumbs[key]} className="w-full h-full object-cover" /> : <span className="opacity-40">📸</span>}
                    </button>
                  </td>
                  <td className="font-black text-[#0d2430] whitespace-nowrap pr-2">{r.item_code}<div className="text-[9px] text-gray-300 font-normal">{counts[key] || 0} photos</div></td>
                  <td className="pr-2 min-w-[150px]">{ed ? <input className={inp} value={ev.name} onChange={e => setEv({ ...ev, name: e.target.value })} /> : <span className="font-bold">{r.name}</span>}</td>
                  <td className="pr-2 w-16">{ed ? <input className={inp} value={ev.size} onChange={e => setEv({ ...ev, size: e.target.value })} /> : <b>{r.size}</b>}</td>
                  <td className="text-right pr-2 w-16">{ed ? <input type="number" className={inp + " text-right"} value={ev.stock} onChange={e => setEv({ ...ev, stock: e.target.value })} /> : <b className={r.stock ? "text-green-600" : "text-red-400"}>{r.stock ?? 0}</b>}</td>
                  <td className="text-right pr-2 w-20 tabular-nums">{ed ? <input className={inp + " text-right"} value={ev.srp} onChange={e => setEv({ ...ev, srp: e.target.value })} /> : peso(r.srp)}</td>
                  <td className="text-right pr-2 w-20 tabular-nums bg-green-50/40 font-bold text-green-700">{ed ? <input className={inp + " text-right"} value={ev.sale} onChange={e => setEv({ ...ev, sale: e.target.value })} /> : peso(r.selling_price)}</td>
                  <td className="text-right pr-2 w-20 tabular-nums text-[#8a6d25]">{ed ? <input className={inp + " text-right"} value={ev.cost} onChange={e => setEv({ ...ev, cost: e.target.value })} /> : peso(r.unit_cost)}</td>
                  <td className="pr-2 w-24">{ed
                    ? <select className={inp} value={ev.status} onChange={e => setEv({ ...ev, status: e.target.value })}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select>
                    : <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${r.status === "Available" ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-500"}`}>{r.status}</span>}</td>
                  <td className="pr-3 text-right whitespace-nowrap">
                    {ed ? <>
                      <button disabled={busy} onClick={() => saveEdit(r)} className="text-[10px] font-black bg-[#C9A84C] text-white px-3 py-1.5 rounded-full mr-1">{busy ? "…" : "💾 Save"}</button>
                      <button onClick={() => setEditing(null)} className="text-[10px] font-bold text-gray-400 px-2">✕</button>
                    </> : <button onClick={() => startEdit(r)} className="text-[12px]" title="Edit line">✏️</button>}
                  </td>
                </tr>
              );
            })}
            {!loading && filtered.length === 0 && <tr><td colSpan={10} className="py-8 text-center text-gray-400 text-xs">No apparel yet — click + Add Apparel</td></tr>}
            {loading && <tr><td colSpan={10} className="py-8 text-center text-gray-400 text-xs">Loading…</td></tr>}
          </tbody>
        </table>
      </div>

      {/* gallery modal */}
      {galSku && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setGalSku(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-lg" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-black text-[#0d2430] mb-1">Photos — {galSku}</h3>
            <p className="text-[10.5px] text-gray-400 mb-3">Up to 6 · Photo 1 = catalog thumbnail · more than 1 = auto-sliding gallery sa product page</p>
            <div className="grid grid-cols-3 gap-2.5">
              {[1, 2, 3, 4, 5, 6].map(pos => {
                const g = gal.find(x => x.position === pos);
                return (
                  <label key={pos} className="relative aspect-square rounded-xl border-2 border-dashed border-gray-200 overflow-hidden flex items-center justify-center cursor-pointer hover:border-[#C9A84C]">
                    {g ? <img src={g.url} className="w-full h-full object-cover" /> : <span className="text-[10px] text-gray-300 font-bold">+ Photo {pos}</span>}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                      onChange={e => { const f = e.target.files?.[0]; if (f) uploadSlot(pos, f); e.currentTarget.value = ""; }} />
                    <span className="absolute top-1 left-1 bg-black/60 text-white text-[8px] font-black px-1.5 py-0.5 rounded-full">{pos}</span>
                  </label>
                );
              })}
            </div>
            <button onClick={() => setGalSku(null)} className="mt-4 w-full bg-[#0d2430] text-white text-[11px] font-black py-2.5 rounded-full">Done</button>
          </div>
        </div>
      )}

      {/* add apparel modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowAdd(false)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-md" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-black text-[#0d2430] mb-3">+ Add Apparel <span className="text-gray-300 font-bold text-[11px]">(auto-code: next AP###)</span></h3>
            <div className="space-y-2.5 text-[11px]">
              <input className="w-full border border-gray-200 rounded-lg px-3 py-2.5 outline-none focus:border-[#C9A84C]" placeholder="Product name (e.g. FLORAL JACQUARD FRINGE SHAWL)" value={add.name} onChange={e => setAdd({ ...add, name: e.target.value })} />
              <div className="flex gap-2">
                <select className="border border-gray-200 rounded-lg px-3 py-2.5 flex-1" value={add.type} onChange={e => setAdd({ ...add, type: e.target.value })}>
                  <option>Casual</option><option>Sports</option>
                </select>
                <input className="border border-gray-200 rounded-lg px-3 py-2.5 flex-1" placeholder="Sizes (XS,S,M,L,XL)" value={add.sizes} onChange={e => setAdd({ ...add, sizes: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <input className="border border-gray-200 rounded-lg px-3 py-2.5 w-1/3" placeholder="SRP ₱" value={add.srp} onChange={e => setAdd({ ...add, srp: e.target.value })} />
                <input className="border border-gray-200 rounded-lg px-3 py-2.5 w-1/3" placeholder="Sale ₱" value={add.sale} onChange={e => setAdd({ ...add, sale: e.target.value })} />
                <input className="border border-gray-200 rounded-lg px-3 py-2.5 w-1/3" placeholder="Cost ₱" value={add.cost} onChange={e => setAdd({ ...add, cost: e.target.value })} />
              </div>
              <p className="text-[10px] text-gray-400">Rows are created with qty 0 per size — type the quantities sa table pagkatapos, then click 📸 for photos.</p>
              <button disabled={busy} onClick={createApparel} className="w-full bg-[#C9A84C] text-white font-black py-3 rounded-full">{busy ? "Creating…" : "Create product"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
