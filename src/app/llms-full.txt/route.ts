import { INFO_PAGES, type Block } from "@/content/info";
import { propertyHref } from "@/lib/urls";
import { getProperties, spaceLabel } from "@/lib/properties";
import { CITIES, type CitySlug, SITE } from "@/lib/site";
import { getStats } from "@/lib/stats";

// Rendered on request, not at deploy (12-13): building every page at once while Hospitable
// throttled timed the deploy out. The Hospitable reads stay cached for an hour.
export const dynamic = "force-dynamic";

// llms-full.txt: the long version of llms.txt (https://llmstxt.org), so an AI assistant can
// answer about any home or policy without crawling every page. Public fields only: the same
// allowlisted PublicProperty the pages use (no codes, wifi, house manual or street address).
// Prices are never listed: they come only from the live direct quote on each home's page.
export async function GET() {
  const [properties, stats] = await Promise.all([getProperties(), getStats()]);
  const r1 = (r: number) => (Math.floor(r * 10) / 10).toFixed(1);
  const fill: Record<string, string> = {
    stays: stats.stays.toLocaleString("en-CA"),
    airbnbRating: r1(stats.airbnb.rating),
    airbnbReviews: stats.airbnb.reviews.toLocaleString("en-CA"),
    googleRating: r1(stats.google.rating),
    googleReviews: stats.google.reviews.toLocaleString("en-CA"),
    asOf: stats.asOf,
  };
  const plain = (t: string) => t.replace(/\{(\w+)\}/g, (m, k) => fill[k] ?? m).replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, href) => `${text} (${href.startsWith("/") ? SITE.url + href : href})`);
  const block = (b: Block): string[] => (typeof b === "string" ? [plain(b), ""] : "list" in b ? [...b.list.map((i) => `- ${plain(i)}`), ""] : [`#### ${b.h}`, ""]);

  const out = [
    `# ${SITE.name}`,
    "",
    `> ${SITE.description}`,
    "",
    `Book directly at ${SITE.url}. Each home's page shows live availability and, once dates are picked, the full price (stay, fees, discounts, taxes) from the live direct quote before checkout; checkout is handled securely by Stripe. Prices are not listed here because they change by date. Questions: call or text ${SITE.phone.display}, or email ${SITE.email}.`,
    "",
    `Track record: ${fill.stays} stays hosted since 2018; ${fill.airbnbRating} from ${fill.airbnbReviews} Airbnb reviews; ${fill.googleRating} from ${fill.googleReviews} Google reviews (as of ${fill.asOf}).`,
    "",
  ];

  for (const city of Object.keys(CITIES) as CitySlug[]) {
    const list = properties.filter((p) => p.city === city);
    if (!list.length) continue;
    out.push(`## Homes in ${CITIES[city].name}, ${CITIES[city].region}`, "", CITIES[city].intro, "", `All ${CITIES[city].name} stays: ${SITE.url}/stays/${city}`, "");
    for (const p of list) {
      out.push(`### ${p.title}`, "", `Book: ${SITE.url}${propertyHref(p)}`);
      out.push(
        `Facts: ${spaceLabel(p)}; ${p.propertyType || "home"}; sleeps ${p.guests}; ${p.bedrooms} bedroom${p.bedrooms === 1 ? "" : "s"}, ${p.beds} bed${p.beds === 1 ? "" : "s"}, ${p.bathrooms} bath; ${p.petsAllowed ? "pet friendly" : "no pets"}; ${p.childrenAllowed ? "children welcome" : "not suitable for children"}${p.checkin ? `; check-in ${p.checkin}` : ""}${p.checkout ? `; check-out ${p.checkout}` : ""}${p.licence ? `; licence ${p.licence}` : ""}.`,
      );
      if (p.sleeping.length) out.push(`Sleeping: ${p.sleeping.join("; ")}.`);
      if (p.amenities.length) out.push(`Amenities: ${[...new Set(p.amenities)].join(", ")}.`);
      const text = [...p.summary, ...p.description].map((t) => t.trim()).filter(Boolean);
      if (text.length) out.push("", ...text);
      out.push("");
    }
  }

  out.push("## Policies and help", "");
  for (const page of INFO_PAGES) {
    out.push(`### ${page.title}`, "", `${SITE.url}/${page.slug}`, "");
    if (page.intro) out.push(plain(page.intro), "");
    for (const s of page.sections) {
      if (s.heading) out.push(`#### ${s.heading}`, "");
      for (const b of s.body) out.push(...block(b));
    }
  }

  return new Response(out.join("\n").replace(/\n{3,}/g, "\n\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
