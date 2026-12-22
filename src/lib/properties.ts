import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import fixtures from "../../data/fixtures/properties.json";
import hiddenPhotos from "../../data/hidden-photos.json";
import licenceList from "../../data/licences.json";
import homeNames from "../../data/home-names.json";
import {
  getCalendar,
  getPropertyCopy,
  getPropertyImages,
  getPropertyReviews,
  HOSPITABLE_TAG,
  hasHospitableToken,
  listProperties,
} from "./hospitable/client";
import type { HospitableImage, HospitableProperty, HospitableReview } from "./hospitable/types";
import { CITIES, type CitySlug, cityFromName } from "./site";

// Everything a public page may show about a property. Built field by field from
// the Hospitable payload (an allowlist): the API also returns the house manual,
// building/door codes, wifi and streaming logins and the iCal feed, and none of
// that may ever reach a page, the sitemap, llms.txt or structured data.
export type PublicProperty = {
  id: string;
  slug: string;
  city: CitySlug;
  cityName: string;
  region: string;
  title: string;
  summary: string[];
  highlights: string[];
  description: string[];
  propertyType: string;
  spaceType: SpaceType;
  guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  sleeping: string[];
  amenities: string[];
  checkin: string | null;
  checkout: string | null;
  petsAllowed: boolean;
  childrenAllowed: boolean;
  // Rounded to ~1 km so the exact address is never published.
  geo: { lat: number; lng: number } | null;
  heroImage: string | null;
  // Up to 5 photos for the card carousel (the hero first).
  cardImages: string[];
  // Joint listings: "whole" = the whole house (every unit), "unit" = one floor of it.
  layout: "whole" | "unit" | null;
  // City short-term rental licence / permit number, when we have it.
  licence: string | null;
  currency: string;
};

export type PublicImage = { url: string; thumb: string; alt: string };
export type PublicReview = { id: string; rating: number; text: string; date: string; source: string };

// --- data access -----------------------------------------------------------

type FixtureEntry = {
  property: HospitableProperty;
  images: HospitableImage[];
  reviews: { total: number; reviews: HospitableReview[] };
};
const FIXTURES = (fixtures as unknown as { properties: FixtureEntry[] }).properties;

const rawProperties = cache(async (): Promise<HospitableProperty[]> => {
  if (!hasHospitableToken()) return FIXTURES.map((f) => f.property);
  const list = await listProperties();
  // The team edits the Airbnb copy (MDP 11-04: use the Airbnb title and text as they are).
  // Airbnb first (MDP / Laurice 12-22: the Direct copy in Hospitable went stale while fixes were
  // made on Airbnb, and no home needs different text here), then Direct, then the team default.
  // Empty text counts as missing. Lines naming Airbnb (insurance, Extended Cancellation) are
  // dropped by cleanDescription.
  await mapLimit(list, 8, async (p) => {
    p.licence = findLicence(p.description, p.summary);
    const copy = await getPropertyCopy(p.id);
    if (!copy) return;
    const pick = (t?: { default: string | null; overrides?: Record<string, string | null | undefined> }) =>
      t ? ([t.overrides?.airbnb, t.overrides?.direct, t.default].find((x) => x && x.trim()) ?? null) : null;
    const name = pick(copy.public_name);
    const summary = pick(copy.summary);
    const body = [pick(copy.space_overview), pick(copy.neighborhood_overview), pick(copy.transit)].filter(Boolean).join("\n\n");
    if (name) p.public_name = name;
    if (summary) p.summary = summary;
    p.licence = p.licence ?? findLicence(body, pick(copy.summary));
    if (body) p.description = body;
  });
  // Never publish a street address (audit 12-03: Airbnb neighbourhood copy named the street on 8 homes).
  for (const p of list) {
    p.description = stripAddresses(p.description);
    p.summary = stripAddresses(p.summary);
  }
  return list;
});

