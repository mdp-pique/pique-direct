import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { PropertyCard } from "@/components/PropertyCard";
import { propertyHref } from "@/lib/urls";
import { Reveal } from "@/components/Reveal";
import { SearchBar } from "@/components/SearchBar";
import { startingPrices } from "@/lib/cardPrices";
import { getPropertiesInCity } from "@/lib/properties";
import { CITIES, SHARE_IMAGE, SITE, cityFromName } from "@/lib/site";

// 10 min, so the starting prices worked out in the background reach the cards soon after a deploy.
export const revalidate = 600;

// Built on the first visit, not at deploy (12-13: the deploy timed out while Hospitable throttled).
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ city: string }> }): Promise<Metadata> {
  const city = cityFromName((await params).city);
  if (!city) return {};
  const c = CITIES[city];
  const list = await getPropertiesInCity(city);
  const title = `${c.name} vacation rentals`;
  const description = `${list.length} ${c.name} vacation rentals you can book directly. ${c.intro}`.slice(0, 300);
  // Share picture: a home in this city (the site picture if none has a photo).
  const cover = list.find((p) => p.heroImage)?.heroImage;
  const images = cover ? [{ url: cover, alt: `A Pique Properties home in ${c.name}` }] : [SHARE_IMAGE];
  return {
    title,
    description,
    alternates: { canonical: `/stays/${city}` },
    openGraph: { type: "website", siteName: SITE.name, locale: SITE.locale, title: `${title} · ${SITE.name}`, description, url: `/stays/${city}`, images },
    twitter: { card: "summary_large_image", title: `${title} · ${SITE.name}`, description, images },
  };
}

export default async function CityPage({ params }: { params: Promise<{ city: string }> }) {
  const city = cityFromName((await params).city);
  if (!city) notFound();
  const c = CITIES[city];
  const [list, prices] = await Promise.all([getPropertiesInCity(city), startingPrices()]);
  const petFriendly = list.filter((p) => p.petsAllowed).length;
  const hotTubs = list.filter((p) => p.amenities.includes("Hot tub")).length;

  return (
    <div className="mx-auto max-w-7xl px-4 pt-28 sm:px-6">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: `${c.name} vacation rentals by ${SITE.name}`,
          itemListElement: list.map((p, i) => ({
            "@type": "ListItem",
            position: i + 1,
            url: `${SITE.url}${propertyHref(p)}`,
            name: p.title,
          })),
        }}
      />
      <p className="text-xs font-semibold text-larch">{c.name}, {c.region}</p>
      <h1 className="font-display mt-3 max-w-3xl text-5xl leading-[1] sm:text-6xl">{c.headline}</h1>
      <p className="mt-5 max-w-2xl text-lg text-basalt-soft">
        {c.intro}
      </p>
      {/* A plain-language fact line: easy for search snippets and AI answers to lift. */}
      {list.length > 0 ? (
        <p className="mt-4 text-sm text-mist">
          {list.length} {list.length === 1 ? "place" : "places"} to stay in {c.name}
          {hotTubs ? ` · ${hotTubs} with a hot tub` : ""}
          {petFriendly ? ` · ${petFriendly} pet friendly` : ""}
        </p>
      ) : (
        // A city whose homes aren't open for booking yet (Kelowna, 12-02).
        <p className="mt-6 max-w-2xl rounded-2xl bg-snow-2 px-5 py-4 text-basalt-soft">
          Our {c.name} home isn&apos;t open for booking on this site just yet. Call or text{" "}
          <a className="text-river underline underline-offset-2" href={`tel:${SITE.phone.e164}`}>
            {SITE.phone.display}
          </a>{" "}
          and we&apos;ll help you plan a stay.
        </p>
      )}
      <div className="mt-8">
        <SearchBar initial={{ city }} />
      </div>
      <div className="mt-12 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((p, i) => (
          <Reveal key={p.id} delay={(i % 3) * 80}>
            <PropertyCard p={p} priority={i < 3} showPrice price={prices[p.id]} />
          </Reveal>
        ))}
      </div>
    </div>
  );
}
