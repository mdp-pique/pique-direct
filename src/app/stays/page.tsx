import type { Metadata } from "next";
import Link from "next/link";
import { PropertyCard } from "@/components/PropertyCard";
import { Reveal } from "@/components/Reveal";
import { SearchBar } from "@/components/SearchBar";
import { startingPrices } from "@/lib/cardPrices";
import { getProperties } from "@/lib/properties";
import { CITIES, type CitySlug, CITY_LIST } from "@/lib/site";

// 10 min, so the starting prices worked out in the background reach the cards soon after a deploy.
// Rendered on request, not at deploy (12-13): building every page at once while Hospitable
// throttled timed the deploy out. The Hospitable reads stay cached for an hour.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "All stays",
  description: `Every Pique Properties vacation rental in ${CITY_LIST}, bookable directly.`,
  alternates: { canonical: "/stays" },
};

export default async function Stays() {
  const [properties, prices] = await Promise.all([getProperties(), startingPrices()]);
  return (
    <div className="mx-auto max-w-7xl px-4 pt-28 sm:px-6">
      <h1 className="font-display text-5xl sm:text-6xl">All stays</h1>
      <div className="mt-8">
        <SearchBar />
      </div>
      {(Object.keys(CITIES) as CitySlug[]).map((city) => {
        const list = properties.filter((p) => p.city === city);
        if (!list.length) return null;
        return (
          <section key={city} className="pt-16">
            <div className="flex items-end justify-between gap-4 border-b border-rule pb-4">
              <h2 className="font-display text-3xl">{CITIES[city].name}</h2>
              <Link href={`/stays/${city}`} className="text-sm font-medium text-larch hover:underline">
                {list.length} {list.length === 1 ? "place" : "places"} to stay →
              </Link>
            </div>
            <div className="mt-8 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((p, i) => (
                <Reveal key={p.id} delay={(i % 3) * 80}>
                  <PropertyCard p={p} showPrice price={prices[p.id]} />
                </Reveal>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
