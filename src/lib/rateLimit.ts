import "server-only";

// Best-effort limit per server instance and visitor IP, for the routes that spend a live
// Hospitable quote (audit 12-03: card prices and the booking box were open to any script).
// A Vercel Firewall rule is the shared, harder limit; this keeps one visitor from using up
// Hospitable's rate limit for everyone.
const buckets = new Map<string, number[]>();

export function clientIp(req: Request) {
  return req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export function overLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 5_000) {
    for (const [k, v] of buckets) if (!v.some((t) => now - t < windowMs)) buckets.delete(k);
  }
  return recent.length > max;
}
