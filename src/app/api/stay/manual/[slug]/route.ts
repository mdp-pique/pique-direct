import { esc, getManual, inline, md, PHONE, type Manual, type ManualBlock } from "@/lib/manual";
import { getImages, getPropertyById } from "@/lib/properties";

// The guest guide, served on stay.piquelifestyle.com/{slug} (rewrite in next.config.ts).
// A whole page from a route handler so it carries none of the booking site's header, chat
// or tracking. Built for phones (MDP 12-13): photo header, quick facts, Call / Text, a
// bottom tab bar, expandable rows. Readable without JavaScript: every group is on the
// page and the tab bar jumps to it; with JavaScript one group shows at a time.
export const revalidate = 60;

const HEAD_NOINDEX = { "X-Robots-Tag": "noindex, nofollow, noarchive" };

// The bottom bar holds five places; the seven content tabs fold into them.
const GROUPS: { key: string; label: string; icon: string; tabs: string[] }[] = [
  { key: "stay", label: "Stay", icon: "house", tabs: ["welcome", "arrival"] },
  { key: "home", label: "Home", icon: "sofa", tabs: ["home", "rules"] },
  { key: "checkout", label: "Check-out", icon: "door", tabs: ["checkout"] },
  { key: "area", label: "Nearby", icon: "compass", tabs: ["area"] },
  { key: "help", label: "Help", icon: "buoy", tabs: ["help"] },
];

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const url = new URL(req.url);
  let manual: Manual | null = null;
  try {
    manual = await getManual(slug);
  } catch {
    return html(page("Guide unavailable", empty("We couldn't load this guide", "Please try again in a minute.")), 503);
  }
  if (!manual) return html(page("Guide not found", empty("Guide not found", "Check the link in your booking messages.")), 404);
  let photo: string | null = null;
  if (manual.hospitable_id) {
    try {
      // Homes left off the booking site (no open nights) still get their first photo.
      photo = (await getPropertyById(manual.hospitable_id))?.heroImage ?? (await getImages(manual.hospitable_id))[0]?.url ?? null;
    } catch {
      photo = null;
    }
  }
  return html(page(`${manual.name} · Guest guide`, body(manual, slug, url.searchParams.get("out"), photo)), 200);
}

function html(s: string, status: number) {
  return new Response(s, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": status === 200 ? "public, s-maxage=60, stale-while-revalidate=300" : "no-store",
      ...HEAD_NOINDEX,
    },
  });
}

function empty(title: string, line: string) {
  return `<main class="empty"><div class="mark">${icon("house")}</div><h1>${esc(title)}</h1><p>${esc(line)}</p>${contactButtons()}</main>`;
}

// ---- page ----------------------------------------------------------------------------

function body(m: Manual, slug: string, out: string | null, photo: string | null) {
  const f = m.facts ?? {};
  const groups = GROUPS.filter((g) => g.key === "checkout" || g.key === "help" || m.blocks.some((b) => g.tabs.includes(b.tab)));
  const label = (tab: string) => m.tabs.find((t) => t.key === tab)?.label ?? tab;

  const hero = `<header class="hero${photo ? "" : " plain"}">${photo ? `<img src="${esc(photo)}" alt="" fetchpriority="high">` : ""}
<div class="hero-in"><p class="brand">Pique Properties</p><p class="kicker">Guest guide${m.city ? ` · ${esc(m.city)}` : ""}</p><h1>${esc(m.name)}</h1></div></header>`;

  const facts = `<div class="facts" role="list">
${fact("clock", "Check-in", f.checkin_time ?? "4:00 PM")}${fact("door", "Check-out", f.checkout_time ?? "10:00 AM")}${fact("moon", "Quiet hours", (f.quiet_hours ?? "10 PM to 7 AM").replace(" to ", "–"))}
</div>${contactButtons()}`;

  const sections = groups
    .map((g) => {
      let inner = "";
      if (g.key === "stay") inner += facts;
      for (const tab of g.tabs) {
        const blocks = m.blocks.filter((b) => b.tab === tab);
        if (!blocks.length) continue;
        if (g.key === "checkout") {
          inner += checkoutList(blocks);
          continue;
        }
        const intro = blocks.filter((b) => !b.title);
        const rows = blocks.filter((b) => b.title);
        inner += intro.map((b) => `<div class="intro">${md(b.body)}</div>`).join("");
        if (rows.length) {
          inner += `<h2 class="label">${esc(label(tab))}</h2><div class="list">${rows.map((b) => row(b, rows.length <= 1)).join("")}</div>`;
        }
      }
      if (g.key === "checkout") inner += checkoutForm(slug, out);
      if (g.key === "help") inner = helpTop() + inner;
      return `<section id="${g.key}" data-group="${g.key}" aria-label="${esc(g.label)}">${inner}</section>`;
    })
    .join("");

  const nav = `<nav class="bar" aria-label="Guide"><div class="bar-in">${groups
    .map((g) => `<a href="#${g.key}" data-go="${g.key}">${icon(g.icon)}<span>${esc(g.label)}</span></a>`)
    .join("")}</div></nav>`;

  return `<div class="app">${hero}<main>${sections}<p class="foot">Pique Properties · <a href="https://piquelifestyle.com" target="_blank" rel="noopener">piquelifestyle.com</a></p></main></div>${nav}`;
}