// A sentence naming a street address ("10426 126 St NW", "4003 Charles Place SW") is dropped whole.
// Numbered streets match in any case ("10426 126 st NW" was live on Chic Hideaway, audit 12-03); named
// streets keep the capital letter so ordinary words aren't taken for a street name.
const SUFFIX =
  "(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Pl|Place|Blvd|Boulevard|Way|Cres|Crescent|Ct|Court|Trail|Trl|Lane|Ln|Close|Gate|Link|Bay|Terrace|Mews|Wynd|Heights|Green|Grove)";
const NUMBERED = new RegExp(`\\b\\d{3,6}[a-z]?\\s+\\d{1,3}[a-z]?\\s+${SUFFIX}\\b\\.?(?:\\s+(?:NW|NE|SW|SE))?`, "i");
const NAMED = new RegExp(`\\b\\d{3,6}[a-z]?\\s+(?:[A-Z][\\w'-]*\\s+){1,3}${SUFFIX}\\b\\.?(?:\\s+(?:NW|NE|SW|SE))?`);
const STREET = { test: (t: string) => NUMBERED.test(t) || NAMED.test(t) };
// A resort unit number next to the resort's name is a full location ("UNIT 131 on the 1st Floor" at
// Grande Rockies), so real unit numbers become Unit 1, Unit 2 in the order they first appear.
const UNIT = /\b(unit)(\s*#?\s*)(\d{3,4})\b/gi;
function renumberUnits(text: string): string {
  const seen = new Map<string, number>();
  return text.replace(UNIT, (_m, word: string, _sp: string, n: string) => {
    if (!seen.has(n)) seen.set(n, seen.size + 1);
    return `${word === "UNIT" ? "UNIT" : "Unit"} ${seen.get(n)}`;
  });
}
function stripAddresses(text: string | null): string | null {
  if (!text) return text;
  text = renumberUnits(text);
  if (!STREET.test(text)) return text;
  return text
    .split("\n")
    .map((line) =>
      STREET.test(line)
        ? line
            .split(/(?<=[.!?])\s+/)
            .filter((s) => !STREET.test(s))
            .join(" ")
        : line,
    )
    .join("\n");
}

// Listings still live in Hospitable that must never show or be bookable here.
// Spruce 1BDRM / 2 BDRM / Joint Listing: no longer managed (Laurice 11-04).
const HIDDEN_PROPERTY_IDS = new Set([
  "82df651d-6a00-4080-9c98-5e32f5eafdf0",
  "4b9a9c23-c661-4521-a072-b58007c5925a",
  "db27abcd-36a5-421c-94d1-916e7925d197",
  // Goldy's (Luxe Escape Duo, Bali Escape, Mediterranean Retreat): no longer managed (Katrina 12-01).
  "6e6fa212-532b-4a1f-bf28-0f4fe28c9769",
  "6ac89369-76b0-40f0-93b5-7df53ced1fb5",
  "93f7bfbc-addd-486e-b9ba-64322e2971c7",
  // Olivia (The Altadore Executive, Calgary): bookings are spotty, keep it off the site (Michael 12-02).
  "549918e1-27a1-4f4f-a71a-9380a410ea4a",
]);

// The finished list (listing copy and cover photo included) is cached as one
// entry, so pages don't re-read ~200 Hospitable responses on every request.
// Bump the key when the shape or naming of the list changes, or old data stays up to an hour.
const loadProperties = async (): Promise<PublicProperty[]> => {
  const raw = await rawProperties();
  const list = raw
    .filter((p) => p.listed && !HIDDEN_PROPERTY_IDS.has(p.id))
    .map(toPublicProperty)
    .filter((p): p is PublicProperty => p !== null)
    .sort((a, b) => a.title.localeCompare(b.title));
  // Hospitable's `picture` is usually Airbnb's small thumbnail on Airbnb's own
  // image host, so the cover is the first full-size photo from the gallery.
  // Not bookable = hidden (MDP 12-01: no homes on the site that can't be booked). Homes we
  // stop managing stay "listed" in Hospitable with every night blocked (Goldy's, Spruce), and
  // the n8n offboarding tool only catches deleted listings, so a home with no open night in
  // the next 6 months is left off. It comes back by itself once dates open.
  const today = new Date().toISOString().slice(0, 10);
  const horizon = new Date(Date.now() + 183 * 86_400_000).toISOString().slice(0, 10);
  const open = new Set<string>();
  let failed = 0;
  const unread: string[] = [];
  // A Vercel build collects page data in several workers, each reading every calendar at once,
  // and Hospitable throttles that (12-13: 25-30 of 94 failed, every deploy refused). So the build
  // reads more slowly, and if reads still fail it keeps those homes instead of failing the deploy:
  // there is no earlier list to fall back on during a build. The hourly refresh tidies them up.
  const building = process.env.NEXT_PHASE === "phase-production-build";
  // Live requests (12-13): the homepage now renders on request, so this list must come back fast
  // even when Hospitable is slow. Outside a build, reads use the short timeout and the whole pass
  // stops after 25 s; any home not read in time is kept, and the list is cached for the hour.
  const deadline = Date.now() + (building ? 10 * 60_000 : 25_000);
  await mapLimit(list, building ? 3 : 8, async (p) => {
    if (Date.now() > deadline) {
      failed++;
      unread.push(p.id);
      return;
    }
    const days = await readYearCalendar(p.id, building).catch(() => null);
    if (!days) {
      failed++;
      unread.push(p.id);
    }
    if (days?.some((d) => d.available && d.date >= today && d.date < horizon)) open.add(p.id);
  });
  // Many failed reads means Hospitable is down or throttling: keep those homes rather than gut
  // the list or leave the site without one (a failed list isn't cached, so every visit would wait).
  if (failed > Math.max(3, list.length * 0.1)) {
    console.warn(`calendar reads failed for ${failed} of ${list.length} homes; keeping them until the hourly refresh`);
    for (const id of unread) open.add(id);
  }
  for (let i = list.length - 1; i >= 0; i--) if (!open.has(list[i].id)) list.splice(i, 1);

  await mapLimit(list, 8, async (p) => {
    if (Date.now() > deadline + 10_000) return;
    const imgs = (await readImages(p.id, building).catch(() => [])).slice(0, 5);
    p.heroImage = imgs[0]?.url ?? null;
    p.cardImages = imgs.map((i) => i.url);
  });
  return list;
};

export const getProperties = cache(
  unstable_cache(loadProperties, ["public-properties-v15"], { revalidate: 3600, tags: [HOSPITABLE_TAG] }),
);

export async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

// --- availability ----------------------------------------------------------

export type StayDay = {
  date: string;
  available: boolean;
  price: number;
  minStay: number;
  noCheckin: boolean;
  noCheckout: boolean;
};

// A year of calendar, from the 1st of this month to 13 months on. The same
// request (and cache entry) serves the booking calendar and date search.
// Starting on the 1st keeps the cache key the same all month, so a stale copy
// is served at once while it refreshes, instead of a cold read every day.
export const getYearCalendar = cache((id: string): Promise<StayDay[]> => readYearCalendar(id, false));

async function readYearCalendar(id: string, patient: boolean): Promise<StayDay[]> {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 13, 1));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const days = await getCalendar(id, iso(start), iso(end), patient);
  return days.map((d) => ({
    date: d.date,
    available: d.status.available,
    price: d.price.amount,
    minStay: d.min_stay,
    noCheckin: d.closed_for_checkin,
    noCheckout: d.closed_for_checkout,
  }));
}

