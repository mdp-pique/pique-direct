import "server-only";
import { SITE } from "@/lib/site";

// House manuals on stay.piquelifestyle.com (MDP 12-12). The content lives in the ops
// database (pique-ops migration 20261212010000: global / city / home blocks plus custom
// values) and is read through public_house_manual(slug), which only returns live manuals.
// No door, lockbox, garage, alarm or gate code is ever stored there.
const URL_ = (process.env.SUPABASE_URL || "https://fnapzaunhfjqftvbduma.supabase.co").replace(/\/$/, "");
const KEY =
  process.env.SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZuYXB6YXVuaGZqcWZ0dmJkdW1hIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg4NTUzNTMsImV4cCI6MjA5NDQzMTM1M30.Fc6ZYFPhWB9lBOvjvECfHmR_UcohtWEVh96iLh5b3Fo";

export const STAY_HOST = "stay.piquelifestyle.com";

export type ManualBlock = { id: string; tab: string; scope: string; title: string | null; body: string };
export type Manual = {
  name: string;
  city: string | null;
  slug: string;
  tabs: { key: string; label: string }[];
  blocks: ManualBlock[];
  hospitable_id?: string | null;
  facts?: { checkin_time?: string; checkout_time?: string; quiet_hours?: string; phone?: string };
};

async function rpc(fn: string, args: Record<string, unknown>, revalidate?: number) {
  return fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    ...(revalidate === undefined ? { cache: "no-store" as const } : { next: { revalidate, tags: ["manual"] } }),
    signal: AbortSignal.timeout(8000),
  });
}

export const validSlug = (s: string) => /^[a-z0-9-]{3,60}$/.test(s);

// Edits in the ops app show within a minute.
export async function getManual(slug: string): Promise<Manual | null> {
  if (!validSlug(slug)) return null;
  const res = await rpc("public_house_manual", { p_slug: slug }, 60);
  if (!res.ok) throw new Error(`manual ${res.status}`);
  const d = (await res.json()) as Manual | null;
  return d && Array.isArray(d.blocks) ? d : null;
}

export async function recordCheckout(slug: string, name: string, note: string, allDone: boolean) {
  const res = await rpc("record_manual_checkout", { p_slug: slug, p_name: name, p_note: note, p_all_done: allDone });
  if (!res.ok) throw new Error(`checkout ${res.status}`);
  return (await res.json()) as { ok: boolean; error?: string };
}

// ---- rendering ---------------------------------------------------------------

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const safeHref = (u: string) => (/^(https?:|tel:|mailto:|sms:)/i.test(u) ? u : "#");

export function inline(raw: string) {
  let s = esc(raw);
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t: string, u: string) => {
    const href = safeHref(u.replace(/&amp;/g, "&"));
    const ext = /^https?:/i.test(href);
    return `<a href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ""}>${t}</a>`;
  });
  // bare links not already inside an anchor
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_m, pre: string, u: string) =>
    `${pre}<a href="${u}" target="_blank" rel="noopener">${u.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a>`);
  return s;
}

// Small markdown: paragraphs, "- " lists, "1. " lists, "### " sub-headings, **bold**, links.
export function md(body: string) {
  const out: string[] = [];
  for (const chunk of body.replace(/\r/g, "").split(/\n{2,}/)) {
    const lines = chunk.split("\n").filter((l) => l.trim() !== "");
    if (!lines.length) continue;
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
      out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-•]\s+/, ""))}</li>`).join("")}</ul>`);
    } else if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      out.push(`<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ""))}</li>`).join("")}</ol>`);
    } else if (/^###\s+/.test(lines[0])) {
      out.push(`<h4>${inline(lines[0].replace(/^###\s+/, ""))}</h4>`);
      if (lines.length > 1) out.push(`<p>${lines.slice(1).map(inline).join("<br>")}</p>`);
    } else {
      out.push(`<p>${lines.map(inline).join("<br>")}</p>`);
    }
  }
  return out.join("\n");
}

// Check-out list lines become ticks the guest can tap (just for them; nothing is sent).
export function checklist(body: string) {
  const lines = body.split("\n").map((l) => l.trim()).filter((l) => /^[-•]\s+/.test(l));
  if (!lines.length) return md(body);
  const intro = body.split("\n").filter((l) => l.trim() && !/^\s*[-•]\s+/.test(l)).join("\n");
  return `${intro ? md(intro) : ""}<ul class="ticks">${lines
    .map((l, i) => `<li><label><input type="checkbox" data-tick="${i}"><span>${inline(l.replace(/^[-•]\s+/, ""))}</span></label></li>`)
    .join("")}</ul>`;
}

export const PHONE = SITE.phone;
