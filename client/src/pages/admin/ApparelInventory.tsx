// Apparels Inventory — ONE LINE PER PRODUCT, styled after the owner's
// reference row: thumb · name+code · sizes dropdown (Free Size:7 ▾) ·
// SRP · sale (+% off) · unit cost · total units · visibility toggle ·
// Edit / View / Delete. Sizes edit as free text "FREE:4, XS:0, S:2" — typing
// a new size adds it. One sb_inventory row per size stays in sync behind it.
import { useEffect, useMemo, useState } from "react";
import { sbAdmin as sb, adminCred } from "@/lib/supabaseAdmin";
import { toast } from "sonner";

type Row = {
  item_code: string; name: string; sku: string; size: string;
  srp: number | null; selling_price: number | null; unit_cost: number | null;
  stock: number | null; status: string; notes?: string | null;
};
type Prod = { sku: string; name: string; notes: string; rows: Row[]; srp: number; sale: number; cost: number; qty: number; live: boolean };

const peso = (c: number) => "₱" + Math.round((c || 0) / 100).toLocaleString("en-PH");
const toC = (p: string) => { const v = Math.round(parseFloat(p || "0") * 100); return isNaN(v) ? 0 : v; };

export default function ApparelInventory() {
  const [rows, setRows] = useState<Row[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [ev, setEv] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [openSizes, setOpenSizes] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ size: string; qty: string }[]>([]);
  const [galSku, setGalSku] = useState<string | null>(null);
  const [gal, setGal] = useState<{ position: number; url: string }[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [add, setAdd] = useState({ name: "", type: "Casual", sizes: "FREE:1", srp: "", sale: "", cost: "" });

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

  const prods: Prod[] = useMemo(() => {
    const m = new Map<string, Prod>();
    rows.forEach(r => {
      const sku = (r.sku || r.item_code).replace(/\s+/g, "");
      if (!m.has(sku)) m.set(sku, { sku, name: r.name, notes: r.notes || "", rows: [], srp: 0, sale: 0, cost: 0, qty: 0, live: false });
      const p = m.get(sku)!;
      p.rows.push(r);
      p.srp = Math.max(p.srp, r.srp || 0); p.sale = Math.max(p.sale, r.selling_price || 0); p.cost = Math.max(p.cost, r.unit_cost || 0);
      p.qty += (r.stock || 0);
      if (r.status !== "Archived") p.live = true;
    });
    const s = q.trim().toLowerCase();
    return [...m.values()].filter(p => !s || p.sku.toLowerCase().includes(s) || p.name.toLowerCase().includes(s))
      .sort((a, b) => a.sku.localeCompare(b.sku));
  }, [rows, q]);

  const typeOf = (p: Prod) => (/type:\s*(\w+)/i.exec(p.notes || "")?.[1]) || "Apparel";
  const sizesText = (p: Prod) => p.rows.map(r => `${r.size}:${r.stock || 0}`).join(", ");
  const offPct = (p: Prod) => p.srp > 0 && p.sale > 0 && p.sale < p.srp ? Math.round((1 - p.sale / p.srp) * 100) : 0;

  // every new size row needs a catalog thumbnail (gallery photo 1)
  const linkThumb = async (itemCode: string, sku: string) => {
    const t = thumbs[sku]; if (!t) return;
    try {
      await sb.upsert("product_image_cache", "on_conflict=item_code", {
        item_code: itemCode, sku, supabase_url: t.split("?")[0] + "?v=" + Date.now(), sync_status: "OK", synced_at: new Date().toISOString(),
      });
    } catch { /* thumbnail is best-effort */ }
  };

  const openStock = (p: Prod) => {
    if (openSizes === p.sku) { setOpenSizes(null); return; }
    setDraft(p.rows.map(r => ({ size: String(r.size).toUpperCase(), qty: String(r.stock || 0) })));
    setOpenSizes(p.sku);
  };
  // Size & Stock popover save: update/insert sizes; sizes removed via 🗑 → qty 0
  const saveStock = async (p: Prod) => {
    const names = draft.map(d => d.size);
    if (new Set(names).size !== names.length) { toast.error("Duplicate size"); return; }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const existing = new Map(p.rows.map(r => [String(r.size).toUpperCase(), r]));
      for (const d of draft) {
        const qty = parseInt(d.qty) || 0;
        const r = existing.get(d.size);
        if (r) {
          await sb.update("sb_inventory", `item_code=eq.${encodeURIComponent(r.item_code)}`, { stock: qty, status: qty > 0 ? "Available" : r.status, updated_at: now });
          existing.delete(d.size);
        } else {
          await sb.insert("sb_inventory", {
            item_code: `${p.sku}-${d.size.replace(/[^A-Z0-9]/g, "")}`, name: p.name, sku: p.sku, size: d.size,
            srp: p.srp, selling_price: p.sale, unit_cost: p.cost, stock: qty,
            status: "Available", condition: "New", brand: "SoleBlessing", category: "Apparel", tab: "APPAREL", notes: p.notes || null,
          });
          await linkThumb(`${p.sku}-${d.size.replace(/[^A-Z0-9]/g, "")}`, p.sku);
        }
      }
      for (const r of existing.values()) {
        await sb.update("sb_inventory", `item_code=eq.${encodeURIComponent(r.item_code)}`, { stock: 0, updated_at: now });
      }
      toast.success(`${p.sku} stock saved`);
      setOpenSizes(null); load();
    } catch (e: any) { toast.error("Save failed: " + (e.message || e)); }
    finally { setBusy(false); }
  };

  // 🏷️ Zara-style clothing tags: one sticker per PIECE (qty copies per size),
  // QR → that item's live product page (price + sizes + checkout).
  const qrImg = (code: string) => `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=4&data=${encodeURIComponent("https://soleblessingofficial.com/inventory/" + code)}`;
  const esc = (x: any) => String(x ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as any)[c]);
  const printTags = (p: Prod) => {
    // ONE QR per product (owner's rule) — the tag links to the product page
    // (/inventory/<SKU>), same link for every size. The sheet repeats the
    // same tag so she can cut one per piece; reprint anytime.
    const copies = Math.min(Math.max(p.qty, 8), 40);
    const w = window.open("", "_blank"); if (!w) { toast.error("Allow pop-ups to print tags"); return; }
    const qr = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=4&data=${encodeURIComponent("https://soleblessingofficial.com/inventory/" + p.sku)}`;
    const one = `<div class="s"><img src="${qr}"><div class="c">${esc(p.sku)}</div><div class="m">${esc(p.name)}</div></div>`;
    w.document.write(`<!doctype html><html><head><title>${esc(p.sku)} tags</title><style>
      @page{size:A4;margin:8mm}body{margin:0;font-family:Arial,sans-serif}
      .g{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm}
      .s{border:1px dashed #bbb;border-radius:2mm;padding:2mm;text-align:center;break-inside:avoid}
      .s img{width:28mm;height:28mm}.c{font:700 11pt monospace}.m{font-size:7pt;color:#333;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    </style></head><body><div class="g">${Array(copies).fill(one).join("")}</div>
    <script>window.onload=()=>setTimeout(()=>window.print(),600)<\/script></body></html>`);
    w.document.close();
    toast.success(`${copies} copies of the ${p.sku} tag — same QR, cut as needed`);
  };
  const startEdit = (p: Prod) => {
    setEditing(p.sku);
    setEv({ name: p.name, sizes: sizesText(p), srp: String(Math.round(p.srp / 100) || ""), sale: String(Math.round(p.sale / 100) || ""), cost: String(Math.round(p.cost / 100) || "") });
  };

  const parseSizes = (txt: string): [string, number][] =>
    txt.split(",").map(s => s.trim()).filter(Boolean).map(tok => {
      const m = /^(.+?)[\s:=]+(\d+)$/.exec(tok);
      return m ? [m[1].trim().toUpperCase(), parseInt(m[2])] : [tok.toUpperCase(), 0];
    });

  const saveEdit = async (p: Prod) => {
    const sizes = parseSizes(ev.sizes || "");
    if (!sizes.length) { toast.error("At least one size — e.g. FREE:1 or XS:0, S:2"); return; }
    const names = sizes.map(s => s[0]);
    if (new Set(names).size !== names.length) { toast.error("Duplicate size in the list"); return; }
    setBusy(true);
    try {
      const srp = toC(ev.srp), sale = toC(ev.sale), cost = toC(ev.cost);
      const now = new Date().toISOString();
      const existing = new Map(p.rows.map(r => [String(r.size).toUpperCase(), r]));
      for (const [sz, qty] of sizes) {
        const r = existing.get(sz);
        if (r) {
          await sb.update("sb_inventory", `item_code=eq.${encodeURIComponent(r.item_code)}`, {
            name: ev.name, size: sz, stock: qty, srp, selling_price: sale, unit_cost: cost,
            status: qty > 0 ? "Available" : r.status, updated_at: now,
          });
          existing.delete(sz);
        } else {
          await sb.insert("sb_inventory", {
            item_code: `${p.sku}-${sz.replace(/[^A-Z0-9]/g, "")}`, name: ev.name, sku: p.sku, size: sz,
            srp, selling_price: sale, unit_cost: cost, stock: qty,
            status: "Available", condition: "New", brand: "SoleBlessing", category: "Apparel", tab: "APPAREL", notes: p.notes || null,
          });
          await linkThumb(`${p.sku}-${sz.replace(/[^A-Z0-9]/g, "")}`, p.sku);
        }
      }
      for (const r of existing.values()) {
        await sb.update("sb_inventory", `item_code=eq.${encodeURIComponent(r.item_code)}`, { stock: 0, updated_at: now });
      }
      toast.success(`${p.sku} saved`);
      setEditing(null); load();
    } catch (e: any) { toast.error("Save failed: " + (e.message || e)); }
    finally { setBusy(false); }
  };

  const toggleLive = async (p: Prod) => {
    setBusy(true);
    try {
      if (p.live) {
        await sb.update("sb_inventory", `sku=eq.${encodeURIComponent(p.sku)}&category=eq.Apparel`, { status: "Archived", updated_at: new Date().toISOString() });
        toast.success(`${p.sku} hidden from website`);
      } else {
        for (const r of p.rows) {
          await sb.update("sb_inventory", `item_code=eq.${encodeURIComponent(r.item_code)}`, { status: (r.stock || 0) > 0 ? "Available" : "Sold", updated_at: new Date().toISOString() });
        }
        toast.success(`${p.sku} visible again`);
      }
      load();
    } catch (e: any) { toast.error("Toggle failed: " + (e.message || e)); }
    finally { setBusy(false); }
  };

  const delProduct = async (p: Prod) => {
    if (!window.confirm(`Delete ${p.sku} — ${p.name}?\nRemoves ${p.rows.length} size row(s) and its photos from the website. This cannot be undone.`)) return;
    setBusy(true);
    try {
      await sb.delete("sb_inventory", `sku=eq.${encodeURIComponent(p.sku)}&category=eq.Apparel`);
      await sb.delete("sb_product_images", `item_code=eq.${encodeURIComponent(p.sku)}`);
      toast.success(`${p.sku} deleted`);
      load();
    } catch (e: any) { toast.error("Delete failed: " + (e.message || e)); }
    finally { setBusy(false); }
  };

  const openGallery = async (sku: string) => {
    setGalSku(sku);
    try { setGal(await sb.select("sb_product_images", `select=position,url&item_code=eq.${encodeURIComponent(sku)}&order=position`)); }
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
      openGallery(galSku); load();
    } catch (e: any) { toast.error(e.message || "Upload failed"); }
    finally { setBusy(false); }
  };

  const createApparel = async () => {
    if (!add.name.trim()) { toast.error("Name required"); return; }
    const sizes = parseSizes(add.sizes);
    if (!sizes.length) { toast.error("Sizes required — e.g. FREE:1 or XS:2, S:3"); return; }
    setBusy(true);
    try {
      const all: any[] = await sb.select("sb_inventory", "select=sku&category=eq.Apparel");
      const nums = (all || []).map(r => { const m = /^AP(\d+)/i.exec((r.sku || "").replace(/\s/g, "")); return m ? parseInt(m[1]) : 0; });
      const code = "AP" + String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, "0");
      for (const [sz, qty] of sizes) {
        await sb.insert("sb_inventory", {
          item_code: `${code}-${sz.replace(/[^A-Z0-9]/g, "")}`, name: add.name.trim().toUpperCase(), sku: code, size: sz,
          srp: toC(add.srp), selling_price: toC(add.sale), unit_cost: toC(add.cost), stock: qty,
          status: "Available", condition: "New", brand: "SoleBlessing", category: "Apparel", tab: "APPAREL", notes: `Type: ${add.type}`,
        });
      }
      toast.success(`${code} created — click its 📸 thumb to add photos`);
      setShowAdd(false); setAdd({ name: "", type: "Casual", sizes: "FREE:1", srp: "", sale: "", cost: "" });
      load();
    } catch (e: any) { toast.error("Create failed: " + (e.message || e)); }
    finally { setBusy(false); }
  };

  const inp = "border border-gray-200 rounded-lg px-2.5 py-2 text-[12px] outline-none focus:border-[#C9A84C]";
  const totalPieces = prods.reduce((n, p) => n + p.qty, 0);
  return (
    <div>
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div>
          <h2 className="text-lg font-black text-[#0d2430]">Apparels Inventory 👕</h2>
          <p className="text-[11px] text-gray-400">{prods.length} products · <b className="text-green-600">{totalPieces} units</b></p>
        </div>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="🔍 Search code / name…"
          className="ml-auto border border-gray-200 rounded-lg px-3 py-2 text-[12px] outline-none focus:border-[#C9A84C] w-52" />
        <button onClick={() => setShowAdd(true)} className="bg-[#0d2430] text-white text-[11px] font-black px-4 py-2.5 rounded-full">+ Add Apparel</button>
      </div>

      <div className="space-y-2">
        {prods.map(p => {
          const ed = editing === p.sku; const off = offPct(p);
          return (
            <div key={p.sku} className="bg-white border border-gray-100 rounded-xl px-4 py-3">
              <div className="flex items-center gap-4 flex-wrap">
                {/* thumb → gallery */}
                <button onClick={() => openGallery(p.sku)} title={`Photos (${counts[p.sku] || 0})`}
                  className="w-14 h-14 rounded-lg bg-[#F7F4EF] overflow-hidden flex items-center justify-center flex-shrink-0">
                  {thumbs[p.sku] ? <img src={thumbs[p.sku]} className="w-full h-full object-cover" /> : <span className="opacity-40 text-lg">📸</span>}
                </button>
                {/* name + code */}
                <div className="min-w-[180px] flex-1">
                  {ed ? <input className={inp + " w-full font-bold"} value={ev.name} onChange={e => setEv({ ...ev, name: e.target.value })} />
                    : <div className="font-black text-[15px] text-[#0d2430]">{p.name}</div>}
                  <div className="text-[11px] text-gray-400">{p.sku} · {counts[p.sku] || 0} photos</div>
                  <span className="inline-block mt-1 bg-[#f0e9d8] text-[#8a6d25] text-[10px] font-black px-2.5 py-0.5 rounded-full">👕 {typeOf(p)}</span>
                </div>
                {/* Size/Variant + Size & Stock popover */}
                <div className="relative">
                  <div className="text-[9px] uppercase tracking-[.08em] text-gray-400 font-bold mb-1 text-center">Size/Variant</div>
                  <button onClick={() => openStock(p)}
                    className="border border-gray-200 rounded-xl px-3.5 py-2 text-[12px] font-bold text-[#0d2430] flex items-center gap-2 bg-white">
                    {p.rows.length === 1 ? `${p.rows[0].size}: ${p.rows[0].stock || 0} unit${(p.rows[0].stock||0)===1?"":"s"}` : `${p.rows.length} sizes · ${p.qty}`} <span className="text-gray-400">{openSizes === p.sku ? "▴" : "▾"}</span>
                  </button>
                  {openSizes === p.sku && (
                    <div className="absolute z-30 mt-1.5 bg-white border border-gray-200 rounded-2xl shadow-xl p-4 w-[300px]">
                      <div className="text-[12px] font-black text-[#0d2430] mb-2">{p.sku} — Size &amp; Stock</div>
                      <div className="bg-green-50/70 rounded-lg px-3 py-1.5 flex justify-between text-[10px] font-bold text-gray-500 uppercase tracking-[.06em]"><span>Size</span><span>Units</span></div>
                      <div className="max-h-48 overflow-y-auto">
                        {draft.map((d, i) => (
                          <div key={d.size} className="flex items-center justify-between gap-2 px-2 py-1.5 border-b border-gray-50">
                            <b className="text-[12px] w-16">{d.size}</b>
                            <input type="number" min="0" value={d.qty}
                              onChange={e => setDraft(x => x.map((y, j) => j === i ? { ...y, qty: e.target.value } : y))}
                              className="w-16 border border-gray-200 rounded-lg px-2 py-1.5 text-[13px] font-bold text-center outline-none focus:border-[#C9A84C]" />
                            <button onClick={() => setDraft(x => x.filter((_, j) => j !== i))} className="text-red-400 text-[13px] px-1" title="Remove size">🗑</button>
                          </div>
                        ))}
                        {draft.length === 0 && <p className="text-[11px] text-gray-400 py-2 text-center">No sizes — add below</p>}
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {["XS","S","M","L","XL","XXL","3XL","4XL","5XL","FREE SIZE"].filter(sz => !draft.some(d => d.size === sz)).map(sz => (
                          <button key={sz} onClick={() => setDraft(x => [...x, { size: sz, qty: "0" }])}
                            className="border border-gray-200 rounded-lg px-2.5 py-1 text-[10.5px] font-bold hover:border-[#C9A84C]">+ {sz}</button>
                        ))}
                      </div>
                      <div className="flex justify-between items-center mt-3 text-[11px]"><span className="text-gray-500 font-bold">Total Stock:</span><b className="text-green-600">{draft.reduce((n, d) => n + (parseInt(d.qty) || 0), 0)} unit{draft.reduce((n, d) => n + (parseInt(d.qty) || 0), 0)===1?"":"s"}</b></div>
                      <div className="flex gap-2 mt-3">
                        <button onClick={() => setOpenSizes(null)} className="flex-1 border border-gray-200 rounded-full py-2 text-[11px] font-bold text-gray-500">Close</button>
                        <button disabled={busy} onClick={() => saveStock(p)} className="flex-1 bg-[#0d2430] text-white rounded-full py-2 text-[11px] font-black">{busy ? "…" : "Save"}</button>
                      </div>
                    </div>
                  )}
                </div>
                {/* prices */}
                {ed ? <>
                  <input className={inp + " w-20 text-right"} value={ev.srp} onChange={e => setEv({ ...ev, srp: e.target.value })} placeholder="SRP" />
                  <input className={inp + " w-20 text-right"} value={ev.sale} onChange={e => setEv({ ...ev, sale: e.target.value })} placeholder="Sale" />
                  <input className={inp + " w-20 text-right"} value={ev.cost} onChange={e => setEv({ ...ev, cost: e.target.value })} placeholder="Cost" />
                </> : <>
                  <div className="text-center">
                    <div className="text-[9px] uppercase tracking-[.08em] text-gray-400 font-bold mb-1">Unit Cost</div>
                    <div className="bg-green-50 text-green-700 font-black text-[13px] tabular-nums rounded-lg px-3 py-1.5">{peso(p.cost)}</div>
                  </div>
                  <div className="text-center">
                    <div className="text-[9px] uppercase tracking-[.08em] text-gray-400 font-bold mb-1">SRP</div>
                    <div className="bg-gray-100 text-gray-500 font-bold text-[13px] tabular-nums rounded-lg px-3 py-1.5 line-through">{peso(p.srp)}</div>
                  </div>
                  <div className="text-center">
                    <div className="bg-red-600 text-white rounded-xl px-4 py-1 leading-tight">
                      <div className="text-[9px] font-bold uppercase tracking-[.06em] opacity-90">Sale Price</div>
                      <div className="text-[16px] font-black tabular-nums">{peso(p.sale)}</div>
                    </div>
                    {off > 0 && <div className="text-red-600 text-[11px] font-black mt-0.5">-{off}%</div>}
                  </div>
                </>}
                {/* stock */}
                <div className="text-center w-16">
                  <div className="text-[9px] uppercase tracking-[.08em] text-gray-400 font-bold mb-1">📦 Stock</div>
                  <div className={`text-[13px] font-black ${p.qty ? "text-green-600" : "text-red-400"}`}>{p.qty} unit{p.qty===1?"":"s"}</div>
                </div>
                {/* visibility toggle */}
                <button disabled={busy || ed} onClick={() => toggleLive(p)} title={p.live ? "Visible on website — click to hide" : "Hidden — click to show"}
                  className={`w-11 h-6 rounded-full relative transition-colors flex-shrink-0 ${p.live ? "bg-[#0d2430]" : "bg-gray-200"}`}>
                  <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${p.live ? "left-[22px]" : "left-0.5"}`} />
                </button>
                {/* actions */}
                <div className="flex gap-1.5">
                  {ed ? <>
                    <button disabled={busy} onClick={() => saveEdit(p)} className="text-[11px] font-black bg-[#C9A84C] text-white px-4 py-2 rounded-full">{busy ? "…" : "Save"}</button>
                    <button onClick={() => setEditing(null)} className="text-[11px] font-bold text-gray-400 border border-gray-200 px-3 py-2 rounded-full">Cancel</button>
                  </> : <>
                    <button onClick={() => startEdit(p)} className="text-[11px] font-bold border border-gray-200 px-4 py-2 rounded-full hover:border-[#C9A84C]">Edit</button>
                    <a href={`/inventory/${encodeURIComponent(p.rows[0]?.item_code || "")}`} target="_blank" rel="noreferrer"
                      className="text-[11px] font-bold border border-gray-200 px-4 py-2 rounded-full hover:border-[#C9A84C]">View</a>
                    <button disabled={busy} onClick={() => delProduct(p)} className="text-[11px] font-bold border border-red-200 text-red-500 px-3.5 py-2 rounded-full hover:bg-red-50">Delete</button>
                    <button onClick={() => printTags(p)} title="Print clothing tags — one QR sticker per piece, scans to the product page"
                      className="text-[11px] font-black border border-[#0d2430] bg-[#0d2430] text-white px-3.5 py-2 rounded-full hover:opacity-85">⬚ QR Tags</button>
                  </>}
                </div>
              </div>
              {ed && <p className="text-[10px] text-gray-400 mt-2 ml-[72px]">Sizes format: <b>SIZE:QTY</b>, comma-separated — e.g. <b>FREE:7</b> or <b>XS:0, S:2, M:3</b>. Type a new size to add it; alisin sa list = qty 0.</p>}
            </div>
          );
        })}
        {!loading && prods.length === 0 && <div className="bg-white border border-gray-100 rounded-xl py-10 text-center text-gray-400 text-xs">No apparel yet — click + Add Apparel</div>}
        {loading && <div className="bg-white border border-gray-100 rounded-xl py-10 text-center text-gray-400 text-xs">Loading…</div>}
      </div>

      {/* gallery modal */}
      {galSku && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setGalSku(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-lg" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-black text-[#0d2430] mb-1">Photos — {galSku}</h3>
            <p className="text-[10.5px] text-gray-400 mb-3">Up to 6 · Photo 1 = catalog thumbnail · 2+ photos = auto-sliding gallery sa product page</p>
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
              <input className="w-full border border-gray-200 rounded-lg px-3 py-2.5 outline-none focus:border-[#C9A84C]" placeholder="Product name" value={add.name} onChange={e => setAdd({ ...add, name: e.target.value })} />
              <div className="flex gap-2">
                <select className="border border-gray-200 rounded-lg px-3 py-2.5 w-1/3" value={add.type} onChange={e => setAdd({ ...add, type: e.target.value })}>
                  <option>Casual</option><option>Sports</option>
                </select>
                <input className="border border-gray-200 rounded-lg px-3 py-2.5 flex-1 font-mono" placeholder="Sizes — FREE:7 or XS:2, S:3" value={add.sizes} onChange={e => setAdd({ ...add, sizes: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <input className="border border-gray-200 rounded-lg px-3 py-2.5 w-1/3" placeholder="SRP ₱" value={add.srp} onChange={e => setAdd({ ...add, srp: e.target.value })} />
                <input className="border border-gray-200 rounded-lg px-3 py-2.5 w-1/3" placeholder="Sale ₱" value={add.sale} onChange={e => setAdd({ ...add, sale: e.target.value })} />
                <input className="border border-gray-200 rounded-lg px-3 py-2.5 w-1/3" placeholder="Unit cost ₱" value={add.cost} onChange={e => setAdd({ ...add, cost: e.target.value })} />
              </div>
              <button disabled={busy} onClick={createApparel} className="w-full bg-[#C9A84C] text-white font-black py-3 rounded-full">{busy ? "Creating…" : "Create product"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
