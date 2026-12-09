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
  // Paused 12-09: refreshing ~90 quotes in the background on every list page ran into Hospitable's
  // rate limit (429 "Too Many Attempts") and took every price on the site down. Cards fetch their
  // own price (CDN-cached 15 min) until this is rebuilt as one scheduled job.
  if (process.env.STARTING_PRICES !== "on") return {};
  return getStartingPrices().catch(() => ({}));
}
