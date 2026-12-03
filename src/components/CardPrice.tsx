"use client";

import { useEffect, useRef, useState } from "react";

type Price = { perNight: string; stay: string; nights: number; checkin: string; checkout: string; chosen: boolean };

const day = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

// Fetches the card's real direct-booking price once it scrolls into view, so a page of 90
// homes doesn't ask Hospitable for 90 quotes at once.
export function CardPrice({ id, query }: { id: string; query?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [state, setState] = useState<"idle" | "loading" | "none" | Price>("idle");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        setState("loading");
        const q = new URLSearchParams(query ?? "");
        q.set("id", id);
        fetch(`/api/card-price?${q}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((j: Price | null) => live && setState(j ?? "none"))
          .catch(() => live && setState("none"));
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
  }, [id, query]);

  return (
    <p ref={ref} className="mt-1 min-h-5 text-sm" aria-live="polite">
      {typeof state === "object" ? (
        <>
          <span className="font-semibold">{state.perNight}</span> / night
          <span className="text-mist">
            {" "}
            · {state.stay} for {state.nights} {state.nights === 1 ? "night" : "nights"}
            {state.chosen ? "" : `, ${day(state.checkin)} to ${day(state.checkout)}`} before taxes
          </span>
        </>
      ) : state === "loading" ? (
        <span className="text-mist">Checking price…</span>
      ) : state === "none" ? (
        <span className="text-mist">Add dates to see the price</span>
      ) : null}
    </p>
  );
}
