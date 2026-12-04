import Link from "next/link";
import { Suspense } from "react";
import { spaceLabel, type PublicProperty } from "@/lib/properties";
import { CardPhotos } from "./CardPhotos";
import { CardPrice } from "./CardPrice";
import type { DatedPrice } from "@/lib/cardPrices";
import { propertyHref } from "@/lib/urls";

export function PropertyCard({
  p,
  priority = false,
  query,
  showPrice = false,
  price,
  pricePromise,
}: {
  p: PublicProperty;
  priority?: boolean;
  // Search dates/guests carried to the property page so its calendar opens on them.
  query?: string;
  // Show the live direct-booking price (search, all stays, city pages).
  showPrice?: boolean;
  // The starting price worked out on the server (list pages); without it the card fetches its own.
  price?: DatedPrice;
  // A quote the search page started while loading: the card shows "Checking price..." and the
  // price is streamed in when it comes back. null (couldn't price) falls back to the card's own fetch.
  pricePromise?: Promise<DatedPrice | null>;
}) {
  return (
    <Link href={query ? `${propertyHref(p)}?${query}` : propertyHref(p)} className="group block">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-snow-2">
        {(p.cardImages.length ? p.cardImages : p.heroImage ? [p.heroImage] : []).length > 0 && (
          <CardPhotos images={p.cardImages.length ? p.cardImages : [p.heroImage!]} alt={`${p.title}, ${p.cityName}`} priority={priority} />
        )}
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
          {p.layout === "whole" && (
            <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-[#17140f] shadow-sm">Whole house · up and down</span>
          )}
          {p.petsAllowed && <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-[#17140f] shadow-sm">Pet friendly</span>}
        </div>
      </div>
      <div className="mt-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg leading-snug transition group-hover:text-river-2">{p.title}</h3>
          <p className="mt-0.5 text-sm text-basalt-soft">
            {spaceLabel(p)} in {p.cityName} · sleeps {p.guests} · {p.bedrooms} {p.bedrooms === 1 ? "bedroom" : "bedrooms"}
          </p>
          {showPrice &&
            (pricePromise && !price ? (
              <Suspense fallback={<Checking />}>
                <StreamedPrice id={p.id} query={query} promise={pricePromise} />
              </Suspense>
            ) : (
              <CardPrice id={p.id} query={query} initial={price} />
            ))}
        </div>
        <span className="mt-1 shrink-0 text-larch transition-transform duration-300 group-hover:translate-x-1">→</span>
      </div>
    </Link>
  );
}

function Checking() {
  return (
    <p className="mt-1 min-h-5 text-sm">
      <span className="text-mist">Checking price…</span>
    </p>
  );
}

async function StreamedPrice({ id, query, promise }: { id: string; query?: string; promise: Promise<DatedPrice | null> }) {
  const r = await promise.catch(() => null);
  return <CardPrice id={id} query={query} initial={r ?? undefined} />;
}
