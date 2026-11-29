// Scan Station — scan-to-sell, scan-to-pack, scan-to-ship + QR sticker printing.
// Every action goes through /api/admin op:"fulfill" (validated + logged server-side).
// The pair's QR sticker (https://soleblessingofficial.com/inventory/<CODE>) is the
// scan key: one QR = one exact pair. Box barcodes are per model+size, so they only
// narrow a lookup down to candidates.
import { useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import { toast } from "sonner";
import { adminCred } from "@/lib/supabaseAdmin";
import { Camera, CameraOff, Check, X, Printer, Package, Truck, ShoppingBag, QrCode, LayoutGrid, RefreshCw } from "lucide-react";

type Tab = "sell" | "pack" | "ship" | "qr" | "board";
const peso = (c: number) => "₱" + Math.round((c || 0) / 100).toLocaleString("en-PH");
const norm = (s: string) => String(s || "").toUpperCase().replace(/\s+/g, "");
const codeOf = (raw: string) => { const m = String(raw || "").match(/\/inventory\/([^/?#\s]+)/i); return norm(m ? decodeURIComponent(m[1]) : raw); };
const isOurQR = (raw: string) => /\/inventory\//i.test(raw) || /^[A-Z]{1,4}\d{2,6}$/i.test(String(raw).trim()) || /^\d{3,5}$/.test(String(raw).trim());
const itemCodes = (o: any) => (o?.items || []).map((i: any) => norm(i?.id)).filter((c: string) => c && c !== "PO");
const isCod = (o: any) => /\bcod\b|cash on delivery/i.test(String(o?.payment_method || ""));
const COURIERS = ["LBC", "J&T", "Lalamove", "Grab", "Flash", "Ninja Van", "Other"];

async function fulfill(action: string, extra: Record<string, any> = {}) {
  const r = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...adminCred(), op: "fulfill", action, ...extra }) });
  const out = await r.json().catch(() => ({} as any));
  if (!r.ok) throw new Error(out.error || `failed (${r.status})`);
  return out;
}

// ── camera: native BarcodeDetector (QR + 1D) where available, jsQR fallback (QR only, iPhone)
function ScanCam({ onCode, label }: { onCode: (raw: string) => void; label: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  const [err, setErr] = useState("");
  const last = useRef<{ v: string; t: number }>({ v: "", t: 0 });
  const cb = useRef(onCode); cb.current = onCode;
  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null, timer: any = null, stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (stop) { stream.getTracks().forEach(t => t.stop()); return; }
        const v = video.current!; v.srcObject = stream; await v.play().catch(() => {});
        const BD = (window as any).BarcodeDetector;
        let det: any = null;
        if (BD) { try { det = new BD({ formats: ["qr_code", "code_128", "code_39", "ean_13", "upc_a"] }); } catch { det = null; } }
        const tick = async () => {
          if (stop) return;
          try {
            if (v.readyState >= 2) {
              let raw = "";
              if (det) { const r = await det.detect(v); raw = r?.[0]?.rawValue || ""; }
              else {
                const c = canvas.current!; const w = 640, h = Math.round(640 * (v.videoHeight / v.videoWidth || 0.5625));
                c.width = w; c.height = h; const ctx = c.getContext("2d", { willReadFrequently: true } as any) as CanvasRenderingContext2D;
                ctx.drawImage(v, 0, 0, w, h); const q = jsQR(ctx.getImageData(0, 0, w, h).data, w, h); raw = q?.data || "";
              }
              const now = Date.now();
              if (raw && !(raw === last.current.v && now - last.current.t < 2500)) {
                last.current = { v: raw, t: now };
                try { navigator.vibrate?.(60); } catch { /* optional */ }
                cb.current(raw);
              }
            }
          } catch { /* keep scanning */ }
          timer = setTimeout(tick, 220);
        };
        tick();
      } catch (e: any) { setErr(e?.name === "NotAllowedError" ? "Camera blocked — allow camera for this site" : "Camera unavailable"); setOn(false); }
    })();
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); };
  }, [on]);
  return (
    <div className="rounded-2xl overflow-hidden bg-black relative">
      {on ? (
        <div className="relative h-56">
          <video ref={video} playsInline muted className="w-full h-56 object-cover" />
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-40 h-40 border-[3px] border-[#C9A84C] rounded-xl" />
          </div>
          <button onClick={() => setOn(false)} className="absolute top-2 right-2 bg-black/60 text-white rounded-lg px-3 py-2 text-xs font-bold flex items-center gap-1"><CameraOff className="h-3.5 w-3.5" /> Stop</button>
        </div>
      ) : (
        <button onClick={() => { setErr(""); setOn(true); }} className="w-full h-28 flex flex-col items-center justify-center gap-1.5 text-white">
          <Camera className="h-6 w-6 text-[#C9A84C]" />
          <span className="text-sm font-bold">Tap to scan</span>
          <span className="text-[11px] text-white/60">{err || label}</span>
        </button>
      )}
      <canvas ref={canvas} className="hidden" />
    </div>
  );
}

