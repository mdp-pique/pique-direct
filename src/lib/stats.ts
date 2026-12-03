import { STATS } from "@/lib/site";

// Live track record (Michael Stead 12-03: no more updating these by hand). The ops
// database's public_site_stats() adds stays and Airbnb review counts since each
// checked baseline (pique-ops migration 20261203010000); ratings and Google reviews
// are baseline rows there. Same source as the owner site. Cached a day; never lower
// than STATS, and STATS on any error.
const URL_ = process.env.SUPABASE_URL || "https://fnapzaunhfjqftvbduma.supabase.co";
const KEY =
  process.env.SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZuYXB6YXVuaGZqcWZ0dmJkdW1hIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg4NTUzNTMsImV4cCI6MjA5NDQzMTM1M30.Fc6ZYFPhWB9lBOvjvECfHmR_UcohtWEVh96iLh5b3Fo";

const asOfLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export async function getStats(): Promise<typeof STATS> {
  try {
    const res = await fetch(`${URL_.replace(/\/$/, "")}/rest/v1/rpc/public_site_stats`, {
      method: "POST",
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: "{}",
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return STATS;
    const d = (await res.json()) as Record<string, unknown>;
    const pick = (v: unknown, base: number) => (typeof v === "number" && v >= base ? v : base);
    const rate = (v: unknown, base: number) => (typeof v === "number" && v > 0 && v <= 5 ? v : base);
    return {
      ...STATS,
      stays: pick(d.stays, STATS.stays),
      airbnb: { rating: rate(d.airbnb_rating, STATS.airbnb.rating), reviews: pick(d.airbnb_reviews, STATS.airbnb.reviews) },
      google: { rating: rate(d.google_rating, STATS.google.rating), reviews: pick(d.google_reviews, STATS.google.reviews) },
      asOf: typeof d.as_of === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.as_of) ? asOfLabel(d.as_of) : STATS.asOf,
    };
  } catch {
    return STATS;
  }
}
