"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cancellationLine } from "@/lib/cancellation";
import { track } from "@/lib/track";
import { DEFAULT_PARTY, describeParty, partyFromQuery, type Party } from "@/lib/party";
import { GuestPicker } from "./GuestPicker";
import { formatRange } from "./RangeCalendar";

type Day = { date: string; available: boolean; minStay: number; noCheckin: boolean; noCheckout: boolean };
type Quote = {
  nights: number;
  bookingUrl: string;
  lines: { label: string; amount: string; discount?: boolean }[];
  savings?: string;
  instantBook?: boolean;
  total: string;
};

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

export function BookingWidget({
  propertyId,
  maxGuests,
  petsAllowed,
}: {
  propertyId: string;
  maxGuests: number;
  petsAllowed: boolean;
}) {
  const [days, setDays] = useState<Map<string, Day> | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [month, setMonth] = useState(() => firstOfMonth(new Date()));
  const [checkin, setCheckin] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<string | null>(null);
  const [party, setParty] = useState<Party>(DEFAULT_PARTY);
  const [whoOpen, setWhoOpen] = useState(false);
  // Once both dates are picked the calendar folds into one line, so the price and Book now stay on screen.
  const [calendarOpen, setCalendarOpen] = useState(true);
  const { adults, children, infants, pets } = party;
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Dates and party from a search (?checkin=&checkout=&adults=&children=&infants=&pets=) preselect the stay.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const ci = q.get("checkin");
    const co = q.get("checkout");
    /* eslint-disable react-hooks/set-state-in-effect -- one-time read of the URL after hydration */
    if (ci && co && /^\d{4}-\d{2}-\d{2}$/.test(ci) && /^\d{4}-\d{2}-\d{2}$/.test(co) && co > ci) {
      setCheckin(ci);
      setCheckout(co);
      setMonth(`${ci.slice(0, 7)}-01`);
      setCalendarOpen(false);
    }
    if (q.has("adults") || q.has("guests")) {
      const p = partyFromQuery((k) => q.get(k));
      const adults = Math.min(p.adults, maxGuests);
      setParty({ ...p, adults, children: Math.min(p.children, maxGuests - adults), pets: petsAllowed ? p.pets : 0 });
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [maxGuests, petsAllowed]);

  useEffect(() => {
    let live = true;
    fetch(`/api/availability?id=${propertyId}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Couldn't load availability");
        if (!live) return;
        const list = j.days as Day[];
        setDays(new Map(list.map((d) => [d.date, d])));
        // Open on the first month with a free night, not on a fully booked one (Michael Stead 11-25).
        const today = new Date().toISOString().slice(0, 10);
        const firstFree = list.find((d) => d.date >= today && d.available && !d.noCheckin);
        if (firstFree) setMonth((m) => (m === firstOfMonth(new Date()) && !new URLSearchParams(window.location.search).get("checkin") ? `${firstFree.date.slice(0, 7)}-01` : m));
      })
      .catch((e: Error) => live && setCalendarError(e.message));
    return () => {
      live = false;
    };
  }, [propertyId]);

  // Re-price whenever the stay changes.
  useEffect(() => {
    if (!checkin || !checkout) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag for the request below
    setLoading(true);
    setQuoteError(null);
    setQuote(null); // the old total and Book now link must not stay clickable for a different stay
    fetch("/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ propertyId, checkin, checkout, adults, children, infants, pets }),
    })
      .then(async (r) => {
        const j = await r.json();
        if (!live) return;
        if (!r.ok) {
          setQuote(null);
          setQuoteError(j.error ?? "Couldn't price that stay.");
        } else setQuote(j);
      })
      .catch(() => live && setQuoteError("Couldn't price that stay."))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [propertyId, checkin, checkout, adults, children, infants, pets]);

  function pick(date: string) {
    const d = days?.get(date);
    if (!checkin || checkout || date <= checkin) {
      if (!d?.available || d.noCheckin) return;
      setCheckin(date);
      setCheckout(null);
      setQuote(null);
      setQuoteError(null);
      return;
    }
    // Every night from check-in up to (not including) checkout must be open.
    for (let x = checkin; x < date; x = addDays(x, 1)) {
      if (!days?.get(x)?.available) {
        setQuoteError("Some nights in that range are booked.");
        return;
      }
    }
    const min = days?.get(checkin)?.minStay ?? 1;
    if (nightsBetween(checkin, date) < min) {
      setQuoteError(`Minimum stay from that date is ${min} nights.`);
      return;
    }
    if (d?.noCheckout) {
      setQuoteError("Check-out isn't possible on that day.");
      return;
    }
    setCheckout(date);
    setCalendarOpen(false);
  }

  const today = isoDate(new Date());

  return (
    <div className="rounded-3xl border border-rule bg-card p-5 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.25)] sm:p-6">
      <p className="font-display text-2xl">
        {/* Only Hospitable's direct quote is a real price: the calendar's nightly
            amounts are the Airbnb listing rates, so they're never shown. */}
        {quote ? (
          <>
            {quote.total} <span className="text-base text-basalt-soft">total</span>
          </>
        ) : (
          "Check dates & price"
        )}
      </p>

      {calendarError ? (
        <p className="mt-4 rounded-xl bg-snow-2 p-4 text-sm text-basalt-soft">{calendarError}</p>
      ) : !calendarOpen && checkin && checkout ? (
        <button
          type="button"
          onClick={() => setCalendarOpen(true)}
          className="mt-4 flex w-full items-center justify-between rounded-2xl border border-rule px-4 py-3 text-left"
        >
          <span>
            <span className="block text-xs font-semibold">Dates</span>
            <span className="block text-sm text-basalt-soft">{formatRange(checkin, checkout)}</span>
          </span>
          <span className="text-sm font-medium underline underline-offset-4">Change</span>
        </button>
      ) : (
        <div className="mt-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              disabled={month <= firstOfMonth(new Date())}
              onClick={() => setMonth(addMonths(month, -1))}
              className="h-9 w-9 rounded-full hover:bg-snow-2 disabled:opacity-30"
            >
              ←
            </button>
            <p className="font-medium">
              {new Date(`${month}T12:00:00`).toLocaleDateString("en-CA", { month: "long", year: "numeric" })}
            </p>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setMonth(addMonths(month, 1))}
              className="h-9 w-9 rounded-full hover:bg-snow-2"
            >
              →
            </button>
          </div>
          <div className="mt-2 grid grid-cols-7 text-center text-[11px] text-mist">
            {WEEKDAYS.map((w, i) => (
              <span key={i}>{w}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-y-1">
            {monthGrid(month).map((date, i) => {
              if (!date) return <span key={i} />;
              const d = days?.get(date);
              const past = date < today;
              const open = !past && Boolean(d?.available);
              const inRange = checkin && checkout && date > checkin && date < checkout;
              const isEnd = date === checkin || date === checkout;
              return (
                <button
                  key={date}
                  type="button"
                  disabled={!days || past || (!open && !(checkin && !checkout && date > checkin))}
                  onClick={() => pick(date)}
                  className={`flex h-12 flex-col items-center justify-center rounded-xl text-sm transition ${
                    isEnd
                      ? "bg-river text-snow"
                      : inRange
                        ? "bg-river/10"
                        : open
                          ? "hover:bg-snow-2"
                          : "text-mist line-through opacity-50"
                  }`}
                >
                  <span>{Number(date.slice(8))}</span>
                </button>
              );
            })}
          </div>
          {!days && <p className="mt-2 text-center text-xs text-mist">Loading live availability…</p>}
        </div>
      )}

      <div className="mt-4 rounded-2xl border border-rule">
        <button
          type="button"
          aria-expanded={whoOpen}
          onClick={() => setWhoOpen((o) => !o)}
          className="flex w-full items-center justify-between px-4 py-3 text-left"
        >
          <span>
            <span className="block text-xs font-semibold">Who</span>
            <span className="block text-sm text-basalt-soft">{describeParty(party)}</span>
          </span>
          <span className={`text-mist transition ${whoOpen ? "rotate-180" : ""}`}>⌄</span>
        </button>
        {whoOpen && (
          <div className="border-t border-rule px-4 pb-3">
            <GuestPicker party={party} onChange={setParty} maxGuests={maxGuests} petsAllowed={petsAllowed} />
          </div>
        )}
      </div>

      {quoteError && <p className="mt-4 text-sm text-larch-2">{quoteError}</p>}

      {quote && (
        <div className="mt-5 space-y-2 border-t border-rule pt-4 text-sm">
          {quote.lines.map((l) => (
            <div key={l.label} className={`flex justify-between ${l.discount ? "text-river" : ""}`}>
              <span className="text-basalt-soft">{l.label}</span>
              <span>{l.amount}</span>
            </div>
          ))}
          {quote.savings && <p className="text-xs text-river">Includes {quote.savings} in discounts.</p>}
          <div className="flex justify-between border-t border-rule pt-2 text-base font-semibold">
            <span>Total</span>
            <span>{quote.total}</span>
          </div>
        </div>
      )}

      {quote ? (
        <a
          href={quote.bookingUrl}
          onClick={() =>
            track("begin_checkout", { currency: "CAD", value: Number(quote.total.replace(/[^0-9.]/g, "")) || undefined, item_id: propertyId, nights: quote.nights })
          }
          className="mt-5 block rounded-full bg-river py-3.5 text-center font-medium text-on-dark transition hover:bg-river-2"
        >
          Book now
        </a>
      ) : (
        <p className="mt-5 rounded-full border border-rule py-3.5 text-center text-sm text-basalt-soft">
          {loading ? "Pricing your stay…" : checkin ? "Now pick your check-out day" : "Pick your check-in day"}
        </p>
      )}
      {quote && checkin && (
        <p className="mt-3 text-center text-xs text-basalt-soft">
          {cancellationLine(checkin)}{" "}
          <Link href="/cancellation" className="underline underline-offset-2">
            Policy
          </Link>
        </p>
      )}
      {quote && quote.instantBook === false && (
        <p className="mt-3 text-center text-xs text-basalt-soft">Request to book: our team confirms your dates before the stay is booked.</p>
      )}
      <p className="mt-3 text-center text-xs text-mist">Secure checkout by Stripe. No platform service fee.</p>
    </div>
  );
}

// --- date helpers (all YYYY-MM-DD strings, no time zones involved) ----------

function isoDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function firstOfMonth(d: Date) {
  return isoDate(new Date(d.getFullYear(), d.getMonth(), 1));
}
function addMonths(iso: string, n: number) {
  const [y, m] = iso.split("-").map(Number);
  return isoDate(new Date(y, m - 1 + n, 1));
}
function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split("-").map(Number);
  return isoDate(new Date(y, m - 1, d + n));
}
function nightsBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}
function monthGrid(first: string) {
  const [y, m] = first.split("-").map(Number);
  const lead = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  return [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: count }, (_, i) => isoDate(new Date(y, m - 1, i + 1))),
  ];
}