function CodeInput({ onCode, placeholder }: { onCode: (v: string) => void; placeholder: string }) {
  const [v, setV] = useState("");
  return (
    <form onSubmit={e => { e.preventDefault(); if (v.trim()) { onCode(v.trim()); setV(""); } }} className="flex gap-2">
      <input value={v} onChange={e => setV(e.target.value)} placeholder={placeholder} autoCapitalize="characters"
        className="flex-1 h-11 rounded-xl border border-gray-200 px-3 text-sm font-mono uppercase outline-none focus:border-[#C9A84C]" />
      <button className="h-11 px-4 rounded-xl bg-[#050f12] text-white text-sm font-bold">Enter</button>
    </form>
  );
}

const Banner = ({ kind, children }: { kind: "ok" | "err" | "warn"; children: any }) => (
  <div className={`rounded-xl px-3 py-2.5 text-[13px] font-semibold flex items-start gap-2 ${kind === "ok" ? "bg-green-50 text-green-800 border border-green-200" : kind === "err" ? "bg-red-50 text-red-700 border border-red-200" : "bg-amber-50 text-amber-800 border border-amber-200"}`}>
    {kind === "ok" ? <Check className="h-4 w-4 mt-0.5 flex-shrink-0" /> : <X className="h-4 w-4 mt-0.5 flex-shrink-0" />}<span>{children}</span>
  </div>
);

