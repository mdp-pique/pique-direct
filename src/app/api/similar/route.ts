import { NextResponse } from "next/server";
import { clientIp, overLimit } from "@/lib/rateLimit";
import { similarHomes } from "@/lib/similar";
import { CITIES, type CitySlug } from "@/lib/site";

// Other homes free on the same dates, nearest and most alike first (MDP 12-04). Used by the ops
// app to tell the team what to offer when the home a guest asked about doesn't fit. Public data
// only, the same homes and calendars /search shows; never prices.
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  if (overLimit(`similar:${clientIp(req)}`, 30, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  const q = new URL(req.url).searchParams;
  const checkin = q.get("checkin") ?? "";
  const checkout = q.get("checkout") ?? "";
  if (!DATE.test(checkin) || !DATE.test(checkout) || checkout <= checkin) {
    return NextResponse.json({ error: "checkin and checkout (YYYY-MM-DD) are required" }, { status: 400 });
  }
  const cityParam = (q.get("city") ?? "").toLowerCase();
  const city = cityParam in CITIES ? (cityParam as CitySlug) : null;
  const guests = Math.min(Math.max(Number(q.get("guests")) || 1, 1), 30);
  const bedrooms = q.get("bedrooms") ? Number(q.get("bedrooms")) : null;
  try {
    const result = await similarHomes({
      id: q.get("id"),
      city,
      bedrooms: Number.isFinite(bedrooms) ? bedrooms : null,
      checkin,
      checkout,
      guests,
      pets: q.get("pets") === "1" || q.get("pets") === "true",
      limit: Number(q.get("limit")) || 3,
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch (e) {
    console.error("similar", e);
    return NextResponse.json({ error: "Couldn't check other homes" }, { status: 502 });
  }
}
