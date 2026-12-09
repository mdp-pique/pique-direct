import { NextResponse } from "next/server";
import { partyFromQuery, type Party } from "@/lib/party";
import { getPriceFacts, nextOpenStay, toCardPrice } from "@/lib/cardPrices";
import { priceStay } from "@/lib/quote";
import { clientIp, overLimit } from "@/lib/rateLimit";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// The price on a search card (Michael 12-03: "people can't see prices until the booking page").
// Always Hospitable Direct's own quote, never the calendar's Airbnb rate. With the guest's dates
// it prices those; without, it prices the home's next open stay (2 nights, or its minimum) and
// says which dates, the way Airbnb does. List pages get those starting prices built in
// (getStartingPrices); this route is for searches with dates or a party, and for any home the
// list missed. It only reads the small price-facts map, never the full home list (12-04: a cold
// card price took 25-90 s while the full list was rebuilt). GET so the CDN can share one answer.
// One visitor scrolling every stay is ~100 cards; 150 a minute leaves room for that and stops a scraper.
export async function GET(req: Request) {
  if (overLimit(`card:${clientIp(req)}`, 150, 60_000)) {
    return NextResponse.json(
      { error: "Too many price checks, try again in a minute" },
      { status: 429 },
    );
  }
  const url = new URL(req.url);
  // Server-Timing shows where a slow card price spends its time (browser dev tools, or curl -I).
  const t0 = Date.now();
  const marks: string[] = [];
  const mark = (name: string) => marks.push(`${name};dur=${Date.now() - t0}`);
  const timed = (res: NextResponse) => (
    res.headers.set("Server-Timing", marks.join(", ")),
    res
  );
  const property = (await getPriceFacts())[url.searchParams.get("id") ?? ""];
  mark("facts");
  if (!property)
    return NextResponse.json({ error: "Unknown property" }, { status: 404 });
  const party = partyFromQuery((k) => url.searchParams.get(k));

  let checkin = url.searchParams.get("checkin") ?? "";
  let checkout = url.searchParams.get("checkout") ?? "";
  let chosen = true;
  if (!(DATE.test(checkin) && DATE.test(checkout) && checkout > checkin)) {
    chosen = false;
    // A failed calendar read isn't "no open dates": answer 503 uncached so the next visitor tries again.
    const next = await nextOpenStay(property.id).catch(() => undefined);
    mark("calendar");
    if (next === undefined)
      return NextResponse.json(
        { error: "Couldn't check dates" },
        { status: 503 },
      );
    if (!next)
      return NextResponse.json(
        { error: "No open dates soon" },
        { status: 404, headers: CACHE },
      );
    ({ checkin, checkout } = next);
  }

  // The quote is cached on the server by home, dates and party only, so extra or junk query
  // parameters (which make a new CDN entry) don't each cost a Hospitable quote.
  let why = "";
  const r = await cachedPrice(property.id, checkin, checkout, party).catch((e) => {
    why = e instanceof Error ? e.message.replace(/\s+/g, " ").slice(0, 300) : "";
    console.error("card-price quote failed", why);
    return null;
  });
  mark("quote");
  if (!r)
    return timed(
      NextResponse.json(
        { error: "Couldn't price that stay right now", why },
        { status: 503 },
      ),
    );
  if (!r.ok)
    return timed(
      NextResponse.json(
        { error: r.error },
        { status: r.status, headers: r.status === 409 ? CACHE : {} },
      ),
    );
  return timed(
    NextResponse.json(
      toCardPrice(r.stayCents, r.nights, r.currency, checkin, checkout, chosen),
      { headers: CACHE },
    ),
  );
}

type CardQuote =
  | { ok: true; stayCents: number; nights: number; currency: string }
  | { ok: false; status: number; error: string };

// Only answers worth keeping are cached (a price, or dates that can't be booked); anything else
// throws so it isn't remembered. Kept in memory per server instance, by home, dates and party, so
// junk query parameters (a new CDN entry each) don't each cost a quote. Not Next's unstable_cache:
// on a miss it added 25-40 s to a 2 s quote (measured 12-04), which was the slow "Checking price".
const memo = new Map<string, { at: number; value: CardQuote }>();
const MEMO_MS = 15 * 60_000;
async function cachedPrice(id: string, checkin: string, checkout: string, party: Party): Promise<CardQuote> {
  const key = [id, checkin, checkout, party.adults, party.children, party.infants, party.pets].join("|");
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < MEMO_MS) return hit.value;
  const property = (await getPriceFacts())[id];
  if (!property) return { ok: false, status: 404, error: "Unknown property" };
  const r = await priceStay(property, { checkin, checkout, party });
  let value: CardQuote;
  if (r.ok) value = { ok: true, stayCents: r.stayCents, nights: r.nights, currency: r.currency };
  else if (r.status === 409 || r.status === 400) value = { ok: false, status: r.status, error: r.error };
  else throw new Error(r.detail ?? r.error);
  if (memo.size > 2000) memo.clear();
  memo.set(key, { at: Date.now(), value });
  return value;
}

const CACHE = { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" };
