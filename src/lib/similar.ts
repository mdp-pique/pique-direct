import "server-only";
import { hasHospitableToken } from "./hospitable/client";
import { checkStay, getProperties, getYearCalendar, type PublicProperty } from "./properties";
import { searchHomes } from "./search";
import type { CitySlug } from "./site";
import { SITE } from "./site";
import { propertyHref } from "./urls";
import { partyToQuery } from "./party";

// "Let's offer this" (Katrina / MDP 12-04): when the home a guest asked about doesn't fit (taken
// on those dates, too small, no pets), the ops app shows the team our other homes that are free
// on the same dates, nearest and most alike first. Public data only, the same as /search.

export type SimilarHome = {
  id: string;
  name: string;
  url: string;
  bedrooms: number;
  guests: number;
  petsAllowed: boolean;
  hotTub: boolean;
  space: string;
  km: number | null;
};

export type SimilarResult = {
  target: { onSite: boolean; name: string | null; open: boolean | null; fitsGuests: boolean | null; fitsPets: boolean | null };
  homes: SimilarHome[];
  searchUrl: string | null;
  liveChecked: boolean;
};

const HOT_TUB = "Hot tub";
// Some listings leave the hot tub out of Hospitable's amenity list but name it in the title (Botanical Retreat).
const hasHotTub = (p: PublicProperty) => p.amenities.includes(HOT_TUB) || /hot\s*tub|jacuzzi/i.test(p.title);

function km(a: PublicProperty["geo"], b: PublicProperty["geo"]) {
  if (!a || !b) return null;
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.round(Math.sqrt(x * x + y * y) * 6371 * 10) / 10;
}

export async function similarHomes(input: {
  id?: string | null;
  city?: CitySlug | null;
  bedrooms?: number | null;
  checkin: string;
  checkout: string;
  guests: number;
  pets: boolean;
  limit?: number;
}): Promise<SimilarResult> {
  const all = await getProperties();
  const target = input.id ? all.find((p) => p.id === input.id) ?? null : null;
  const city = target?.city ?? input.city ?? null;
  const bedrooms = target?.bedrooms ?? input.bedrooms ?? null;

  let open: boolean | null = null;
  if (target && hasHospitableToken()) {
    const days = await getYearCalendar(target.id).catch(() => null);
    open = days ? checkStay(days, input.checkin, input.checkout).ok : null;
  }
  const result: SimilarResult = {
    target: {
      onSite: !!target,
      name: target?.title ?? null,
      open,
      fitsGuests: target ? target.guests >= input.guests : null,
      fitsPets: target ? !input.pets || target.petsAllowed : null,
    },
    homes: [],
    searchUrl: null,
    liveChecked: false,
  };
  if (!city) return result;

  const party = { adults: Math.max(1, input.guests), children: 0, infants: 0, pets: input.pets ? 1 : 0 };
  const { base, liveChecked } = await searchHomes({ city, checkin: input.checkin, checkout: input.checkout, party });
  result.liveChecked = liveChecked;
  const q = partyToQuery(party, new URLSearchParams({ city, checkin: input.checkin, checkout: input.checkout }));
  result.searchUrl = `${SITE.url}/search?${q.toString()}`;
  // Without the live calendar we can't tell what's free, so we suggest nothing.
  if (!liveChecked) return result;

  // The home page's booking box preselects these dates and guests.
  const homeQ = partyToQuery(party, new URLSearchParams({ checkin: input.checkin, checkout: input.checkout })).toString();
  const wantsHotTub = !!target && hasHotTub(target);
  const scored = base
    .filter(({ p }) => p.id !== target?.id)
    .map(({ p }) => {
      const d = km(target?.geo ?? null, p.geo);
      let score = d == null ? 8 : Math.min(d, 30);
      if (bedrooms != null) score += Math.abs(p.bedrooms - bedrooms) * 3;
      if (wantsHotTub && !hasHotTub(p)) score += 4;
      if (target && p.spaceType !== target.spaceType) score += 1;
      return { p, d, score };
    })
    .sort((a, b) => a.score - b.score);
  // A joint listing's whole house and its units sit at the same spot: at most 2 from one place, so the
  // team sees real choices (audit 12-04).
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 3) || 3, 1), 6);
  const perSpot = new Map<string, number>();
  const picked = scored.filter(({ p }) => {
    const key = p.geo ? `${p.geo.lat},${p.geo.lng}` : p.id;
    const n = perSpot.get(key) ?? 0;
    if (n >= 2) return false;
    perSpot.set(key, n + 1);
    return true;
  }).slice(0, limit);

  result.homes = picked.map(({ p, d }) => ({
    id: p.id,
    name: p.title,
    url: `${SITE.url}${propertyHref(p)}?${homeQ}`,
    bedrooms: p.bedrooms,
    guests: p.guests,
    petsAllowed: p.petsAllowed,
    hotTub: hasHotTub(p),
    space: p.layout === "unit" ? (p.spaceType === "basement" ? "Basement suite" : "Main floor") : p.layout === "whole" ? "Whole house" : "",
    km: d,
  }));
  return result;
}
