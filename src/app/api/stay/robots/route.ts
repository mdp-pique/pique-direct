// robots.txt for stay.piquelifestyle.com: the guest guides are private, keep every crawler out.
export function GET() {
  return new Response("User-agent: *\nDisallow: /\n", {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" },
  });
}