export default function ScanStation({ isStaff, canManage, inventory, orders, onSell }: {
  isStaff: boolean; canManage: boolean; inventory: any[]; orders: any[];
  onSell: (pairs: any[], done: (orderNo?: string) => void) => void;
}) {
  const [tab, setTab] = useState<Tab>("sell");
  const photo = useMemo(() => { const m: Record<string, string> = {}; (inventory || []).forEach((p: any) => { if (p.itemCode && p.imageUrl) m[norm(p.itemCode)] = p.imageUrl; }); return m; }, [inventory]);
  const TABS: { id: Tab; label: string; icon: any }[] = [
    { id: "sell", label: "Sell", icon: ShoppingBag }, { id: "pack", label: "Pack", icon: Package }, { id: "ship", label: "Ship", icon: Truck },
    { id: "qr", label: "QR stickers", icon: QrCode }, ...(canManage ? [{ id: "board" as Tab, label: "Board", icon: LayoutGrid }] : []),
  ];
  return (
    <div className="max-w-xl mx-auto space-y-3">
      <div className="flex gap-1.5 overflow-x-auto">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex-1 min-w-[70px] h-11 rounded-xl text-[13px] font-bold flex items-center justify-center gap-1.5 ${tab === t.id ? "bg-[#C9A84C] text-[#050f12]" : "bg-white border border-gray-200 text-gray-600"}`}>
            <t.icon className="h-4 w-4" />{t.label}
          </button>
        ))}
      </div>
      {tab === "sell" && <SellTab photo={photo} onSell={onSell} />}
      {tab === "pack" && <PackTab photo={photo} />}
      {tab === "ship" && <ShipTab canManage={canManage} />}
      {tab === "qr" && <QrTab />}
      {tab === "board" && canManage && <BoardTab orders={orders} />}
      {isStaff && <p className="text-[11px] text-gray-400 text-center pt-2">Every scan is saved with your staff ID and the time.</p>}
    </div>
  );
}

// ── SELL ────────────────────────────────────────────────────────────────────
function SellTab({ photo, onSell }: { photo: Record<string, string>; onSell: (p: any[], done: (n?: string) => void) => void }) {
  const [cart, setCart] = useState<any[]>([]);
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const [cands, setCands] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const add = (pair: any, openOrders: any[]) => {
    const code = norm(pair.item_code);
    if (cart.find(p => norm(p.item_code) === code)) { setMsg({ kind: "warn", text: `${code} is already in this order` }); return; }
    if (pair.status !== "Available") { setMsg({ kind: "err", text: `${code} is ${pair.status}${openOrders?.[0] ? ` — in order ${openOrders[0].order_number}` : ""}. Can't sell it.` }); return; }
    if (openOrders?.length) { setMsg({ kind: "err", text: `${code} is already in order ${openOrders[0].order_number}` }); return; }
    if (!(pair.selling_price || pair.srp)) { setMsg({ kind: "err", text: `${code} has no price yet — set it in Latest Inventory first` }); return; }
    setCart(c => [...c, pair]); setCands([]);
    setMsg({ kind: "ok", text: `${code} found · Available · added to this order` });
  };
  const scan = async (raw: string) => {
    setBusy(true); setMsg(null);
    try {
      const out = await fulfill("lookup", { code: raw });
      if (out.found) add(out.pair, out.open_orders);
      else if (out.candidates?.length) { setCands(out.candidates); setMsg({ kind: "warn", text: "That's a box barcode — several pairs share it. Pick the exact pair:" }); }
      else setMsg({ kind: "err", text: `${out.code} not found in Latest Inventory` });
    } catch (e: any) { setMsg({ kind: "err", text: e.message }); }
    finally { setBusy(false); }
  };
  const total = cart.reduce((s, p) => s + (p.selling_price || p.srp || 0), 0);
  return (
    <div className="space-y-3">
      <ScanCam onCode={scan} label="Point at the pair's QR sticker" />
      <CodeInput onCode={scan} placeholder="or type item code (e.g. AB3096)" />
      {busy && <p className="text-xs text-gray-400">Looking up…</p>}
      {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}
      {cands.map(c => (
        <button key={c.item_code} onClick={() => add(c, [])} className="w-full text-left bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm">
          <b className="font-mono">{c.item_code}</b> · {c.name} · {c.size}
        </button>
      ))}
      {cart.map(p => (
        <div key={p.item_code} className="bg-white border border-gray-200 rounded-2xl p-3 flex gap-3">
          <div className="w-16 h-16 rounded-xl bg-gray-100 overflow-hidden flex-shrink-0">{photo[norm(p.item_code)] && <img src={photo[norm(p.item_code)]} alt="" className="w-full h-full object-cover" />}</div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-sm truncate">{p.name}</div>
            <div className="text-[11.5px] text-gray-500 font-mono">{p.item_code} · {p.sku || "—"} · {p.size || "—"}</div>
            <div className="flex items-baseline gap-2"><span className="font-black text-[#0d2430]">{peso(p.selling_price || p.srp)}</span>
              {p.srp > 0 && p.selling_price > 0 && p.srp > p.selling_price && <span className="text-[11px] text-gray-400 line-through">SRP {peso(p.srp)}</span>}</div>
            {p.condition && <div className="text-[10.5px] font-bold text-amber-700">Admin only · Condition: {p.condition}</div>}
          </div>
          <button aria-label="Remove" onClick={() => setCart(c => c.filter(x => x.item_code !== p.item_code))} className="text-gray-400 self-start"><X className="h-4 w-4" /></button>
        </div>
      ))}
      {cart.length > 0 && (
        <div className="sticky bottom-2 bg-[#050f12] rounded-2xl p-3 flex items-center gap-3">
          <div className="flex-1 text-white"><div className="text-[11px] text-white/60">{cart.length} pair{cart.length > 1 ? "s" : ""} · Total</div><div className="font-black text-lg">{peso(total)}</div></div>
          <button onClick={() => onSell(cart, (no) => { if (no) { fulfill("sell_log", { order_number: no, codes: cart.map(p => p.item_code) }).catch(() => {}); setCart([]); setMsg({ kind: "ok", text: `Order ${no} created` }); } })}
            className="h-12 px-5 rounded-xl bg-[#C9A84C] text-[#050f12] font-black text-sm">Create Order</button>
        </div>
      )}
    </div>
  );
}

