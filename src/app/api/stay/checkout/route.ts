import { recordCheckout, validSlug } from "@/lib/manual";
import { clientIp, overLimit } from "@/lib/rateLimit";

// "We've checked out" on a house manual. A plain form post (works without JavaScript),
// answered with a redirect back to the manual's check-out tab. The ops database ties it
// to the stay checking out and Pique-a-choo posts it for the cleaning team.
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const slug = String(form?.get("slug") ?? "");
  if (!validSlug(slug)) return new Response("Not found", { status: 404 });
  const back = (q: string) => new Response(null, { status: 303, headers: { Location: `/${slug}?out=${q}#checkout` } });
  // Honeypot filled = a bot; pretend it worked.
  if (String(form?.get("website") ?? "")) return back("1");
  if (overLimit(`checkout:${clientIp(req)}`, 6, 60 * 60 * 1000)) return back("1");
  try {
    const r = await recordCheckout(slug, String(form?.get("name") ?? ""), String(form?.get("note") ?? ""), true);
    return back(r.ok ? "1" : "err");
  } catch {
    return back("err");
  }
}
