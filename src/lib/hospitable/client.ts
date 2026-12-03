import "server-only";
import type {
  HospitableCalendarDay,
  HospitableImage,
  HospitableProperty,
  HospitableQuote,
  HospitableReview,
} from "./types";

const BASE = "https://public.api.hospitable.com/v2";

// Every cached Hospitable read carries this tag, so POST /api/revalidate can
// refresh the whole site at once (e.g. from a Hospitable webhook).
export const HOSPITABLE_TAG = "hospitable";

// Listing content changes rarely; an hour keeps pages fresh without hammering the API.
const CONTENT_REVALIDATE = 3600;

export function hasHospitableToken() {
  return Boolean(process.env.HOSPITABLE_API_TOKEN);
}

async function call<T>(
  path: string,
  init: RequestInit & { next?: { revalidate?: number | false; tags?: string[] } } = {},
): Promise<T> {
  const token = process.env.HOSPITABLE_API_TOKEN;
  if (!token) throw new Error("HOSPITABLE_API_TOKEN is not set");
  const send = () =>
    fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...init.headers,
      },
    });
  let res = await send();
  // Reads are retried when Hospitable throttles (429) or hiccups (5xx): a build reads ~100
  // calendars at once, and a lost read would drop that home from the site (12-03).
  for (let attempt = 1; attempt <= 3 && (init.method ?? "GET") === "GET" && (res.status === 429 || res.status >= 500); attempt++) {
    const wait = Math.min(Number(res.headers.get("retry-after")) * 1000 || attempt * 2000, 10_000);
    await new Promise((r) => setTimeout(r, wait));
    res = await send();
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new HospitableError(res.status, `${init.method ?? "GET"} ${path} -> ${res.status} ${body.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

export class HospitableError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const cached = { next: { revalidate: CONTENT_REVALIDATE, tags: [HOSPITABLE_TAG] } };

export async function listProperties(): Promise<HospitableProperty[]> {
  const out: HospitableProperty[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await call<{ data: HospitableProperty[]; meta?: { last_page?: number } }>(
      `/properties?per_page=100&page=${page}`,
      cached,
    );
    out.push(...res.data);
    if (!res.meta?.last_page || page >= res.meta.last_page) break;
  }
  return out;
}

// Per-channel listing copy (Hospitable "property details": a team default plus
// overrides per platform). Only the public copy fields are typed: the same
// response also carries the house manual, wifi and directions, never read here.
type ChannelText = { default: string | null; overrides?: Partial<Record<"direct" | "airbnb" | "booking" | "vrbo" | "agoda", string | null>> };
export type HospitableListingCopy = {
  public_name?: ChannelText;
  summary?: ChannelText;
  space_overview?: ChannelText;
  neighborhood_overview?: ChannelText;
  transit?: ChannelText;
};

// Null when the endpoint isn't available; callers keep the plain property text.
export async function getPropertyCopy(uuid: string): Promise<HospitableListingCopy | null> {
  try {
    const res = await call<{ data: HospitableListingCopy }>(`/properties/${uuid}/details`, cached);
    return res.data ?? null;
  } catch (e) {
    console.warn("property details unavailable", uuid, e instanceof Error ? e.message.slice(0, 120) : e);
    return null;
  }
}

export async function getPropertyImages(uuid: string): Promise<HospitableImage[]> {
  const res = await call<{ data: HospitableImage[] }>(`/properties/${uuid}/images`, cached);
  return res.data;
}

export async function getPropertyReviews(
  uuid: string,
): Promise<{ reviews: HospitableReview[]; total: number }> {
  const res = await call<{ data: HospitableReview[]; meta?: { total?: number } }>(
    `/properties/${uuid}/reviews?per_page=100`,
    cached,
  );
  return { reviews: res.data, total: res.meta?.total ?? res.data.length };
}

// Availability and prices move all day, so they are cached for minutes, not hours.
export async function getCalendar(uuid: string, start: string, end: string): Promise<HospitableCalendarDay[]> {
  const res = await call<{ data: { days: HospitableCalendarDay[] } }>(
    `/properties/${uuid}/calendar?start_date=${start}&end_date=${end}`,
    { next: { revalidate: 300, tags: [HOSPITABLE_TAG] } },
  );
  return res.data.days;
}

// A quote prices a stay with Hospitable Direct's rules (rates, discounts, fees,
// taxes, min stay) and returns the Hospitable checkout link for it.
export async function createQuote(
  uuid: string,
  input: {
    checkin_date: string;
    checkout_date: string;
    guests: { adults: number; children?: number; infants?: number; pets?: number };
    promo_code?: string;
  },
): Promise<HospitableQuote> {
  const res = await call<{ data: HospitableQuote }>(`/properties/${uuid}/quote`, {
    method: "POST",
    body: JSON.stringify(input),
    cache: "no-store",
  });
  return res.data;
}
