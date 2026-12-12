import { checklist, esc, getManual, md, PHONE, type Manual } from "@/lib/manual";

// The guest house manual, served on stay.piquelifestyle.com/{slug} (rewrite in
// next.config.ts). A whole page from a route handler so it carries none of the booking
// site's header, chat or tracking. Readable without JavaScript: every tab is a section
// on the page; with JavaScript the tabs show one section at a time.
export const revalidate = 60;

const HEAD_NOINDEX = { "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const url = new URL(req.url);
  let manual: Manual | null = null;
  try {
    manual = await getManual(slug);
  } catch {
    return html(page("Guide unavailable", `<main class="wrap empty"><h1>We couldn't load this guide</h1><p>Please try again in a minute, or call or text us at <a href="tel:${PHONE.e164}">${PHONE.display}</a>.</p></main>`), 503);
  }
  if (!manual) {
    return html(page("Guide not found", `<main class="wrap empty"><h1>Guide not found</h1><p>Check the link in your booking messages, or call or text us at <a href="tel:${PHONE.e164}">${PHONE.display}</a>.</p></main>`), 404);
  }
  const out = url.searchParams.get("out");
  return html(page(`${manual.name} · Guest guide`, body(manual, slug, out)), 200);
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

function body(m: Manual, slug: string, out: string | null) {
  const tabs = m.tabs.filter((t) => m.blocks.some((b) => b.tab === t.key) || t.key === "checkout");
  const nav = tabs.map((t) => `<a href="#${t.key}" data-tab="${t.key}">${esc(t.label)}</a>`).join("");
  const sections = tabs
    .map((t) => {
      const blocks = m.blocks.filter((b) => b.tab === t.key);
      const inner = blocks
        .map((b) => `<article class="block">${b.title ? `<h3>${esc(b.title)}</h3>` : ""}${t.key === "checkout" && /^\s*[-•]\s+/m.test(b.body) ? checklist(b.body) : md(b.body)}</article>`)
        .join("");
      const extra = t.key === "checkout" ? checkoutForm(slug, out) : "";
      return `<section id="${t.key}" data-section="${t.key}"><h2>${esc(t.label)}</h2>${inner}${extra}</section>`;
    })
    .join("");
  return `<header class="top"><div class="wrap"><p class="kicker">Pique Properties · Guest guide</p><h1>${esc(m.name)}</h1>${m.city ? `<p class="city">${esc(m.city)}</p>` : ""}</div></header>
<nav class="tabs" aria-label="Guide sections"><div class="wrap">${nav}</div></nav>
<main class="wrap">${sections}
<aside class="help"><h2>Need a hand?</h2><p>Message us through your booking app any time, or call or text <a href="tel:${PHONE.e164}">${PHONE.display}</a>. For an emergency, call 911 first.</p></aside>
</main>
<footer class="foot wrap"><p>Pique Properties · <a href="https://piquelifestyle.com" target="_blank" rel="noopener">piquelifestyle.com</a></p></footer>`;
}

function checkoutForm(slug: string, out: string | null) {
  if (out === "1") {
    return `<div class="done" role="status"><h3>Thanks, safe travels!</h3><p>We've let the team know you've checked out. We hope to host you again.</p></div>`;
  }
  const err = out === "err" ? `<p class="err" role="alert">That didn't go through. Please try again, or send us a message in your booking app.</p>` : "";
  return `<form class="out" method="post" action="/api/stay/checkout">
<h3>All done? Let us know you've left</h3>
<p>This tells our cleaners the home is ready for them.</p>${err}
<input type="hidden" name="slug" value="${esc(slug)}">
<label>Your name <span class="opt">(optional)</span><input name="name" maxlength="80" autocomplete="name"></label>
<label>Anything we should know? <span class="opt">(optional)</span><textarea name="note" maxlength="1000" rows="3" placeholder="Something broken, left behind or running low"></textarea></label>
<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<button type="submit">We've checked out</button>
</form>`;
}

const CSS = `
:root{--snow:#f4f4f1;--snow2:#e8e9e4;--ink:#1c2220;--soft:#4b5450;--rule:#d3d6cf;--river:#163a33;--river2:#22524a;--larch:#b08a3e;--card:#fbfbf9;--on:#eef1ed}
@media (prefers-color-scheme:dark){:root{--snow:#17191a;--snow2:#1f2224;--ink:#ecefec;--soft:#b4bbb8;--rule:#2d3234;--river:#1d4a40;--river2:#28604f;--larch:#d0a955;--card:#1d2022}}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:64px}
body{margin:0;background:var(--snow);color:var(--ink);font:17px/1.6 Geist,system-ui,-apple-system,Segoe UI,sans-serif;-webkit-text-size-adjust:100%}
.wrap{max-width:720px;margin:0 auto;padding:0 16px}
a{color:var(--river2)}@media (prefers-color-scheme:dark){a{color:#9cc0b9}}
h1,h2,h3{font-family:Fraunces,Georgia,serif;font-weight:600;line-height:1.2}
.top{background:var(--river);color:var(--on);padding:28px 0 22px}.top h1{margin:4px 0 0;font-size:30px}
.kicker{margin:0;font-size:13px;letter-spacing:.08em;text-transform:uppercase;opacity:.8}.city{margin:4px 0 0;opacity:.85}
.tabs{position:sticky;top:0;z-index:5;background:var(--snow);border-bottom:1px solid var(--rule)}
.tabs .wrap{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;padding:8px 16px}.tabs .wrap::-webkit-scrollbar{display:none}
.tabs a{flex:none;min-height:44px;display:flex;align-items:center;padding:0 14px;border-radius:999px;text-decoration:none;color:var(--ink);font-size:15px;font-weight:500}
.tabs a[aria-current=true]{background:var(--river);color:var(--on)}
section{padding:24px 0 8px}section>h2{font-size:26px;margin:0 0 12px}
.block{background:var(--card);border:1px solid var(--rule);border-radius:14px;padding:16px 18px;margin:0 0 14px}
.block h3{margin:0 0 6px;font-size:19px}.block p{margin:0 0 10px}.block p:last-child{margin-bottom:0}.block ul,.block ol{margin:0 0 10px;padding-left:22px}
.block h4{margin:12px 0 4px;font-size:16px}
.ticks{list-style:none;padding:0!important}.ticks li{border-top:1px solid var(--rule)}.ticks li:first-child{border-top:0}
.ticks label{display:flex;gap:12px;align-items:flex-start;padding:10px 0;min-height:44px;cursor:pointer}
.ticks input{width:22px;height:22px;margin-top:2px;flex:none;accent-color:var(--river2)}.ticks input:checked+span{text-decoration:line-through;color:var(--soft)}
form.out,.done{background:var(--card);border:2px solid var(--river2);border-radius:14px;padding:18px;margin:6px 0 14px}
form.out h3,.done h3{margin:0 0 4px}form.out p{margin:0 0 12px;color:var(--soft)}
form.out label{display:block;font-weight:500;margin:0 0 12px}.opt{font-weight:400;color:var(--soft)}
form.out input,form.out textarea{display:block;width:100%;margin-top:4px;font:inherit;padding:10px 12px;border:1px solid var(--rule);border-radius:10px;background:var(--snow);color:var(--ink)}
form.out button{width:100%;min-height:52px;border:0;border-radius:12px;background:var(--river);color:var(--on);font:600 17px/1 Geist,system-ui,sans-serif;cursor:pointer}
form.out button[disabled]{opacity:.6}.hp{position:absolute;left:-9999px;width:1px;height:1px}
.err{color:#b3261e!important}
.help{border-top:1px solid var(--rule);margin-top:20px;padding:18px 0}.help h2{font-size:20px;margin:0 0 6px}.help p{margin:0}
.foot{color:var(--soft);font-size:14px;padding:12px 16px 40px}
.empty{padding:60px 16px}
.js section[hidden]{display:none}
`;

const JS = `
(function(){var d=document;d.documentElement.classList.add('js');
var secs=[].slice.call(d.querySelectorAll('section[data-section]')),links=[].slice.call(d.querySelectorAll('.tabs a'));
function show(k){if(!secs.some(function(s){return s.id===k}))k=secs[0]&&secs[0].id;secs.forEach(function(s){s.hidden=s.id!==k});
links.forEach(function(a){a.setAttribute('aria-current',a.dataset.tab===k?'true':'false');if(a.dataset.tab===k&&a.scrollIntoView)a.scrollIntoView({block:'nearest',inline:'center'})});}
links.forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();history.replaceState(null,'','#'+a.dataset.tab);show(a.dataset.tab);window.scrollTo(0,0)})});
show((location.hash||'').slice(1)||(location.search.indexOf('out=')>-1?'checkout':''));
var key='pq-ticks-'+location.pathname;try{var saved=JSON.parse(localStorage.getItem(key)||'[]');}catch(e){saved=[]}
[].forEach.call(d.querySelectorAll('[data-tick]'),function(c){if(saved.indexOf(c.dataset.tick)>-1)c.checked=true;c.addEventListener('change',function(){var on=[].map.call(d.querySelectorAll('[data-tick]:checked'),function(x){return x.dataset.tick});try{localStorage.setItem(key,JSON.stringify(on))}catch(e){}})});
var f=d.querySelector('form.out');if(f)f.addEventListener('submit',function(){var b=f.querySelector('button');b.disabled=true;b.textContent='Sending…'});
})();`;

function page(title: string, inner: string) {
  return `<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#163a33">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 11 12 3l9 8v10H3z' fill='%23163a33'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600&family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>${inner}<script>${JS}</script></body></html>`;
}
