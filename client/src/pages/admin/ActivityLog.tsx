// Activity Log — system-wide audit feed (owner/manager reference).
// READ-ONLY: it only reads sb_order_log (already the per-order audit trail),
// across all orders, newest first, with filters + an "Errors only" view so a
// failed email or broken step is easy to spot. No writes, no schema changes.
import { useEffect, useMemo, useState } from "react";
import { sbAdmin as sb } from "@/lib/supabaseAdmin";
import { History, RefreshCw, AlertTriangle, Search } from "lucide-react";

type Row = {
  id: string; order_number: string; action: string;
  old_value: any; new_value: any; actor: string | null; created_at: string;
};
type Cat = "order" | "payment" | "shipping" | "invoice" | "email" | "other";
type Kind = "ok" | "fail" | "normal";

const peso = (c: any) => "₱" + Math.round((Number(c) || 0) / 100).toLocaleString("en-PH");
const srcLabel = (s: any) =>
  s === "sheet_import" ? "FB Form" : s === "manual" ? "Manual" : s === "walkin" ? "Walk-in" : s === "order_form" ? "Order Form" : "Website";
const maskEmail = (e: any) => {
  const s = String(e || ""); const at = s.indexOf("@");
  if (at < 1) return s || "";
  return s.slice(0, 2) + "••••" + s.slice(at);
};

function describe(l: Row): { icon: string; title: string; sub: string; cat: Cat; kind: Kind } {
  const nv = l.new_value || {}, ov = l.old_value || {}, a = l.action;
  const emailSub = () => [[nv.courier, nv.tracking].filter(Boolean).join(" "), maskEmail(nv.to)].filter(Boolean).join(" · ");
  switch (a) {
    case "create": return { icon: "🛒", title: "Order placed", sub: `${srcLabel(nv.source)} · ${peso(nv.total)}`, cat: "order", kind: "normal" };
    case "payment_proof_submitted": return { icon: "📤", title: "Payment proof submitted", sub: nv.reference ? `ref ${nv.reference}` : "", cat: "payment", kind: "normal" };
    case "duplicate_checkout_blocked": return { icon: "🚫", title: "Duplicate checkout blocked", sub: "", cat: "order", kind: "normal" };
    case "payment_recorded": return { icon: "💵", title: "Manual payment recorded", sub: peso(nv.amount), cat: "payment", kind: "normal" };
    case "payment_entry_verified": return { icon: "✅", title: "Payment verified", sub: peso(nv.amount), cat: "payment", kind: "ok" };
    case "payment_entry_rejected": return { icon: "⚠️", title: "Payment entry rejected", sub: peso(nv.amount), cat: "payment", kind: "normal" };
    case "payment_entry_deleted": return { icon: "🗑️", title: "Payment entry removed", sub: "", cat: "payment", kind: "normal" };
    case "invoice_generated": return { icon: "🧾", title: "Invoice generated", sub: "", cat: "invoice", kind: "normal" };
    case "invoice_sent": return { icon: "📧", title: "Invoice emailed to customer ✓", sub: "", cat: "invoice", kind: "ok" };
    case "invoice_link_issued": return { icon: "🔗", title: "Invoice link issued", sub: "", cat: "invoice", kind: "normal" };
    case "invoice_link_extended": return { icon: "🔗", title: "Invoice link extended", sub: "", cat: "invoice", kind: "normal" };
    case "invoice_link_revoked": return { icon: "🔗", title: "Invoice link revoked", sub: "", cat: "invoice", kind: "normal" };
    case "delete": return { icon: "🗑️", title: "Order deleted", sub: "", cat: "order", kind: "normal" };
    // email send events (added to the email flow)
    case "shipping_email_sent": return { icon: "📧", title: "Shipping email sent to customer ✓", sub: emailSub(), cat: "email", kind: "ok" };
    case "invoice_email_sent": return { icon: "📧", title: "Invoice email sent ✓", sub: emailSub(), cat: "email", kind: "ok" };
    case "payment_email_sent": return { icon: "📧", title: "Payment-confirmed email sent ✓", sub: emailSub(), cat: "email", kind: "ok" };
    case "confirmation_email_sent": return { icon: "📧", title: "Order confirmation email sent ✓", sub: emailSub(), cat: "email", kind: "ok" };
    case "email_failed": return { icon: "📧", title: `Email FAILED${nv.type ? ` (${nv.type})` : ""}`, sub: nv.error || "send failed", cat: "email", kind: "fail" };
    case "update": {
      const bits: string[] = [];
      if ("status" in nv) bits.push(`status ${ov.status ?? "?"} → ${nv.status}`);
      if ("payment_status" in nv) bits.push(`payment ${ov.payment_status ?? "?"} → ${nv.payment_status}`);
      if ("tracking_reference" in nv && nv.tracking_reference) bits.push(`tracking ${nv.tracking_reference}`);
      if ("courier" in nv && nv.courier) bits.push(String(nv.courier));
      const shipping = ("status" in nv && nv.status === "shipped") || "tracking_reference" in nv || "courier" in nv;
      return { icon: shipping ? "🚚" : "✏️", title: bits.length ? bits.join(" · ") : "Details edited", sub: "", cat: shipping ? "shipping" : "order", kind: "normal" };
    }
    default: return { icon: "•", title: a, sub: "", cat: "other", kind: "normal" };
  }
}

