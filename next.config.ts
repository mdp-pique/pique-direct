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

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [{ protocol: "https", hostname: "assets.hospitable.com" }],
  },
  async redirects() {
    return REDIRECTS.map(([source, destination]) => ({ source, destination, permanent: true }));
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
