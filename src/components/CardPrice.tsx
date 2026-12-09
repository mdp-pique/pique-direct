"use client";

import { useEffect, useRef, useState } from "react";

import type { CardPriceData as Price } from "@/lib/cardPrices";

const day = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

// At most 4 price checks in flight from one page, so a fast scroll through 100 cards doesn't
// fire 100 quotes at once (audit 12-03).
const MAX_IN_FLIGHT = 4;
let inFlight = 0;
const waiting: (() => void)[] = [];
async function queued<T>(job: () => Promise<T>): Promise<T> {
  if (inFlight >= MAX_IN_FLIGHT) await new Promise<void>((r) => waiting.push(r));
  inFlight++;
  try {
    return await job();
  } finally {
    inFlight--;
    waiting.shift()?.();
  }
}

// Fetches the card's real direct-booking price once it scrolls into view, so a page of 90
// homes doesn't ask Hospitable for 90 quotes at once.
// `initial` is the starting price the list pages work out ahead of time: shown at once, no fetch.
export function CardPrice({ id, query, initial }: { id: string; query?: string; initial?: Price }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [state, setState] = useState<"idle" | "loading" | "none" | "unavailable" | Price>(initial ?? "idle");

  useEffect(() => {
    const el = ref.current;
    if (!el || initial) return;
    let live = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        setState("loading");
        const q = new URLSearchParams(query ?? "");
        q.set("id", id);
        const datesChosen = q.has("checkin") && q.has("checkout");
        queued(() => fetch(`/api/card-price?${q}`))
          .then(async (r) => (r.ok ? ((await r.json()) as Price) : r.status === 409 && datesChosen ? "unavailable" : "none"))
          .then((j) => live && setState(j))
          .catch(() => live && setState("none"));
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
  }, [id, query, initial]);

  return (
    <p ref={ref} className="mt-2 min-h-8 text-sm" aria-live="polite">
      {typeof state === "object" ? (
        <>
          {/* The nightly price in a gold pill so it stands out on the card (MDP 12-09). */}
          <span className="mr-2 inline-flex items-baseline gap-1 rounded-full bg-larch px-3 py-1 text-night">
            <span className="text-base font-semibold">{state.perNight}</span>
            <span>/ night</span>
          </span>
          <span className="text-basalt-soft">
            {state.stay} for {state.nights} {state.nights === 1 ? "night" : "nights"}
            {state.chosen ? "" : `, ${day(state.checkin)} to ${day(state.checkout)}`} before taxes
          </span>
        </>
      ) : state === "loading" || state === "idle" ? (
        <>
          {/* While the price loads, the gold bubble shows a house drawing itself (MDP 12-09, idea 6). */}
          <span className="mr-2 inline-flex items-center gap-1 rounded-full bg-larch px-3 py-1 text-night">
            <svg className="price-house h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 11 12 3l9 8v10H3z" />
            </svg>
            <span>/ night</span>
          </span>
          <span className="text-basalt-soft">Checking price…</span>
        </>
      ) : state === "unavailable" ? (
        <span className="text-mist">Not available for these dates</span>
      ) : state === "none" ? (
        <span className="text-mist">Add dates to see the price</span>
      ) : null}
    </p>
  );
}
