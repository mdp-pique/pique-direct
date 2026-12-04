import "server-only";
import { unstable_cache } from "next/cache";
import { DEFAULT_PARTY, type Party } from "./party";
import { checkStay, getProperties, getYearCalendar, mapLimit, type PublicProperty } from "./properties";
import { priceStay } from "./quote";
import { HOSPITABLE_TAG } from "./hospitable/client";

// What a search card shows: the stay price before taxes for some dates. `chosen` = the guest's
// own dates; otherwise the home's next open stay, named on the card.
export type CardPriceData = { perNight: string; stay: string; nights: number; checkin: string; checkout: string; chosen: boolean };

/** Only what pricing needs, so the price route doesn't load every home's full listing. */
export type PriceFacts = Pick<PublicProperty, "id" | "guests" | "petsAllowed" | "currency">;

export const getPriceFacts = unstable_cache(
  async (): Promise<Record<string, PriceFacts>> =>
    Object.fromEntries(
      (await getProperties()).map((p) => [p.id, { id: p.id, guests: p.guests, petsAllowed: p.petsAllowed, currency: p.currency }]),
    ),
  ["price-facts-v1"],
  { revalidate: 3600, tags: [HOSPITABLE_TAG] },
);

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// First check-in from tomorrow (Edmonton) in the next 60 days that the calendar allows:
// 2 nights, or the home's minimum stay.
export async function nextOpenStay(id: string) {
  const days = await getYearCalendar(id);
  const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const d of days) {
    if (d.date < tomorrow) continue;
    if (d.date > addDays(tomorrow, 60)) break;
    const nights = Math.max(2, byDate.get(d.date)?.minStay ?? 1);
    const checkout = addDays(d.date, nights);
    if (checkStay(days, d.date, checkout).ok) return { checkin: d.date, checkout };
  }
  return null;
}

export function toCardPrice(stayCents: number, nights: number, currency: string, checkin: string, checkout: string, chosen: boolean): CardPriceData {
  const money = (c: number) => (c / 100).toLocaleString("en-CA", { style: "currency", currency, maximumFractionDigits: 0 });
  return { perNight: money(stayCents / nights), stay: money(stayCents), nights, checkin, checkout, chosen };
}

async function priceNextStay(p: PriceFacts, party: Party = DEFAULT_PARTY): Promise<CardPriceData | null> {
  const next = await nextOpenStay(p.id);
  if (!next) return null;
  const r = await priceStay(p, { ...next, party }, { background: true });
  return r.ok ? toCardPrice(r.stayCents, r.nights, r.currency, next.checkin, next.checkout, false) : null;
}

// Every home's starting price (next open stay, 2 guests), worked out on the server ahead of time
// and put straight into the list pages, so cards show a price with no "Checking price..." wait
// (Michael 12-04: list prices loaded slowly). Cached 30 min; a stale copy is served at once while
// it refreshes in the background. A home that fails is left out, and its card asks for its price
// the old way.
export const getStartingPrices = unstable_cache(
  async (): Promise<Record<string, CardPriceData>> => {
    const facts = Object.values(await getPriceFacts());
    const out: Record<string, CardPriceData> = {};
    // 3 at a time keeps under Hospitable's 120 quotes a minute; a throttled quote waits and retries.
    await mapLimit(facts, 3, async (p) => {
      const price = await priceNextStay(p).catch(() => null);
      if (price) out[p.id] = price;
    });
    return out;
  },
  ["starting-prices-v2"],
  { revalidate: 1800, tags: [HOSPITABLE_TAG] },
);

/**
 * For pages: never fails, an empty map just means cards fetch their own price. Skipped while
 * Vercel builds the site: pricing ~90 homes takes longer than Next allows a page at build time
 * (the 12-04 deploy failed on it). The live pages fill it in on their first background refresh,
 * which visitors never wait on.
 */