// ── PACK ────────────────────────────────────────────────────────────────────
function PackTab({ photo }: { photo: Record<string, string> }) {
  const [queue, setQueue] = useState<any[]>([]);
  const [active, setActive] = useState<any>(null);
  const [scanned, setScanned] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => fulfill("queue").then(o => setQueue(o.to_pack || [])).catch(e => toast.error(e.message));
  useEffect(() => { load(); }, []);
  const pick = (o: any) => { setActive(o); setScanned([]); setMsg(null); };
  const scan = async (raw: string) => {
    setMsg(null);
    try {
      const out = await fulfill("pack_scan", { order_number: active?.order_number || "", code: raw });
      if (!out.ok) { setMsg({ kind: "err", text: out.reason }); return; }
      if (!active || active.order_number !== out.order.order_number) { setActive(out.order); setScanned([out.code]); }
      else setScanned(s => s.includes(out.code) ? s : [...s, out.code]);
      setMsg({ kind: "ok", text: `${out.code} matched ${out.order.order_number}` });
    } catch (e: any) { setMsg({ kind: "err", text: e.message }); }
  };
  const codes = itemCodes(active);
  const done = codes.length > 0 && codes.every((c: string) => scanned.includes(c));
  const markPacked = async () => {
    setBusy(true);
    try { await fulfill("pack", { order_number: active.order_number, codes: scanned }); toast.success(`${active.order_number} packed`); setActive(null); setScanned([]); setMsg(null); load(); }
    catch (e: any) { setMsg({ kind: "err", text: e.message }); }
    finally { setBusy(false); }
  };
  const unpaid = active && active.payment_status !== "paid" && active.status !== "paid" && !isCod(active);
  return (
    <div className="space-y-3">
      {active && (
        <div className="bg-white border-2 border-[#C9A84C] rounded-2xl p-3 space-y-2">
          <div className="flex justify-between items-start gap-2">
            <div><div className="font-black text-sm font-mono">{active.order_number}</div>
              <div className="text-[12px] text-gray-500">{active.customer_name || active.facebook_name || "—"} · {active.payment_method || "—"} · {codes.length} pair{codes.length > 1 ? "s" : ""}</div></div>
            <div className="text-[12px] font-black text-[#8a6d25] whitespace-nowrap">{scanned.filter(c => codes.includes(c)).length} / {codes.length} scanned</div>
          </div>
          {unpaid && <Banner kind="warn">Not marked paid yet — check payment before packing.</Banner>}
          <div className="h-1.5 rounded bg-gray-100"><div className="h-1.5 rounded bg-[#C9A84C]" style={{ width: `${codes.length ? (100 * scanned.filter(c => codes.includes(c)).length / codes.length) : 0}%` }} /></div>
          {(active.items || []).filter((i: any) => norm(i.id) && norm(i.id) !== "PO").map((i: any) => {
            const ok = scanned.includes(norm(i.id));
            return (
              <div key={i.id} className={`flex items-center gap-2.5 rounded-xl p-2 ${ok ? "bg-green-50" : "bg-gray-50"}`}>
                <div className="w-10 h-10 rounded-lg bg-gray-200 overflow-hidden flex-shrink-0">{photo[norm(i.id)] && <img src={photo[norm(i.id)]} alt="" className="w-full h-full object-cover" />}</div>
                <div className="flex-1 min-w-0 text-[12.5px]"><b className="font-mono">{norm(i.id)}</b> · <span className="truncate">{i.name}</span>{i.size ? ` · ${i.size}` : ""}</div>
                {ok ? <Check className="h-4 w-4 text-green-600" /> : <span className="w-4 h-4 rounded-full border-2 border-gray-300" />}
              </div>
            );
          })}
        </div>
      )}
      <ScanCam onCode={scan} label={active ? "Scan each pair of this order" : "Scan any pair — its order opens"} />
      <CodeInput onCode={scan} placeholder="or type item code" />
      {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}
      {active && (
        <button disabled={!done || busy} onClick={markPacked}
          className={`w-full h-12 rounded-xl font-black text-sm ${done ? "bg-[#C9A84C] text-[#050f12]" : "bg-gray-200 text-gray-500"}`}>
          {done ? (busy ? "Saving…" : "Mark Packed") : `Mark Packed — scan ${codes.length - scanned.filter(c => codes.includes(c)).length} more pair(s)`}
        </button>
      )}
      <div className="flex justify-between items-center pt-1">
        <div className="text-[11px] font-bold text-gray-500 tracking-wide">TO PACK · {queue.length} (paid, or COD)</div>
        <button onClick={load} className="text-[11px] text-gray-500 flex items-center gap-1"><RefreshCw className="h-3 w-3" /> Refresh</button>
      </div>
      {queue.map(o => (
        <button key={o.order_number} onClick={() => pick(o)} className={`w-full text-left bg-white border rounded-xl px-3 py-2.5 text-[13px] flex justify-between gap-2 ${active?.order_number === o.order_number ? "border-[#C9A84C]" : "border-gray-200"}`}>
          <span><b className="font-mono">{o.order_number}</b> · {itemCodes(o).length} pair{itemCodes(o).length > 1 ? "s" : ""} · {o.customer_name || o.facebook_name || ""}</span>
          <span className="text-gray-400 whitespace-nowrap">{o.status === "paid" ? "Paid" : "COD"}</span>
        </button>
      ))}
      {!queue.length && <p className="text-xs text-gray-400">Nothing waiting to be packed.</p>}
    </div>
  );
}

