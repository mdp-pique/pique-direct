import type { NextConfig } from "next";

// Pages of the old HighLevel site on piquelifestyle.com (its sitemap, 12-03). permanent = 308,
// which Google treats like a 301. Add any other indexed URL Search Console reports as 404.
const REDIRECTS: [string, string][] = [
  ["/home", "/"],
  ["/about-us", "/about"],
  ["/privacypolicy", "/privacy"],
  ["/termsandconditions", "/terms"],
  ["/contact-us", "/contact"],
  ["/blogs", "/"],
  ["/blogs/:path*", "/"],
  ["/maintenance", "/"],
];

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const STAY_HOST = { type: "host" as const, value: "stay.piquelifestyle.com" };

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [{ protocol: "https", hostname: "assets.hospitable.com" }],
  },
  async redirects() {
    return REDIRECTS.map(([source, destination]) => ({ source, destination, permanent: true }));
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/:path*", has: [STAY_HOST], headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] },
    ];
  },
  // House manuals (MDP 12-12): stay.piquelifestyle.com/{slug} is the guest guide for one
  // home; nothing else of the booking site is served on that host, and none of it is indexed.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/robots.txt", has: [STAY_HOST], destination: "/api/stay/robots" },
        { source: "/api/stay/:path*", has: [STAY_HOST], destination: "/api/stay/:path*" },
        { source: "/:slug", has: [STAY_HOST], destination: "/api/stay/manual/:slug" },
        { source: "/", has: [STAY_HOST], destination: "/api/stay/manual/home" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
