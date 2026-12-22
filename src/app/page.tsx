import Image from "next/image";
import Link from "next/link";
import { PropertyCard } from "@/components/PropertyCard";
import { Reveal } from "@/components/Reveal";
import { getProperties, getReviews, mapLimit } from "@/lib/properties";
import { SearchBar } from "@/components/SearchBar";
import { CITIES, SITE, type CitySlug } from "@/lib/site";
import { getStats } from "@/lib/stats";

// Ratings to one decimal, rounded down (same rule as the owner site).
const rating = (r: number) => (Math.floor(r * 10) / 10).toFixed(1);

// Rendered on request, not at deploy (12-13): building every page at once while Hospitable
// throttled timed the deploy out. The Hospitable reads stay cached for an hour.
export const dynamic = "force-dynamic";


const FAQ = [
  {
    q: "Why book directly with Pique instead of a booking platform?",
    a: "You book the same homes with the same team, straight from our calendar. Prices and availability are live, and there's no platform service fee added at checkout.",
  },
  {
    q: "Is checkout secure?",
    a: "Yes. Payment is processed by Stripe through our booking system, Hospitable. Card details go straight to Stripe and are never stored by us.",
  },
  {
    q: "What do I need before check-in?",
    a: "A quick ID verification and a short rental agreement. Your door code and arrival guide are sent as soon as those are done.",
  },
  {
    q: "Are pets allowed?",
    a: "Some of our homes welcome pets for a nightly fee. Look for the Pet friendly tag, or ask us.",
  },
];