// ── SHIP ────────────────────────────────────────────────────────────────────
function ShipTab({ canManage }: { canManage: boolean }) {
  const [queue, setQueue] = useState<any[]>([]);
  const [active, setActive] = useState<any>(null);
  const [courier, setCourier] = useState("LBC");
  const [tracking, setTracking] = useState("");
  const [receiptUrl, setReceiptUrl] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => fulfill("queue").then(o => setQueue(o.to_ship || [])).catch(e => toast.error(e.message));
  useEffect(() => { load(); }, []);
  const pick = (o: any) => { setActive(o); setCourier(o.courier || "LBC"); setTracking(o.tracking_reference || ""); setReceiptUrl(""); setMsg(null); };
  const scan = async (raw: string) => {
    setMsg(null);
    if (isOurQR(raw)) {
      try {
        const out = await fulfill("lookup", { code: raw });
        const o = (out.open_orders || []).find((x: any) => x.status === "processing");
        if (o) { pick(o); setMsg({ kind: "ok", text: `${codeOf(raw)} → ${o.order_number}` }); return; }
        if (out.found) { setMsg({ kind: "err", text: `${codeOf(raw)} isn't in a packed order${out.open_orders?.[0] ? ` (${out.open_orders[0].order_number} is ${out.open_orders[0].status})` : ""}` }); return; }
      } catch (e: any) { setMsg({ kind: "err", text: e.message }); return; }
    }
    if (!active) { setMsg({ kind: "warn", text: "Pick the order first (scan one of its pairs), then scan the tracking barcode" }); return; }
    setTracking(String(raw).trim().toUpperCase()); setMsg({ kind: "ok", text: "Tracking number read" });
  };
  const receipt = async (file: File) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast.error("JPEG/PNG/WebP only"); return; }
    setBusy(true);
    try {
      const b64: string = await new Promise((ok, err) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = () => err(new Error("read failed")); r.readAsDataURL(file); });
      const r = await fetch("/api/parse-shipping-receipt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...adminCred(), fileBase64: b64, mimeType: file.type }) });
      const out = await r.json().catch(() => ({} as any));
      if (!r.ok) throw new Error(out.error || "Receipt reader unavailable — scan or type the tracking number");
      if (out.courier) setCourier(out.courier); if (out.tracking) setTracking(out.tracking); if (out.receipt_url) setReceiptUrl(out.receipt_url);
      setMsg(out.tracking ? { kind: "ok", text: "Receipt read — check the tracking number" } : { kind: "warn", text: "No tracking number found — type it in" });
    } catch (e: any) { setMsg({ kind: "warn", text: e.message }); }
    finally { setBusy(false); }
  };
  const ship = async () => {
    setBusy(true);
    try {
      const out = await fulfill("ship", { order_number: active.order_number, courier, tracking, receipt_url: receiptUrl });
      toast.success(`${active.order_number} shipped`);
      setMsg({ kind: "ok", text: `${active.order_number} shipped · ${courier} ${tracking}${out.email?.sent ? ` · emailed ${out.email.to}` : out.email?.reason ? ` · email not sent (${out.email.reason})` : ""}` });
      setActive(null); setTracking(""); setReceiptUrl(""); load();
    } catch (e: any) { setMsg({ kind: "err", text: e.message }); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      {active && (
        <div className="bg-white border border-gray-200 rounded-2xl p-3 space-y-1">
          <div className="flex justify-between items-center"><b className="font-mono text-sm">{active.order_number}</b><span className="text-[10.5px] font-black px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">PACKED</span></div>
          <div className="text-[12.5px] text-gray-600">{active.customer_name || active.facebook_name || "—"}{active.city ? ` · ${active.city}` : ""}{active.region ? `, ${active.region}` : ""}</div>
          <div className="text-[11.5px] text-gray-400">{itemCodes(active).join(", ")} · packed by {active.packed_by || "—"}</div>
        </div>
      )}
      <ScanCam onCode={scan} label={active ? "Scan the tracking barcode" : "Scan a pair's QR to open its order"} />
      <CodeInput onCode={scan} placeholder={active ? "or type tracking / item code" : "or type item code"} />
      {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}
      {active && (
        <div className="space-y-2">
          <label className="block text-[12px] text-gray-500">Courier
            <select value={courier} onChange={e => setCourier(e.target.value)} className="mt-1 block w-full h-11 rounded-xl border border-gray-200 px-3 text-sm">
              {Array.from(new Set([courier, ...COURIERS])).map(c => <option key={c}>{c}</option>)}
            </select></label>
          <label className="block text-[12px] text-gray-500">Tracking number
            <input value={tracking} onChange={e => setTracking(e.target.value.toUpperCase())} className="mt-1 block w-full h-11 rounded-xl border border-gray-200 px-3 text-sm font-mono" /></label>
          <label className="flex items-center justify-center gap-2 h-11 rounded-xl border-2 border-dashed border-[#C9A84C] text-[#8a6d25] text-sm font-bold cursor-pointer">
            <Camera className="h-4 w-4" /> {receiptUrl ? "Receipt photo saved ✓" : "Snap LBC receipt (optional)"}
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) receipt(f); e.target.value = ""; }} />
          </label>
          <button disabled={busy || tracking.trim().length < 6} onClick={ship}
            className={`w-full h-12 rounded-xl font-black text-sm ${tracking.trim().length >= 6 ? "bg-[#C9A84C] text-[#050f12]" : "bg-gray-200 text-gray-500"}`}>{busy ? "Saving…" : "Mark Shipped"}</button>
        </div>
      )}
      <div className="flex justify-between items-center pt-1">
        <div className="text-[11px] font-bold text-gray-500 tracking-wide">PACKED · WAITING FOR TRACKING · {queue.length}</div>
        <button onClick={load} className="text-[11px] text-gray-500 flex items-center gap-1"><RefreshCw className="h-3 w-3" /> Refresh</button>
      </div>
      {queue.map(o => (
        <button key={o.order_number} onClick={() => pick(o)} className={`w-full text-left bg-white border rounded-xl px-3 py-2.5 text-[13px] flex justify-between ${active?.order_number === o.order_number ? "border-[#C9A84C]" : "border-gray-200"}`}>
          <span><b className="font-mono">{o.order_number}</b> · {o.customer_name || o.facebook_name || ""}</span><span className="text-gray-400">{o.packed_by || ""}</span>
        </button>
      ))}
      {!queue.length && <p className="text-xs text-gray-400">No packed orders waiting.{canManage ? " (Orders tab can still ship without scanning.)" : ""}</p>}
    </div>
  );
}