// Can this stay be booked? Every night must be open, the check-in day must
// allow arrival and meet its minimum stay, and the check-out day must allow
// departure. Returns the summed nightly rate (cents, before fees and taxes).
export function checkStay(days: StayDay[], checkin: string, checkout: string): { ok: true; nightly: number; nights: number } | { ok: false } {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const first = byDate.get(checkin);
  if (!first || first.noCheckin) return { ok: false };
  let total = 0;
  let nights = 0;
  for (let d = checkin; d < checkout; d = addDay(d)) {
    const day = byDate.get(d);
    if (!day?.available) return { ok: false };
    total += day.price;
    nights++;
  }
  if (nights < Math.max(1, first.minStay)) return { ok: false };
  if (byDate.get(checkout)?.noCheckout) return { ok: false };
  return { ok: true, nightly: total, nights };
}

function addDay(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export async function getPropertiesInCity(city: CitySlug) {
  return (await getProperties()).filter((p) => p.city === city);
}

// Slugs end in the first 8 characters of the Hospitable id, so a renamed
// listing keeps working: the page redirects to the new slug instead of 404ing.
export async function findPropertyBySlug(slug: string) {
  const m = /-([0-9a-f]{8})$/.exec(slug);
  if (!m) return null;
  const key = m[1];
  return (await getProperties()).find((p) => p.id.startsWith(key)) ?? null;
}

export async function getPropertyById(id: string) {
  return (await getProperties()).find((p) => p.id === id) ?? null;
}

// Airbnb marketing tiles (QR codes, award badges, speed tests) stay on Airbnb only.
const HIDDEN_PHOTOS = new Set(hiddenPhotos.files);
const isHiddenPhoto = (url?: string | null) => Boolean(url && HIDDEN_PHOTOS.has(url.slice(url.lastIndexOf("/") + 1)));
// Stock shots reused across many listings go last, so each home leads with its own photos.
const BACK_PHOTOS = new Set(hiddenPhotos.toBack);
const isBackPhoto = (url: string) => BACK_PHOTOS.has(url.slice(url.lastIndexOf("/") + 1));

export const getImages = cache((id: string): Promise<PublicImage[]> => readImages(id, false));

async function readImages(id: string, patient: boolean): Promise<PublicImage[]> {
  const raw = hasHospitableToken()
    ? await getPropertyImages(id, patient)
    : (FIXTURES.find((f) => f.property.id === id)?.images ?? []);
  return raw
    .filter((img) => !isInstructionImage(img.caption) && !isHiddenPhoto(img.url) && !isHiddenPhoto(img.thumbnail_url))
    .sort((a, b) => Number(isBackPhoto(a.url)) - Number(isBackPhoto(b.url)) || a.order - b.order)
    .map((img) => ({ url: img.url, thumb: img.thumbnail_url, alt: cleanCaption(img.caption) }));
}

export const getReviews = cache(
  async (id: string): Promise<{ reviews: PublicReview[]; total: number; average: number | null }> => {
    const raw = hasHospitableToken()
      ? await getPropertyReviews(id)
      : (FIXTURES.find((f) => f.property.id === id)?.reviews ?? { total: 0, reviews: [] });
    // Only the public review text is used. Private guest feedback and category
    // scores are never read from the payload.
    const reviews = raw.reviews
      .filter((r) => r.public?.rating && r.public.review && r.public.review.trim().length > 0)
      .map((r) => ({
        id: r.id,
        rating: r.public.rating as number,
        text: r.public.review!.trim(),
        date: r.reviewed_at,
        source: platformName(r.platform),
      }));
    const rated = raw.reviews.map((r) => r.public?.rating).filter((n): n is number => typeof n === "number" && n > 0);
    const average = rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 100) / 100 : null;
    return { reviews, total: raw.total, average };
  },
);

