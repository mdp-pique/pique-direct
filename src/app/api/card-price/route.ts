import { NextResponse } from "next/server";
import { partyFromQuery } from "@/lib/party";
import { checkStay, getPropertyById, getYearCalendar } from "@/lib/properties";
import { priceStay } from "@/lib/quote";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// The price on a search card (Michael 12-03: "people can't see prices until the booking page").
// Always Hospitable Direct's own quote, never the calendar's Airbnb rate. With the guest's dates
// it prices those; without, it prices the home's next open stay (2 nights, or its minimum) and
// says which dates, the way Airbnb does. GET so the CDN can share one answer per home and query.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const property = await getPropertyById(url.searchParams.get("id") ?? "");
  if (!property) return NextResponse.json({ error: "Unknown property" }, { status: 404 });
  const party = partyFromQuery((k) => url.searchParams.get(k));

  let checkin = url.searchParams.get("checkin") ?? "";
  let checkout = url.searchParams.get("checkout") ?? "";
  let chosen = true;
  if (!(DATE.test(checkin) && DATE.test(checkout) && checkout > checkin)) {
    chosen = false;
    const next = await nextOpenStay(property.id).catch(() => null);
    if (!next) return NextResponse.json({ error: "No open dates soon" }, { status: 404, headers: CACHE });
    ({ checkin, checkout } = next);
  }

  const r = await priceStay(property, { checkin, checkout, party });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: r.status === 409 ? CACHE : {} });
  const money = (c: number) =>
    (c / 100).toLocaleString("en-CA", { style: "currency", currency: r.currency, maximumFractionDigits: 0 });
  return NextResponse.json(
    {
      perNight: money(r.stayCents / r.nights),
      stay: money(r.stayCents),
      nights: r.nights,
      checkin,
      checkout,
      chosen,
    },
    { headers: CACHE },
  );
}

const CACHE = { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" };

// First check-in from tomorrow (Edmonton) in the next 60 days that the calendar allows.
async function nextOpenStay(id: string) {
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

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