// ── QR STICKERS ─────────────────────────────────────────────────────────────
const qrImg = (code: string) => `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=4&data=${encodeURIComponent("https://soleblessingofficial.com/inventory/" + code)}`;
const esc = (s: any) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as any)[c]);
function QrTab() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [n, setN] = useState(40);
  const [printed, setPrinted] = useState<string[]>([]);
  const load = () => fulfill("qr_pending").then(o => setRows(o.rows || [])).catch(e => toast.error(e.message));
  useEffect(() => { load(); }, []);
  const batch = (rows || []).slice(0, n);
  const print = () => {
    if (!batch.length) return;
    const w = window.open("", "_blank"); if (!w) { toast.error("Allow pop-ups to print stickers"); return; }
    w.document.write(`<!doctype html><html><head><title>SoleBlessing QR stickers</title><style>
      @page{size:A4;margin:8mm}body{margin:0;font-family:Arial,sans-serif}
      .g{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm}
      .s{border:1px dashed #bbb;border-radius:2mm;padding:2mm;text-align:center;break-inside:avoid}
      .s img{width:30mm;height:30mm}.c{font:700 12pt monospace}.m{font-size:7pt;color:#333;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    </style></head><body><div class="g">${batch.map(r => `<div class="s"><img src="${qrImg(r.item_code)}"><div class="c">${esc(r.item_code)}</div><div class="m">${esc(r.name)}</div><div class="m">${esc(r.size)}</div></div>`).join("")}</div>
    <script>window.onload=()=>setTimeout(()=>window.print(),600)<\/script></body></html>`);
    w.document.close();
    setPrinted(batch.map(r => r.item_code));
  };
  const mark = async () => {
    try { const out = await fulfill("qr_mark", { codes: printed }); toast.success(`${out.marked} pairs marked as stickered`); setPrinted([]); load(); }
    catch (e: any) { toast.error(e.message); }
  };
  return (
    <div className="space-y-3">
      <div className="bg-white border border-gray-200 rounded-2xl p-4">
        <div className="text-2xl font-black text-[#0d2430]">{rows ? rows.length : "…"}</div>
        <div className="text-[12.5px] text-gray-500">Available pairs without a QR sticker on record</div>
      </div>
      <div className="flex gap-2 items-center">
        <label className="text-[12px] text-gray-500">Per sheet
          <select value={n} onChange={e => setN(+e.target.value)} className="ml-2 h-10 rounded-lg border border-gray-200 px-2 text-sm">{[24, 40, 60, 100].map(x => <option key={x} value={x}>{x}</option>)}</select></label>
        <button disabled={!batch.length} onClick={print} className="flex-1 h-11 rounded-xl bg-[#050f12] text-white text-sm font-bold flex items-center justify-center gap-2"><Printer className="h-4 w-4" /> Print {batch.length} stickers</button>
      </div>
      {printed.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2">
          <div className="text-[13px] font-semibold text-amber-800">Printed {printed.length}? Stick them on the boxes, then confirm so they leave this list.</div>
          <button onClick={mark} className="w-full h-11 rounded-xl bg-[#C9A84C] text-[#050f12] font-black text-sm">Yes — mark {printed.length} as stickered</button>
        </div>
      )}
      <div className="bg-white border border-gray-200 rounded-2xl divide-y divide-gray-100 max-h-80 overflow-y-auto">
        {batch.map(r => <div key={r.item_code} className="px-3 py-2 text-[12.5px]"><b className="font-mono">{r.item_code}</b> · {r.name} · {r.size}</div>)}
      </div>
    </div>
  );
}