function fact(ic: string, k: string, v: string) {
  return `<div class="fact" role="listitem">${icon(ic)}<span class="fk">${esc(k)}</span><span class="fv">${esc(v)}</span></div>`;
}

function contactButtons() {
  return `<div class="cta"><a class="btn" href="tel:${PHONE.e164}">${icon("phone")}Call us</a><a class="btn" href="sms:${PHONE.e164}">${icon("chat")}Text us</a></div>`;
}

function row(b: ManualBlock, open: boolean) {
  const preview = plain(b.body).slice(0, 90);
  return `<details class="row"${open ? " open" : ""}><summary><span class="ic">${icon(iconFor(b.title ?? ""))}</span><span class="rt"><span class="rh">${esc(b.title ?? "")}</span><span class="rp">${esc(preview)}</span></span><span class="chev" aria-hidden="true"></span></summary><div class="rb">${md(b.body)}</div></details>`;
}

function plain(s: string) {
  return s
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#>`]/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function checkoutList(blocks: ManualBlock[]) {
  let items = "";
  let intro = "";
  for (const b of blocks) {
    for (const line of b.body.split("\n")) {
      const t = line.trim();
      if (!t) continue;
      if (/^[-•]\s+/.test(t)) {
        const text = t.replace(/^[-•]\s+/, "");
        const key = `${b.id.slice(0, 8)}-${items.split("<li").length - 1}`;
        items += `<li><label><input type="checkbox" data-tick="${key}"><span class="box" aria-hidden="true"></span><span class="tt">${inline(text)}</span></label></li>`;
      } else if (!intro) {
        intro = t;
      }
    }
  }
  return `<div class="co-head"><h2>Before you go</h2>${intro ? `<p>${inline(intro)}</p>` : ""}<div class="prog"><div class="bar-fill" style="width:0%"></div></div><p class="count" aria-live="polite"></p></div><ul class="ticks">${items}</ul>`;
}

function checkoutForm(slug: string, out: string | null) {
  if (out === "1") {
    return `<div class="done" role="status"><div class="mark">${icon("check")}</div><h2>Thanks, safe travels!</h2><p>We've let the team know you've checked out. We hope to host you again.</p></div>`;
  }
  const err = out === "err" ? `<p class="err" role="alert">That didn't go through. Please try again, or send us a message in your booking app.</p>` : "";
  return `<form class="out" method="post" action="/api/stay/checkout">
<h2>All done?</h2><p class="sub">Let us know you've left so the cleaners can start.</p>${err}
<input type="hidden" name="slug" value="${esc(slug)}">
<label><span>Your name <em>optional</em></span><input name="name" maxlength="80" autocomplete="name"></label>
<label><span>Anything we should know? <em>optional</em></span><textarea name="note" maxlength="1000" rows="3" placeholder="Something broken, left behind or running low"></textarea></label>
<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<button type="submit">${icon("check")}We've checked out</button>
</form>`;
}

