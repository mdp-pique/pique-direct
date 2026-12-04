import { NextResponse } from "next/server";
import { partyFromQuery } from "@/lib/party";
import { getPriceFacts, nextOpenStay, quoteCardPrice } from "@/lib/cardPrices";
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

  // Quotes are kept in memory by home, dates and party only, so extra or junk query
  // parameters (which make a new CDN entry) don't each cost a Hospitable quote.
  const r = await quoteCardPrice(property, checkin, checkout, party, { chosen }).catch(() => null);
  mark("quote");
  if (!r) return timed(NextResponse.json({ error: "Couldn't price that stay right now" }, { status: 503 }));
  if (r === "unavailable") return timed(NextResponse.json({ error: "Those dates aren't available" }, { status: 409, headers: CACHE }));
  return timed(NextResponse.json(r, { headers: CACHE }));
}

const CACHE = { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" };