// ── BOARD (owner / manager) ──────────────────────────────────────────────────
const ACT: Record<string, string> = { scan_sell: "Sell", pack_scan: "Pack scan", packed: "Packed", shipped: "Shipped" };
function BoardTab({ orders }: { orders: any[] }) {
  const [log, setLog] = useState<any[]>([]);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  useEffect(() => { fulfill("scan_log").then(o => { setLog(o.rows || []); setCounts(o.counts || null); }).catch(() => {}); }, []);
  const cols = [["pending", "Pending"], ["paid", "Paid · to pack"], ["processing", "Packed"], ["shipped", "Shipped"], ["delivered", "Delivered"]];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-5 gap-1.5">
        {cols.map(([k, l]) => <div key={k} className="bg-white border border-gray-200 rounded-xl p-2 text-center">
          <div className="text-lg font-black text-[#0d2430]">{counts ? (counts[k] || 0) : (orders || []).filter(o => o.status === k).length}</div>
          <div className="text-[10px] text-gray-500 leading-tight">{l}</div></div>)}
      </div>
      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 font-bold text-sm border-b border-gray-100">Scan log · last 48h</div>
        <div className="overflow-x-auto"><table className="w-full text-[12px] min-w-[460px]">
          <thead><tr className="text-gray-400 text-left"><th className="px-3 py-1.5">Time</th><th>Who</th><th>Action</th><th>Order</th><th>Result</th></tr></thead>
          <tbody>{log.map((r, i) => {
            const v = r.new_value || {}; const bad = r.action === "pack_scan" && v.ok === false;
            return <tr key={i} className="border-t border-gray-100">
              <td className="px-3 py-1.5 whitespace-nowrap">{new Date(r.created_at).toLocaleString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit", month: "short", day: "numeric" })}</td>
              <td className="font-bold">{r.actor}</td><td>{ACT[r.action] || r.action}</td><td className="font-mono">{r.order_number}</td>
              <td className={bad ? "text-red-600 font-semibold" : "text-gray-600"}>{r.action === "pack_scan" ? `${v.code || ""} ${v.ok ? "✓" : "✗ " + (v.reason || "not in order")}` : r.action === "shipped" ? `${v.courier || ""} ${v.tracking || ""}` : (v.codes || []).join(", ")}</td>
            </tr>;
          })}{!log.length && <tr><td colSpan={5} className="px-3 py-3 text-gray-400">No scans yet.</td></tr>}</tbody>
        </table></div>
      </div>
    </div>
  );
}