function helpTop() {
  return `<div class="help-top"><h2>We're here to help</h2><p>Message us in your booking app any time, or call or text.</p>${contactButtons()}
<a class="sos" href="tel:911">${icon("alert")}<span><strong>Emergency? Call 911 first</strong><small>Fire, gas smell, flooding, injury or break-in. Then let us know.</small></span></a></div>`;
}

// ---- icons ---------------------------------------------------------------------------

function iconFor(title: string): string {
  const t = title.toLowerCase();
  const map: [RegExp, string][] = [
    [/door|code|key|lock|arriv|finding|getting in/, "key"],
    [/park|garage|car/, "car"],
    [/check-in|check-out|time/, "clock"],
    [/layout|bed|sleep|room/, "bed"],
    [/kitchen|coffee|cook|dish/, "cup"],
    [/heat|fire|a\/c|air|temperature|warm/, "flame"],
    [/laundry|wash/, "shirt"],
    [/hot tub|pool|sauna|plunge|spa/, "waves"],
    [/yard|bbq|patio|deck|outdoor|garden/, "sun"],
    [/famil|kid|baby|child|crib|pack/, "heart"],
    [/wifi|tv|stream|internet/, "wifi"],
    [/towel|linen|essential|supplies/, "sparkle"],
    [/garbage|trash|recycl|bin/, "trash"],
    [/wildlife|pet|dog|bear/, "paw"],
    [/getting around|transit|bus|taxi|uber/, "bus"],
    [/things to do|see|explore|activit/, "compass"],
    [/neighbour|area|nearby|local/, "pin"],
    [/rule/, "list"],
    [/review|stay\?|feedback/, "star"],
    [/need|help|emergenc/, "buoy"],
  ];
  return map.find(([re]) => re.test(t))?.[1] ?? "info";
}

const ICONS: Record<string, string> = {
  house: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  sofa: '<path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><path d="M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2z"/><path d="M5 18v2M19 18v2"/>',
  door: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M3 21h18"/><circle cx="14.5" cy="12" r="1"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  buoy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M16 6l3 3M14 8l2 2"/>',
  car: '<path d="M5 17h14M3 17v-4l2-5h14l2 5v4"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/><path d="M3 13h18"/>',
  bed: '<path d="M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="11" r="2"/>',
  cup: '<path d="M4 8h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 2v3M12 2v3"/>',
  flame: '<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-3 3-5 5-5 8a7 7 0 0 0 7 7z"/>',
  shirt: '<path d="M8 3 3 6l2 5 3-1v11h8V10l3 1 2-5-5-3a4 4 0 0 1-8 0z"/>',
  waves: '<path d="M2 7c2 0 2-1.5 4-1.5S8 7 10 7s2-1.5 4-1.5S16 7 18 7s2-1.5 4-1.5M2 13c2 0 2-1.5 4-1.5S8 13 10 13s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5M2 19c2 0 2-1.5 4-1.5S8 19 10 19s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  paw: '<circle cx="6" cy="10" r="2"/><circle cx="18" cy="10" r="2"/><circle cx="9.5" cy="5.5" r="2"/><circle cx="14.5" cy="5.5" r="2"/><path d="M12 12c-3 0-5 3.5-5 6a2.5 2.5 0 0 0 3.5 2.3c1-.4 2-.4 3 0A2.5 2.5 0 0 0 17 18c0-2.5-2-6-5-6z"/>',
  bus: '<rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 18v3M16 18v3"/><circle cx="8" cy="14.5" r=".8"/><circle cx="16" cy="14.5" r=".8"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  star: '<path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.3-5.5-3-5.5 3 1-6.3L3 9.7l6.2-.9z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
};