export default async function Home() {
  const STATS = await getStats();
  const properties = await getProperties();
  const counts = (Object.keys(CITIES) as CitySlug[]).map((c) => ({
    slug: c,
    ...CITIES[c],
    count: properties.filter((p) => p.city === c).length,
    cover: properties.find((p) => p.city === c)?.heroImage ?? null,
  }));
  const hero = properties.find((p) => p.city === "canmore")?.heroImage ?? properties[0]?.heroImage ?? null;
  const featured = properties.slice(0, 6);
  // A fixed Edmonton photo (hot tub at sunset, also on piqueproperties.com) so the owner card never shows empty.
  const ownerPhoto = "https://assets.hospitable.com/property_images/1950116/T4XA0e5HEyVbOHbRc47w8mIaMlfve89ztxJyemsg.jpg";
  // Real guest quotes for the strip under the hero: short, five-star, one per home.
  const quotes: { text: string; home: string }[] = [];
  await mapLimit(properties.slice(0, 16), 8, async (p) => {
    const r = (await getReviews(p.id).catch(() => null))?.reviews.find(
      (x) => x.rating === 5 && x.text.length >= 50 && x.text.length <= 180,
    );
    if (r) quotes.push({ text: r.text, home: `${p.cityName}` });
  });

  return (
    <>
      {/* Hero */}
      <section className="relative flex h-[100svh] min-h-[560px] items-end overflow-hidden bg-river text-on-dark">
        {hero && (
          <Image src={hero} alt="" fill priority sizes="100vw" className="kenburns object-cover opacity-80" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/35" />
        <div className="relative mx-auto w-full max-w-7xl px-4 pb-16 sm:px-6 sm:pb-24">
          <p className="settle text-sm text-on-dark/80">
            {Object.values(CITIES).map((c) => c.name).join(" · ")}
          </p>
          <h1 className="font-display settle mt-4 max-w-4xl text-5xl leading-[1.02] [text-shadow:0_2px_24px_rgba(0,0,0,0.45)] sm:text-7xl lg:text-8xl" style={{ animationDelay: "150ms" }}>
            Stay somewhere worth remembering.
          </h1>
          <p className="settle mt-6 max-w-xl text-base text-on-dark/85 sm:text-lg" style={{ animationDelay: "350ms" }}>
            {properties.length > 2 ? `${properties.length} homes and suites` : "Homes and suites"} across {Object.keys(CITIES).length} cities, with private hot tubs, saunas and
            mountain and lake views, booked directly with the people who host them.
          </p>
          <div className="fade mt-8 max-w-4xl" style={{ animationDelay: "550ms" }}>
            <SearchBar variant="hero" />
          </div>
        </div>
      </section>

      {/* Track record (Michael Stead 11-25: show we're a real, established company). */}
      <section aria-label="Our track record" className="border-b border-rule bg-snow-2">
        <dl className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-8 text-center sm:px-6 md:grid-cols-4">
          {/* Michael Stead 12-03: reads "Hosting guests since 2018". */}
          {/* The label sits above so the year lines up with the other figures. */}
          <div className="relative">
            <dt className="sr-only">Hosting guests since</dt>
            <dd className="absolute inset-x-0 -top-5 text-xs text-basalt-soft" aria-hidden>Hosting guests since</dd>
            <dd className="font-display text-3xl">{STATS.since}</dd>
          </div>
          {[
            [STATS.stays.toLocaleString("en-CA"), "stays hosted"],
            [`★ ${rating(STATS.airbnb.rating)}`, `${STATS.airbnb.reviews.toLocaleString("en-CA")} Airbnb reviews`],
            [`★ ${rating(STATS.google.rating)}`, `${STATS.google.reviews.toLocaleString("en-CA")} Google reviews`],
          ].map(([big, small]) => (
            <div key={small}>
              <dt className="sr-only">{small}</dt>
              <dd className="font-display text-3xl">{big}</dd>
              <dd className="mt-1 text-xs text-basalt-soft">{small}</dd>
            </div>
          ))}
        </dl>
        <p className="pb-4 text-center text-[11px] text-mist">As of {STATS.asOf}.</p>
      </section>

      {/* Real guest quotes: three, still. */}
      {quotes.length >= 3 && (
        <section aria-label="What guests say" className="border-b border-rule bg-snow">
          <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-3">
            {quotes.slice(0, 3).map((q, i) => (
              <figure key={i}>
                <blockquote className="font-display text-2xl leading-snug">&ldquo;{q.text}&rdquo;</blockquote>
                <figcaption className="mt-3 text-sm text-mist">Guest in {q.home}, five stars</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* Cities */}
      <section className="mx-auto max-w-7xl px-4 pt-24 sm:px-6">
        <Reveal>
          <h2 className="font-display text-4xl sm:text-5xl">Where to next?</h2>
        </Reveal>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {counts.map((c, i) => (
            <Reveal key={c.slug} delay={i * 120}>
              <Link href={`/stays/${c.slug}`} className="group relative block aspect-[3/4] overflow-hidden rounded-3xl bg-river">
                {c.cover && (
                  <Image
                    src={c.cover}
                    alt={`Vacation rental in ${c.name}`}
                    fill
                    sizes="(min-width: 768px) 33vw, 100vw"
                    className="object-cover opacity-90 transition duration-1000 group-hover:scale-105"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 text-white">
                  <p className="text-xs text-white/70">
                    {c.count} {c.count === 1 ? "place" : "places"} to stay
                  </p>
                  <p className="font-display mt-1 text-4xl">{c.name}</p>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Featured */}
      {featured.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-24 sm:px-6">
          <Reveal className="flex items-end justify-between gap-4">
            <h2 className="font-display text-4xl sm:text-5xl">Guest favourites</h2>
            <Link href="/stays" className="text-sm font-medium text-larch hover:underline">
              See all stays →
            </Link>
          </Reveal>
          <div className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((p, i) => (
              <Reveal key={p.id} delay={(i % 3) * 100}>
                <PropertyCard p={p} />
              </Reveal>
            ))}
          </div>
        </section>
      )}

      {/* Why direct */}
      <section className="mx-auto mt-28 max-w-7xl px-4 sm:px-6">
        <div className="grid gap-10 rounded-[2rem] bg-river px-6 py-14 text-on-dark sm:px-12 md:grid-cols-[1.1fr_1fr]">
          <Reveal>
            <h2 className="font-display text-4xl leading-tight sm:text-5xl">
              Book direct. Same homes, fewer middlemen.
            </h2>
          </Reveal>
          <ul className="grid gap-6 text-white/85">
            {[
              ["No platform service fee", "The price you see comes straight from our calendar."],
              ["A real local team", "Message or call the people who look after your home."],
              ["Protected stays", "Secure Stripe checkout, ID verification and damage protection."],
            ].map(([t, d], i) => (
              <Reveal as="li" key={t} delay={i * 120} className="border-t border-white/15 pt-5">
                <p className="font-display text-xl text-white">{t}</p>
                <p className="mt-1 text-sm">{d}</p>
              </Reveal>
            ))}
          </ul>
        </div>
      </section>

      {/* For homeowners (MDP 12-22): across to the owner site. Figure from AirROI, as on piqueproperties.com. */}
      <section className="mx-auto mt-24 max-w-7xl px-4 sm:px-6">
        <Reveal>
          <a
            href={SITE.ownerSite}
            className="group grid overflow-hidden rounded-[2rem] border border-rule bg-snow-2 transition hover:border-basalt md:grid-cols-[1.1fr_1fr]"
          >
            <div className="flex flex-col justify-center gap-4 p-7 sm:p-12">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-larch">For homeowners</p>
              <h2 className="font-display text-3xl leading-tight sm:text-4xl">
                Own a home in Edmonton, Calgary, Canmore or Kelowna?
              </h2>
              <p className="max-w-md text-basalt-soft">
                We manage it end to end: pricing, guests, cleaning and upkeep. Our Edmonton homes earned 103% more than
                similar owner-run homes (AirROI, 12 months to October 2026).
              </p>
              <span className="mt-2 inline-flex w-fit rounded-full bg-river px-6 py-3 text-sm font-medium text-on-dark transition group-hover:bg-river-2">
                See if your home qualifies &rarr;
              </span>
            </div>
            {(
              <div className="relative min-h-[240px]">
                <Image src={ownerPhoto} alt="" fill sizes="(min-width: 768px) 45vw, 100vw" className="object-cover transition duration-700 group-hover:scale-[1.03]" />
              </div>
            )}
          </a>
        </Reveal>
      </section>

      {/* FAQ: plain text in the HTML so search engines and AI assistants can quote it. */}
      <section className="mx-auto max-w-3xl px-4 pt-24 sm:px-6">
        <Reveal>
          <h2 className="font-display text-4xl">Questions, answered</h2>
        </Reveal>
        <div className="mt-8 divide-y divide-rule border-y border-rule">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                {f.q}
                <span className="text-larch transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-basalt-soft">{f.a}</p>
            </details>
          ))}
        </div>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: FAQ.map((f) => ({
                "@type": "Question",
                name: f.q,
                acceptedAnswer: { "@type": "Answer", text: f.a },
              })),
            }).replace(/</g, "\\u003c"),
          }}
        />
      </section>
    </>
  );
}