export async function startingPrices(): Promise<Record<string, CardPriceData>> {
  if (process.env.NEXT_PHASE === "phase-production-build") return {};
  return getStartingPrices().catch(() => ({}));
}

// --- prices for chosen dates -------------------------------------------------

export type DatedPrice = CardPriceData | "unavailable";

// One quote per home, dates and party, kept in memory for 15 minutes. Shared by the search page
// (which quotes its first results while it loads) and the card price route. Not unstable_cache:
// on a miss it added 25-40 s to a 2 s quote (measured 12-04). null = couldn't price it right now.
const memo = new Map<string, { at: number; value: DatedPrice }>();
const MEMO_MS = 15 * 60_000;
export async function quoteCardPrice(
  p: PriceFacts,
  checkin: string,
  checkout: string,
  party: Party,
  opts: { chosen?: boolean; background?: boolean } = {},
): Promise<DatedPrice | null> {
  const key = [p.id, checkin, checkout, party.adults, party.children, party.infants, party.pets].join("|");
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < MEMO_MS) return withChosen(hit.value, opts.chosen ?? true);
  const r = await priceStay(p, { checkin, checkout, party }, { background: opts.background });
  let value: DatedPrice;
  if (r.ok) value = toCardPrice(r.stayCents, r.nights, r.currency, checkin, checkout, true);
  else if (r.status === 409 || r.status === 400) value = "unavailable";
  else return null;
  if (memo.size > 2000) memo.clear();
  memo.set(key, { at: Date.now(), value });
  return withChosen(value, opts.chosen ?? true);
}
const withChosen = (v: DatedPrice, chosen: boolean): DatedPrice => (v === "unavailable" ? v : { ...v, chosen });

// --- weekend prices ahead of time ---------------------------------------------

/** The next two Friday-to-Sunday stays starting after today (Edmonton). */
export function upcomingWeekends(): { checkin: string; checkout: string }[] {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
  let fri = addDays(today, 1);
  while (new Date(`${fri}T12:00:00Z`).getUTCDay() !== 5) fri = addDays(fri, 1);
  return [0, 7].map((n) => ({ checkin: addDays(fri, n), checkout: addDays(fri, n + 2) }));
}

// Every home priced for the next two weekends (Fri-Sun, 2 guests), worked out in the background
// so those searches show prices with no wait (MDP 12-04). Keyed `{home}|{checkin}|{checkout}`; the
// dates are part of each key, so after the weekend rolls over old entries simply stop matching.
// Refreshed hourly in the background: about 180 quotes, 2 at a time.
export const getWeekendPrices = unstable_cache(
  async (): Promise<Record<string, DatedPrice>> => {
    const facts = Object.values(await getPriceFacts());
    const jobs = upcomingWeekends().flatMap((w) => facts.map((p) => ({ p, ...w })));
    const out: Record<string, DatedPrice> = {};
    await mapLimit(jobs, 2, async ({ p, checkin, checkout }) => {
      const r = await quoteCardPrice(p, checkin, checkout, DEFAULT_PARTY, { background: true }).catch(() => null);
      if (r) out[`${p.id}|${checkin}|${checkout}`] = r;
    });
    return out;
  },
  ["weekend-prices-v1"],
  { revalidate: 3600, tags: [HOSPITABLE_TAG] },
);

/** Never fails and never runs during the build (same reason as startingPrices). */
export async function weekendPrices(): Promise<Record<string, DatedPrice>> {
  if (process.env.NEXT_PHASE === "phase-production-build") return {};
  return getWeekendPrices().catch(() => ({}));
}

/**
 * For the search page: the ready-made prices if they come back within `ms`, else none. A cold
 * list would otherwise be worked out right there (minutes); it keeps going in the background
 * (`after`) and fills the cache for the next visitor.
 */
export async function readyWithin<T>(work: () => Promise<T>, ms: number, fallback: T): Promise<T> {
  const p = work();
  const { after } = await import("next/server");
  after(() => p.catch(() => undefined));
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}
