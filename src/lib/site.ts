// One brand on both sites: Pique Properties (MDP 12-01, after Katrina found
// "Pique Lifestyle" confusing). piquelifestyle.com is only this site's address.
/** The picture links to the home page, a city page or a policy page show in Slack, iMessage, Facebook and AI answers (the home page's hero). */
export const SHARE_IMAGE = {
  url: "https://assets.hospitable.com/property_images/1168688/Q3aNNWn45WWV5Mm8Lp19mW2EaDB1jtW9N4PNaHRO.jpg",
  width: 1440,
  height: 960,
  alt: "Balcony at sunset facing the Three Sisters mountains in Canmore, at a Pique Properties home",
};

export const SITE = {
  name: "Pique Properties",
  shortName: "Pique Properties",
  legalName: "Pique Properties Inc.",
  tagline: "Design-forward stays in Edmonton, Canmore, Calgary and Kelowna",
  description:
    "Book Pique Properties homes directly: hot tubs, saunas, mountain views and city stays across Edmonton, Canmore, Calgary and Kelowna, with live pricing, no platform service fee and a local team on call.",
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "https://piquelifestyle.com").replace(/\/$/, ""),
  locale: "en_CA",
  // Main line for calls and texts (from piquelifestyle.com).
  phone: { e164: "+17802300267", display: "1-780-230-0267" },
  email: "info@piquepropertiesinc.com",
  ownerSite: "https://piqueproperties.com",
  socials: [
    { name: "Instagram", url: "https://www.instagram.com/piquepropertiesinc/" },
    { name: "Facebook", url: "https://www.facebook.com/PiqueProperties" },
  ],
};

// Track record, same figures and sources as the owner site (pique-management
// src/content/stats.ts, Positioning Brief Oct 28). Exact counts; ratings to one
// decimal, rounded down. These are the fallback: the pages show live figures
// from getStats() (src/lib/stats.ts).
export const STATS = {
  since: 2018,
  stays: 11494, // Hospitable, Oct 2018 to Oct 14 2026
  airbnb: { rating: 4.8, reviews: 9867 },
  google: { rating: 4.8, reviews: 563 },
  asOf: "November 20, 2026",
};

export type CitySlug = "edmonton" | "canmore" | "calgary" | "kelowna";

export const CITIES: Record<
  CitySlug,
  { name: string; region: string; headline: string; intro: string; hero?: string }
> = {
  edmonton: {
    name: "Edmonton",
    region: "Alberta",
    headline: "Edmonton stays with room to breathe",
    intro:
      "Private hot tubs, barrel saunas, king beds and garages for winter. Homes and suites near Whyte Avenue, West Edmonton Mall, downtown and the river valley, for families, teams and longer work stays.",
  },
  canmore: {
    name: "Canmore",
    region: "Alberta",
    headline: "Canmore, in the heart of the Rockies",
    intro:
      "Resort condos and mountain homes minutes from downtown Canmore and Banff National Park. Pools, hot tubs, fireplaces and balconies facing the Three Sisters.",
  },
  calgary: {
    name: "Calgary",
    region: "Alberta",
    headline: "Calgary, close to everything",
    intro: "Comfortable, well-equipped homes in Calgary, an hour from the mountains.",
  },
  kelowna: {
    name: "Kelowna",
    region: "British Columbia",
    headline: "Kelowna, in the Okanagan",
    intro: "Lake views, a heated pool and hot tub in the heart of the Okanagan, close to wineries, beaches and Okanagan Lake.",
  },
};

// "Edmonton, Canmore, Calgary and Kelowna"
export const CITY_LIST = (() => {
  const n = Object.values(CITIES).map((c) => c.name);
  return `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
})();

export function cityFromName(name: string | null | undefined): CitySlug | null {
  const key = (name ?? "").trim().toLowerCase();
  return key in CITIES ? (key as CitySlug) : null;
}
