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

// `patient` is for the background build of the home list, which reads ~100 calendars at once and
// would drop a home on a lost read: up to 3 retries, waiting what Hospitable asks (max 10 s).
// Everything a guest is waiting on (a page, a card price, the booking box) gets one short retry,
// and every attempt is cut off after 8 s (12 s for a quote), so a throttled Hospitable can't
// hold a page for a minute (audit 12-03).
async function call<T>(
  path: string,
  init: RequestInit & { next?: { revalidate?: number | false; tags?: string[] } } = {},
  opts: { patient?: boolean; retryPost?: boolean; noRetry429?: boolean } = {},
): Promise<T> {
  const token = process.env.HOSPITABLE_API_TOKEN;
  if (!token) throw new Error("HOSPITABLE_API_TOKEN is not set");
  const isGet = (init.method ?? "GET") === "GET";
  // While Vercel builds the site every page is prerendered at once, so every read is patient then.
  const patient = opts.patient || process.env.NEXT_PHASE === "phase-production-build";
  // The background build waits up to 30 s a read (it reads ~100 calendars at once and Hospitable
  // slows down under that); a guest-facing read gives up after 8 s, a quote after 12 s.
  const timeout = patient ? 30_000 : isGet ? 8_000 : 12_000;
  const send = () =>
    fetch(`${BASE}${path}`, {
      ...init,
      signal: AbortSignal.timeout(timeout),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...init.headers,
      },
    });
  // A quote (POST) is only retried for the background price list (retryPost): nobody is waiting on it.
  const retries = isGet ? (patient ? 3 : 1) : opts.retryPost ? 3 : 0;
  const maxWait = patient || opts.retryPost ? 10_000 : 2_000;
  // Reads are retried when Hospitable throttles (429), hiccups (5xx) or times out. Quotes (POST) never are.
  let res: Response | null = null;
  for (let attempt = 0; ; attempt++) {
    let failure: unknown = null;
    try {
      res = await send();
    } catch (e) {
      failure = e;
      res = null;
    }
    const retryable = !res || (res.status === 429 && !opts.noRetry429) || res.status >= 500;
    if (!retryable || attempt >= retries) {
      if (!res) throw failure;
      break;
    }
    const wait = Math.min((res && Number(res.headers.get("retry-after")) * 1000) || (attempt + 1) * 2000, maxWait);
    await new Promise((r) => setTimeout(r, wait));
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const err = new HospitableError(res.status, `${init.method ?? "GET"} ${path} -> ${res.status} ${body.slice(0, 300)}`);
    const ra = Number(res.headers.get("retry-after"));
    if (ra > 0) err.retryAfterMs = Math.min(ra, 900) * 1000;
    throw err;
  }
  return (await res.json()) as T;
}

export class HospitableError extends Error {
  retryAfterMs?: number;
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
      { patient: true },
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
    const res = await call<{ data: HospitableListingCopy }>(`/properties/${uuid}/details`, cached, { patient: true });
    return res.data ?? null;
  } catch (e) {
    console.warn("property details unavailable", uuid, e instanceof Error ? e.message.slice(0, 120) : e);
    return null;
  }
}

export async function getPropertyImages(uuid: string, patient = false): Promise<HospitableImage[]> {
  const res = await call<{ data: HospitableImage[] }>(`/properties/${uuid}/images`, cached, { patient });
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
export async function getCalendar(uuid: string, start: string, end: string, patient = false): Promise<HospitableCalendarDay[]> {
  const res = await call<{ data: { days: HospitableCalendarDay[] } }>(
    `/properties/${uuid}/calendar?start_date=${start}&end_date=${end}`,
    { next: { revalidate: 300, tags: [HOSPITABLE_TAG] } },
    { patient },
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
  opts: { background?: boolean } = {},
): Promise<HospitableQuote> {
  // After Hospitable says "Too Many Attempts" (429) this server stops asking for quotes until the
  // wait is over, instead of retrying into the limit (12-09: retries kept the whole team locked out
  // and no price showed anywhere on the site).
  if (Date.now() < quotesPausedUntil) {
    throw new HospitableError(429, "Quotes paused after Hospitable's rate limit");
  }
  try {
    const res = await call<{ data: HospitableQuote }>(
      `/properties/${uuid}/quote`,
      { method: "POST", body: JSON.stringify(input), cache: "no-store" },
      { retryPost: opts.background, noRetry429: true },
    );
    return res.data;
  } catch (e) {
    if (e instanceof HospitableError && e.status === 429) {
      quotesPausedUntil = Date.now() + (e.retryAfterMs ?? 120_000);
    }
    throw e;
  }
}

let quotesPausedUntil = 0;