// --- mapping ---------------------------------------------------------------

export function toPublicProperty(p: HospitableProperty): PublicProperty | null {
  const city = cityFromName(p.address?.city);
  if (!city) return null;
  // Hospitable's Direct title is a copy of the Airbnb one, so every title is cleaned;
  // a plain name ("Jungle Oasis") passes through unchanged.
  // The full Airbnb title, exactly as guests see it there (MDP 12-01). The web address
  // keeps the short name (homeName) so links stay short and don't change.
  // No emoji or symbols (Katrina 12-01: Airbnb doesn't allow them); each becomes a space.
  const airbnbTitle = (p.public_name || p.name)
    .replace(/[\p{Extended_Pictographic}\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const title = NAMES[p.id] ?? airbnbTitle;
  const shortName = NAMES[p.id] ?? homeName(airbnbTitle);
  const lat = Number(p.address.coordinates?.latitude);
  const lng = Number(p.address.coordinates?.longitude);
  const { summary, highlights } = splitSummary(p.summary);
  return {
    id: p.id,
    slug: `${slugify(shortName)}-${p.id.slice(0, 8)}`,
    city,
    cityName: CITIES[city].name,
    region: CITIES[city].region,
    title,
    summary,
    highlights,
    description: cleanDescription(p.description),
    propertyType: humanize(p.property_type ?? "home"),
    spaceType: spaceTypeOf(p),
    guests: p.capacity?.max ?? 0,
    bedrooms: p.capacity?.bedrooms ?? 0,
    beds: p.capacity?.beds ?? 0,
    bathrooms: p.capacity?.bathrooms ?? 0,
    sleeping: sleepingArrangements(p.room_details ?? []),
    amenities: withTitleHotTub((p.amenities ?? []).map(amenityLabel).filter((a): a is string => a !== null), airbnbTitle),
    checkin: p.checkin,
    checkout: p.checkout,
    petsAllowed: Boolean(p.house_rules?.pets_allowed),
    childrenAllowed: p.house_rules?.children_allowed !== false,
    geo: Number.isFinite(lat) && Number.isFinite(lng) ? { lat: round2(lat), lng: round2(lng) } : null,
    heroImage: null,
    cardImages: [],
    layout: p.parent_child?.type === "parent" ? "whole" : p.parent_child?.type === "child" ? "unit" : null,
    licence: LICENCES[p.id] ?? p.licence ?? null,
    currency: p.currency || "CAD",
  };
}

// What a guest is actually getting, in their words. Several Edmonton houses
// are split into a main-floor unit and a basement suite; only the internal
// listing name says which, so it's read here and only the label is published.
export type SpaceType = "house" | "main" | "basement" | "condo";

export const SPACE_TYPES: Record<SpaceType, string> = {
  house: "Entire house",
  main: "Main floor",
  basement: "Basement suite",
  condo: "Condo or apartment",
};

// What the card and page say about the space. Joint listings say plainly whether
// it's the whole house (every unit, up and down) or one floor (Katrina 12-01).
export function spaceLabel(p: Pick<PublicProperty, "spaceType" | "layout">): string {
  if (p.layout === "whole") return "Whole house, up and down";
  if (p.layout === "unit" && p.spaceType === "main") return "Main floor only";
  if (p.layout === "unit" && p.spaceType === "basement") return "Basement suite only";
  return SPACE_TYPES[p.spaceType];
}

function spaceTypeOf(p: HospitableProperty): SpaceType {
  const names = `${p.name} ${p.public_name ?? ""}`;
  if (/\b(bsmt|basement|lower)\b/i.test(names) || p.property_type === "guest_suite") return "basement";
  if (/\b(main|upper|upstairs)\b/i.test(p.name)) return "main";
  if (["condominium", "serviced_apartment", "loft", "apartment"].includes(p.property_type ?? "")) return "condo";
  return "house";
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// City short-term rental licence or permit number (public; Airbnb shows it too).
// The team types it into some listings ("**License Number: RES-09880");
// data/licences.json fills in or corrects the rest.
const LICENCES: Record<string, string> = licenceList.licences;
// Names the team picked (data/home-names.json); everything else is the cleaned Airbnb title.
const NAMES: Record<string, string> = homeNames.names;
export function findLicence(...texts: (string | null | undefined)[]): string | null {
  for (const t of texts) {
    const m = t?.match(/\b(?:licen[cs]e|permit|registration)\s*(?:number|no\.?|#)?\s*[:#]?\s*([A-Z]{0,6}-?\d[A-Z0-9-]{3,})/i);
    if (m) return m[1].toUpperCase();
  }
  return null;
}

// Airbnb titles are keyword lists ("*5BD Jungle Oasis *HotTub*BBQ*KingBed*Games*Garage").
// On our own site a home goes by its name ("Jungle Oasis"); bedrooms, sleeps and
// amenities sit under it (Michael Stead 11-25). To pick a different name, set a
// plain Direct title in Hospitable (no * | ! or emoji): it passes through as is.
const FEATURE = /\b(king|queen|twin|bed|beds|hot ?tub|wifi|wi-fi|netflix|nflx|bbq|garage|ac|a\/c|sleeps|patio|fireplace|pool|sauna|parking|clean|long stays?)\b/i;
// A hot tub named in the listing title but missing from Hospitable's amenity list (Botanical Retreat,
// 12-04) still counts, so the Hot tub filter and the home's amenities find it. Titles advertise the
// home's own hot tub; descriptions also mention resort or neighbourhood ones, so they're not read.
function withTitleHotTub(amenities: string[], title: string) {
  return !amenities.includes("Hot tub") && /hot\s*tub|jacuzzi/i.test(title) ? [...amenities, "Hot tub"] : amenities;
}

export function homeName(title: string): string {
  const parts = title
    .split(/[*|★☆✓✔⚡✨❤♥•✦‣!]+|\p{Extended_Pictographic}+|\s[-–—]\s(?!\d)/u)
    .map((s) => s.replace(/\(Lumos\)/i, "").replace(/\s+-\s+\d.*$/, "").replace(/\s+/g, " ").trim())
    .filter((s) => s && !/^(brand\s+)?new$|^clean$|^sanitized$/i.test(s));
  const tidy = (s: string) =>
    s
      .replace(/^(brand\s+)?new\s+/i, "")
      .replace(/^\d+\s*(b|bd|br|bdr|bdrm|bed|bedroom)s?\b\.?\s*/i, "")
      .replace(/\s+w\/.*$/i, "")
      .trim();
  let name = tidy(parts[0] ?? "");
  // "Luxury 3BDRM*Chic Mountain Escape": the first part is only a size, so the name comes
  // next, unless the next part is a feature ("Bright 2 BDRM*King Bed": keep "Bright 2-Bedroom").
  if (/^\w+\s+\d+\s*b\w*$/i.test(name)) {
    const next = tidy(parts[1] ?? "");
    name = next && !FEATURE.test(next) ? next : name.replace(/\s*(\d+)\s*(?:b|bd|br|bdr|bdrm|bed|bedroom)s?\b\.?/i, " $1-Bedroom");
  }
  return name.length >= 3 ? name : cleanTitle(title);
}

function cleanTitle(name: string) {
  return name
    .replace(/[★☆✓✔⚡✨❤♥️•✦‣]+/gu, " · ")
    .replace(/^\s*[·\s]*NEW\b\s*/i, "")
    .replace(/#\d+[A-Z]?\s*(&\s*#\d+[A-Z]?)?/g, "")
    .replace(/[*|]+/g, " · ")
    .replace(/\s*-\s+|\s+-\s*/g, " · ")
    .replace(/\s*·\s*(·\s*)+/g, " · ")
    .replace(/^[\s·]+|[\s·!]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .split("-")
    .slice(0, 8)
    .join("-");
}

// The Hospitable summary is a headline, a "What we offer" checklist and a sign-off.
function splitSummary(text: string | null) {
  const summary: string[] = [];
  const highlights: string[] = [];
  for (const raw of (text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[✔✓•‣·-]/.test(line)) highlights.push(line.replace(/^[✔✓•‣·-]+\s*/, ""));
    else if (!/^what we offer/i.test(line) && !/book your .* (now|today)/i.test(line)) summary.push(line);
  }
  return { summary, highlights };
}

// The listing text was written for Airbnb: drop the booking disclaimer, the
// policies block (it references Airbnb's checkout and insurance) and any line
// that mentions a platform. AI-rewritten direct-booking copy will replace this.
function cleanDescription(text: string | null): string[] {
  if (!text) return [];
  const cut = text.split(/\n[^\n]*IMPORTANT NOTES/i)[0];
  return cut
    .split(/\n{2,}/)
    .map((block) =>
      block
        .split("\n")
        .filter((l) => !/airbnb|vrbo|booking\.com|by booking, you're confirming/i.test(l))
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
}

function isInstructionImage(caption: string | null) {
  return Boolean(caption && /\bQR\b|award tag/i.test(caption));
}

function cleanCaption(caption: string | null) {
  return (caption ?? "").replace(/\s+/g, " ").trim();
}

function platformName(p: string) {
  return ({ airbnb: "Airbnb", booking: "Booking.com", homeaway: "Vrbo", direct: "Direct" } as Record<string, string>)[p] ?? "Guest";
}

function humanize(s: string) {
  const t = s.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const BED_NAMES: Record<string, string> = {
  king_bed: "king bed",
  queen_bed: "queen bed",
  double_bed: "double bed",
  single_bed: "single bed",
  sofa_bed: "sofa bed",
  bunk_bed: "bunk bed",
  twin_bed: "twin bed",
  futon: "futon",
  air_mattress: "air mattress",
  crib: "crib",
};

function sleepingArrangements(rooms: NonNullable<HospitableProperty["room_details"]>) {
  let bedroom = 0;
  const out: string[] = [];
  for (const room of rooms) {
    if (!room.beds?.length) continue;
    const beds = room.beds
      .map((b) => `${b.quantity > 1 ? `${b.quantity} ` : ""}${BED_NAMES[b.type] ?? humanize(b.type).toLowerCase()}${b.quantity > 1 ? "s" : ""}`)
      .join(", ");
    const label = room.type === "bedroom" ? `Bedroom ${++bedroom}` : humanize(room.type);
    out.push(`${label}: ${beds}`);
  }
  return out;
}

// Hospitable amenity codes worth showing, in a guest's words. Codes not listed
// here (cleaning products, hangers, ...) are left out on purpose.
const AMENITIES: Record<string, string> = {
  jacuzzi: "Hot tub",
  hot_tub: "Hot tub",
  sauna: "Sauna",
  pool: "Pool",
  gym: "Gym",
  exercise_equipment: "Gym",
  fireplace: "Fireplace",
  fire_pit: "Fire pit",
  bbq: "BBQ",
  bbq_area: "BBQ",
  ac: "Air conditioning",
  wifi: "Fast WiFi",
  wireless_internet: "Fast WiFi",
  tv: "Smart TV",
  kitchen: "Full kitchen",
  dishwasher: "Dishwasher",
  coffee_maker: "Coffee maker",
  blender: "Blender",
  rice_maker: "Rice cooker",
  washer: "Washer",
  dryer: "Dryer",
  free_parking: "Free parking",
  free_on_premise_parking: "Free parking",
  garage: "Garage",
  patio: "Patio",
  patio_or_belcony: "Balcony",
  garden_or_backyard: "Backyard",
  laptop_friendly_workspace: "Workspace",
  long_term_stays_allowed: "Long stays welcome",
  high_chair: "High chair",
  crib: "Crib",
  pack_n_play_travel_crib: "Pack 'n play",
  board_games: "Board games",
  elevator: "Elevator",
  resort_access: "Resort amenities",
  room_darkening_shades: "Blackout shades",
  ev_charger: "EV charger",
};

function amenityLabel(code: string) {
  return AMENITIES[code] ?? null;
}

export function uniqueAmenities(list: string[]) {
  return [...new Set(list)];
}