function icon(name: string) {
  return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.info}</svg>`;
}

// ---- styles and script ---------------------------------------------------------------

const CSS = `
:root{--bg:#f4f4f1;--card:#fff;--ink:#1c2220;--soft:#5f6965;--rule:#e3e5df;--river:#163a33;--river2:#22524a;--tint:#e6eeeb;--larch:#b08a3e;--on:#fff;--sos:#a3261b;--sostint:#fbeceb;--shadow:0 1px 2px rgba(20,30,28,.06),0 8px 24px rgba(20,30,28,.06)}
@media (prefers-color-scheme:dark){:root{--bg:#121516;--card:#1b1f20;--ink:#eceeec;--soft:#a2aaa7;--rule:#2a2f30;--river:#7fb3a7;--river2:#9cc0b9;--tint:#1f2c29;--larch:#d0a955;--on:#0f1413;--sos:#ff8f84;--sostint:#2c1b1a;--shadow:none}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Geist,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-text-size-adjust:100%}
.app{max-width:480px;margin:0 auto;min-height:100vh;padding-bottom:calc(84px + env(safe-area-inset-bottom))}
@media (min-width:520px){body{background:#dfe3de}.app{background:var(--bg);box-shadow:0 0 0 1px var(--rule)}}
@media (min-width:520px) and (prefers-color-scheme:dark){body{background:#0a0c0c}}
a{color:var(--river2)}
.i{width:22px;height:22px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
h1,h2{font-family:Fraunces,Georgia,serif;font-weight:600;letter-spacing:-.01em;margin:0}

.hero{position:relative;height:min(46vh,340px);min-height:240px;overflow:hidden;background:#163a33;color:#fff}
.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.hero:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.35) 0%,rgba(0,0,0,0) 30%,rgba(0,0,0,0) 45%,rgba(8,20,17,.82) 100%)}
.hero.plain{height:220px;min-height:0;background:radial-gradient(120% 90% at 10% 0%,#2b6a5c 0%,#163a33 60%)}
.hero.plain:after{display:none}
.hero-in{position:absolute;z-index:1;left:0;right:0;bottom:0;top:0;display:flex;flex-direction:column;justify-content:flex-end;padding:calc(14px + env(safe-area-inset-top)) 20px 44px}
.brand{position:absolute;top:calc(14px + env(safe-area-inset-top));left:20px;margin:0;font:600 12px/1 Geist,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;background:rgba(255,255,255,.16);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:8px 12px;border-radius:999px}
.kicker{margin:0 0 6px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;opacity:.9}
.hero h1{font-size:34px;line-height:1.08;text-wrap:balance;text-shadow:0 1px 12px rgba(0,0,0,.25)}

main{position:relative;z-index:2;margin-top:-24px;background:var(--bg);border-radius:24px 24px 0 0;padding:20px 16px 8px}
section{animation:in .22s ease-out}
@keyframes in{from{opacity:.4;transform:translateY(6px)}to{opacity:1;transform:none}}
.js section[hidden]{display:none}

.facts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 12px}
.fact{background:var(--card);border-radius:16px;padding:12px 10px;display:flex;flex-direction:column;gap:2px;box-shadow:var(--shadow);border:1px solid var(--rule)}
.fact .i{color:var(--river2);width:20px;height:20px;margin-bottom:4px}
.fk{font-size:12px;color:var(--soft)}.fv{font-weight:600;font-size:15px;line-height:1.25}
.cta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 20px}
.btn{display:flex;align-items:center;justify-content:center;gap:8px;min-height:50px;border-radius:14px;background:var(--river);color:var(--on);text-decoration:none;font-weight:600;font-size:16px}
.btn+.btn{background:var(--tint);color:var(--river)}
.btn .i{width:20px;height:20px}

.intro{background:var(--card);border:1px solid var(--rule);border-radius:18px;padding:16px 18px;margin:0 0 20px;box-shadow:var(--shadow)}
.intro p{margin:0 0 10px}.intro p:last-child{margin:0}
.label{font:600 12px/1 Geist,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--soft);margin:22px 4px 10px}
.list{background:var(--card);border:1px solid var(--rule);border-radius:18px;overflow:hidden;box-shadow:var(--shadow)}
.row+.row{border-top:1px solid var(--rule)}
.row summary{list-style:none;display:flex;align-items:center;gap:12px;padding:14px 14px 14px 12px;min-height:64px;cursor:pointer}
.row summary::-webkit-details-marker{display:none}
.ic{width:40px;height:40px;border-radius:12px;background:var(--tint);color:var(--river2);display:grid;place-items:center;flex:none}
.rt{flex:1;min-width:0;display:flex;flex-direction:column}
.rh{font-weight:600;font-size:16px;line-height:1.3}
.rp{font-size:13.5px;color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row[open] .rp{display:none}
.chev{width:10px;height:10px;border-right:2px solid var(--soft);border-bottom:2px solid var(--soft);transform:rotate(45deg);margin:0 6px 4px 0;transition:transform .2s;flex:none}
.row[open] .chev{transform:rotate(-135deg);margin-bottom:-4px}
.rb{padding:0 18px 16px 66px;font-size:15.5px}
.rb p{margin:0 0 10px}.rb p:last-child{margin-bottom:0}.rb ul,.rb ol{margin:0 0 10px;padding-left:18px}.rb li{margin:0 0 6px}.rb h4{margin:12px 0 4px;font-size:15px}

.co-head{margin:4px 4px 12px}.co-head h2{font-size:26px;margin:0 0 4px}.co-head p{margin:0;color:var(--soft)}
.prog{height:8px;border-radius:99px;background:var(--rule);overflow:hidden;margin:14px 0 6px}
.bar-fill{height:100%;background:var(--river2);border-radius:99px;transition:width .25s}
.count{font-size:13px;font-weight:600;color:var(--river2);margin:0!important}
.ticks{list-style:none;margin:0 0 20px;padding:0;background:var(--card);border:1px solid var(--rule);border-radius:18px;overflow:hidden;box-shadow:var(--shadow)}
.ticks li+li{border-top:1px solid var(--rule)}
.ticks label{display:flex;gap:14px;align-items:flex-start;padding:14px 16px;min-height:56px;cursor:pointer;font-size:15.5px}
.ticks input{position:absolute;opacity:0;pointer-events:none}
.box{width:26px;height:26px;border-radius:50%;border:2px solid var(--rule);flex:none;display:grid;place-items:center;transition:all .15s;margin-top:-1px}
.box:after{content:"";width:7px;height:12px;border-right:2.5px solid #fff;border-bottom:2.5px solid #fff;transform:rotate(45deg) translate(-1px,-1px);opacity:0}
.ticks input:checked+.box{background:var(--river2);border-color:var(--river2)}
.ticks input:checked+.box:after{opacity:1}
.ticks input:focus-visible+.box{outline:2px solid var(--river2);outline-offset:2px}
.ticks input:checked~.tt{color:var(--soft);text-decoration:line-through;text-decoration-color:var(--rule)}
@media (prefers-color-scheme:dark){.box:after{border-color:#0f1413}}

form.out,.done{background:var(--card);border:1px solid var(--rule);border-radius:20px;padding:20px 18px;margin:0 0 20px;box-shadow:var(--shadow)}
form.out h2,.done h2{font-size:24px}.sub{margin:4px 0 16px;color:var(--soft)}
form.out label{display:block;margin:0 0 14px}
form.out label span{display:block;font-weight:600;font-size:14px;margin:0 0 6px}
form.out em{font-style:normal;font-weight:400;color:var(--soft);margin-left:4px}
form.out input,form.out textarea{display:block;width:100%;font:inherit;font-size:16px;padding:13px 14px;border:1px solid var(--rule);border-radius:12px;background:var(--bg);color:var(--ink);outline:none}
form.out input:focus,form.out textarea:focus{border-color:var(--river2);box-shadow:0 0 0 3px var(--tint)}
form.out button{width:100%;min-height:56px;border:0;border-radius:16px;background:var(--river);color:var(--on);font:600 17px/1 Geist,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;margin-top:4px}
form.out button[disabled]{opacity:.6}
.hp{position:absolute;left:-9999px;width:1px;height:1px}
.err{color:var(--sos);background:var(--sostint);padding:10px 12px;border-radius:10px;margin:0 0 14px}
.done{text-align:center;padding:28px 20px}.done p{color:var(--soft);margin:8px 0 0}
.mark{width:56px;height:56px;border-radius:50%;background:var(--tint);color:var(--river2);display:grid;place-items:center;margin:0 auto 12px}.mark .i{width:28px;height:28px}

.help-top{margin:4px 0 0}.help-top h2{font-size:26px;margin:0 4px 4px}.help-top>p{margin:0 4px 16px;color:var(--soft)}
.sos{display:flex;gap:12px;align-items:center;padding:14px 16px;border-radius:16px;background:var(--sostint);color:var(--sos);text-decoration:none;margin:0 0 8px}
.sos span{display:flex;flex-direction:column}.sos small{color:var(--ink);opacity:.75;font-size:13.5px;line-height:1.4;margin-top:2px}

.foot{text-align:center;color:var(--soft);font-size:13px;margin:28px 0 8px}

.bar{position:fixed;left:0;right:0;bottom:0;z-index:20;padding:0 0 env(safe-area-inset-bottom);background:color-mix(in srgb,var(--card) 88%,transparent);backdrop-filter:saturate(1.4) blur(16px);-webkit-backdrop-filter:saturate(1.4) blur(16px);border-top:1px solid var(--rule)}
.bar-in{max-width:480px;margin:0 auto;display:flex}
.bar a{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;padding:8px 2px 8px;min-height:60px;text-decoration:none;color:var(--soft);font-size:11.5px;font-weight:500}
.bar a .i{width:24px;height:24px;padding:3px 14px;box-sizing:content-box;border-radius:99px;transition:background .15s}
.bar a[aria-current=page]{color:var(--river)}
.bar a[aria-current=page] .i{background:var(--tint)}

.empty{max-width:480px;margin:0 auto;padding:80px 20px;text-align:center}.empty h1{font-size:28px;margin:0 0 8px}.empty p{color:var(--soft);margin:0 0 20px}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`;

const JS = `
(function(){var d=document;d.documentElement.classList.add('js');
var secs=[].slice.call(d.querySelectorAll('section[data-group]')),links=[].slice.call(d.querySelectorAll('.bar a'));
var main=d.querySelector('main');
function show(k,scroll){if(!secs.some(function(s){return s.id===k}))k=secs[0]&&secs[0].id;
secs.forEach(function(s){s.hidden=s.id!==k});
links.forEach(function(a){if(a.dataset.go===k)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
if(scroll&&main){var y=main.getBoundingClientRect().top+window.scrollY-8;if(window.scrollY>y)window.scrollTo(0,y)}}
links.forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();history.replaceState(null,'','#'+a.dataset.go);show(a.dataset.go,true)})});
show((location.hash||'').slice(1)||(location.search.indexOf('out=')>-1?'checkout':''),false);
var key='pq-ticks-'+location.pathname,boxes=[].slice.call(d.querySelectorAll('[data-tick]')),saved=[];
try{saved=JSON.parse(localStorage.getItem(key)||'[]')}catch(e){}
var fill=d.querySelector('.bar-fill'),count=d.querySelector('.count');
function upd(){var n=boxes.filter(function(c){return c.checked}).length;if(fill)fill.style.width=(boxes.length?n/boxes.length*100:0)+'%';
if(count)count.textContent=n===boxes.length&&n?'All done, thank you!':n+' of '+boxes.length+' done';}
boxes.forEach(function(c){if(saved.indexOf(c.dataset.tick)>-1)c.checked=true;c.addEventListener('change',function(){
var on=boxes.filter(function(x){return x.checked}).map(function(x){return x.dataset.tick});try{localStorage.setItem(key,JSON.stringify(on))}catch(e){}upd()})});upd();
var f=d.querySelector('form.out');if(f)f.addEventListener('submit',function(){var b=f.querySelector('button');b.disabled=true;b.lastChild.textContent='Sending…'});
})();`;

function page(title: string, inner: string) {
  return `<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#163a33"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 11 12 3l9 8v10H3z' fill='%23163a33'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600&family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>${inner}<script>${JS}</script></body></html>`;
}
