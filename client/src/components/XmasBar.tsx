// 🎄 Christmas Sale announcement bar + homepage hero.
// Standalone, time-boxed promo — NOT tied to a flash campaign. The sale pairs
// are the curated "On Sale Now" list (every pair below SRP), shown at /clearance;
// prices are set by the owner in the admin worksheet. This component only drives
// urgency with a countdown and routes shoppers to the sale. Auto-hides after the
// end time (Dec 26, 1:00 AM Manila).
import { useEffect, useState } from "react";
import { useLocation } from "wouter";

// End of the Christmas Sale — Dec 26, 1:00 AM Philippine time (UTC+08:00).
const XMAS_END = "2026-12-26T01:00:00+08:00";

function useCountdown(endsAt: string) {
  const [left, setLeft] = useState(() => Math.max(new Date(endsAt).getTime() - Date.now(), 0));
  useEffect(() => {
    const tick = () => setLeft(Math.max(new Date(endsAt).getTime() - Date.now(), 0));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [endsAt]);
  return left;
}
const two = (n: number) => String(n).padStart(2, "0");

export default function XmasBar() {
  const [location, setLocation] = useLocation();
  const left = useCountdown(XMAS_END);
  if (left <= 0) return null; // sale over — bar disappears on its own

  const d = Math.floor(left / 86400000);
  const h = Math.floor((left % 86400000) / 3600000);
  const m = Math.floor((left % 3600000) / 60000);
  const s = Math.floor((left % 60000) / 1000);
  const go = () => setLocation("/clearance");

  const Unit = ({ v, l }: { v: number; l: string }) => (
    <span className="inline-flex flex-col items-center justify-center bg-black/25 border border-white/15 rounded-md px-1.5 py-0.5 min-w-[34px] leading-none">
      <b className="text-[14px] font-black tabular-nums">{two(v)}</b>
      <span className="text-[7px] font-bold tracking-[.1em] opacity-75 uppercase">{l}</span>
    </span>
  );

  return (
    <>
      {/* top announcement bar — every public page */}
      <button onClick={go} className="w-full block text-left" data-testid="xmas-bar">
        <div
          className="text-white px-4 py-2 flex items-center gap-3 flex-wrap justify-center sm:justify-between"
          style={{ background: "linear-gradient(90deg,#7f1414,#b91c1c 45%,#157a4a)" }}
        >
          <span className="text-[12px] sm:text-[13px] font-black tracking-wide">
            🎄 CHRISTMAS SALE <span className="text-[#f5d98a]">· up to 70% OFF</span>
            <span className="hidden sm:inline font-bold opacity-90"> · while stocks last</span>
          </span>
          <span className="flex items-center gap-1 text-white">
            <Unit v={d} l="days" />
            <Unit v={h} l="hrs" />
            <Unit v={m} l="min" />
            <Unit v={s} l="sec" />
            <span className="ml-2 underline underline-offset-2 text-[11px] font-black">SHOP NOW →</span>
          </span>
        </div>
      </button>

      {/* homepage hero card */}
      {location === "/" && (
        <div className="max-w-6xl mx-auto px-4 mt-4" data-testid="xmas-home-hero">
          <button onClick={go} className="w-full text-left">
            <div
              className="rounded-2xl text-white px-5 py-5 sm:px-7 sm:py-6 hover:opacity-[.97] transition relative overflow-hidden"
              style={{ background: "radial-gradient(900px 240px at 18% -40%,#1c6b45,transparent),linear-gradient(135deg,#7f1414,#b91c1c 60%,#8f1818)" }}
            >
              <div className="flex items-center gap-4 flex-wrap">
                <div className="min-w-0 flex-1">
                  <span className="inline-block bg-black/25 border border-[#e9c46a] text-[#f5d98a] text-[10px] font-black uppercase tracking-[.16em] px-3 py-1 rounded-full mb-2">
                    🎁 Limited time
                  </span>
                  <p className="font-black text-xl sm:text-2xl leading-tight">
                    The <span className="text-[#f5d98a]">Christmas Sale</span> is ON
                  </p>
                  <p className="text-[13px] text-white/85 font-semibold mt-1">
                    Authentic pairs, up to <b className="text-white">70% OFF</b> SRP · COD nationwide
                  </p>
                </div>
                <div className="flex flex-col items-start sm:items-end gap-3">
                  <span className="flex items-center gap-1.5">
                    <Unit v={d} l="days" />
                    <Unit v={h} l="hrs" />
                    <Unit v={m} l="min" />
                    <Unit v={s} l="sec" />
                  </span>
                  <span className="bg-[#e9c46a] text-[#5a3d06] text-[13px] font-black rounded-full px-5 py-2.5">
                    Shop the Sale →
                  </span>
                </div>
              </div>
            </div>
          </button>
        </div>
      )}
    </>
  );
}