const FILTERS: { id: string; label: string }[] = [
  { id: "all", label: "All" }, { id: "email", label: "Emails" }, { id: "payment", label: "Payments" },
  { id: "shipping", label: "Shipping" }, { id: "invoice", label: "Invoices" }, { id: "errors", label: "⚠ Errors only" },
];

export default function ActivityLog({ onOpenOrder }: { onOpenOrder: (orderNumber: string) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");

  const load = async () => {
    setLoading(true); setErr("");
    try { setRows(await sb.select("sb_order_log", "order=created_at.desc&limit=400")); }
    catch (e: any) { setErr(e?.message || "Could not load the activity log."); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const items = useMemo(() => rows.map(l => ({ ...l, d: describe(l) })), [rows]);

  // today's health counts (Asia/Manila)
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const isToday = (iso: string) => { try { return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }) === today; } catch { return false; } };
  const health = useMemo(() => {
    let events = 0, sent = 0, failed = 0, shipped = 0;
    for (const it of items) {
      if (!isToday(it.created_at)) continue;
      events++;
      if (it.d.cat === "email" && it.d.kind === "ok") sent++;
      if (it.d.kind === "fail") failed++;
      if (it.action === "update" && (it.new_value || {}).status === "shipped") shipped++;
    }
    return { events, sent, failed, shipped };
  }, [items]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter(it => {
      if (filter === "errors" && it.d.kind !== "fail") return false;
      if (filter !== "all" && filter !== "errors" && it.d.cat !== filter) return false;
      if (needle) {
        const hay = `${it.order_number} ${it.d.title} ${it.d.sub} ${it.actor || ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [items, filter, q]);

  // group by Manila day
  const groups = useMemo(() => {
    const m = new Map<string, typeof shown>();
    for (const it of shown) {
      const day = (() => { try { return new Date(it.created_at).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", weekday: "short", month: "short", day: "numeric", year: "numeric" }); } catch { return "—"; } })();
      if (!m.has(day)) m.set(day, [] as any);
      m.get(day)!.push(it);
    }
    return Array.from(m.entries());
  }, [shown]);

  const who = (a: string | null) => {
    const v = (a || "system").toLowerCase();
    if (v === "customer") return { t: "customer", c: "bg-blue-50 text-blue-600" };
    if (v === "system" || v === "auto-ship (waybill)") return { t: "system", c: "bg-[#f1ead6] text-[#8a6d25]" };
    return { t: a || "owner", c: "bg-[#ece7f8] text-[#6d4fc3]" };
  };

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-1">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-[#8a6d25]" />
          <h2 className="text-xl font-black text-[#0d2430]">Activity Log</h2>
        </div>
        <button onClick={load} className="flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-[#0d2430] px-3 py-1.5 rounded-lg border border-gray-200 bg-white">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>
      <p className="text-xs text-gray-500 font-semibold mb-4">Everything the system did — your reference when something breaks or you need to confirm it worked.</p>

      {/* health strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mb-4">
        {[
          { k: "Events today", v: health.events, cls: "" },
          { k: "Emails sent ✓", v: health.sent, cls: "text-[#1a7f4e]" },
          { k: "Failed sends", v: health.failed, cls: health.failed > 0 ? "text-[#dc2626]" : "" },
          { k: "Orders shipped", v: health.shipped, cls: "" },
        ].map((c, i) => (
          <div key={i} className={`bg-white border rounded-2xl px-3.5 py-3 ${c.k === "Failed sends" && health.failed > 0 ? "border-red-200 bg-red-50" : "border-gray-100"}`}>
            <div className="text-[10.5px] text-gray-400 font-bold mb-0.5">{c.k}</div>
            <div className={`text-xl font-black ${c.cls}`}>{c.v}</div>
          </div>
        ))}
      </div>

      {/* filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2 flex-1 min-w-[160px] bg-white border border-gray-200 rounded-xl px-3 py-2">
          <Search className="h-3.5 w-3.5 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search order #, customer, tracking…"
            className="flex-1 text-xs outline-none bg-transparent" />
        </div>
        {FILTERS.map(f => (
          <button key={f.id} onClick={() => setFilter(f.id)}
            className={`text-[11.5px] font-extrabold px-3 py-1.5 rounded-full border ${filter === f.id ? (f.id === "errors" ? "bg-[#dc2626] text-white border-[#dc2626]" : "bg-[#0d2430] text-white border-[#0d2430]") : "bg-white text-gray-500 border-gray-200"}`}>
            {f.label}
          </button>
        ))}
      </div>

      {err && <div className="flex items-center gap-2 text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 mb-4"><AlertTriangle className="h-4 w-4" /> {err}</div>}
      {loading && rows.length === 0 && <div className="py-10 text-center text-xs text-gray-400">Loading activity…</div>}
      {!loading && shown.length === 0 && !err && <div className="py-10 text-center text-xs text-gray-400">No activity matches this filter.</div>}

      {groups.map(([day, list]) => (
        <div key={day} className="mb-4">
          <div className="text-[10.5px] font-extrabold tracking-wider text-gray-300 uppercase mb-2">{day}</div>
          <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
            {list.map(it => {
              const w = who(it.actor);
              const t = (() => { try { return new Date(it.created_at).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }); } catch { return ""; } })();
              return (
                <div key={it.id} className={`flex items-start gap-3 px-4 py-3 border-b border-gray-50 last:border-0 ${it.d.kind === "fail" ? "bg-red-50" : ""}`}>
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-[15px] flex-shrink-0 ${it.d.kind === "fail" ? "bg-red-100" : it.d.kind === "ok" ? "bg-[#e8f5ee]" : "bg-gray-50"}`}>{it.d.icon}</div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-[13px] font-extrabold ${it.d.kind === "fail" ? "text-[#dc2626]" : "text-[#0d2430]"}`}>{it.d.title}</div>
                    <div className="text-[11px] text-gray-400 font-semibold mt-0.5 truncate">
                      {it.order_number && (
                        <button onClick={() => onOpenOrder(it.order_number)} className="text-blue-600 font-bold hover:underline">{it.order_number}</button>
                      )}
                      {it.d.sub && <span>{it.order_number ? " · " : ""}{it.d.sub}</span>}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 flex-shrink-0">
                    <span className="text-[10.5px] text-gray-300 font-mono whitespace-nowrap">{t}</span>
                    <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full ${w.c}`}>{w.t}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
