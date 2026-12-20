import "server-only";
import { lookup } from "node:dns/promises";
import net from "node:net";
import type { Marketplace } from "./utils";

export interface ProductLookup {
  ok: boolean;
  url: string;
  marketplace: Marketplace;
  title?: string;
  image?: string;
  description?: string;
  message?: string;
}

export function marketplaceFromUrl(u: string): Marketplace {
  try {
    const h = new URL(u).hostname.toLowerCase();
    if (/(^|\.)amazon\.in$/.test(h)) return "amazon_in";
    if (/(^|\.)amazon\.com$/.test(h)) return "amazon_com";
    if (/(^|\.)aliexpress\./.test(h)) return "aliexpress";
    if (/(^|\.)alibaba\.com$/.test(h)) return "alibaba";
    if (/(^|\.)ebay\./.test(h)) return "ebay";
  } catch {}
  return "other";
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v = ip.toLowerCase();
  return v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v === "::";
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).trim();

function meta(html: string, keys: string[]): string | undefined {
  for (const k of keys) {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']+)["']`, "i");
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${k}["']`, "i");
    const m = html.match(re1) ?? html.match(re2);
    if (m?.[1]) return decode(m[1]);
  }
  return undefined;
}

/**
 * Read a product page's public metadata (Open Graph / title). Never invents anything: if the page blocks robots
 * (Amazon often does) or has no metadata, it says so and the person types the details.
 */
export async function lookupProduct(rawUrl: string): Promise<ProductLookup> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, url: rawUrl, marketplace: "other", message: "That doesn't look like a web address." };
  }
  const marketplace = marketplaceFromUrl(url.href);
  if (!/^https?:$/.test(url.protocol)) return { ok: false, url: url.href, marketplace, message: "Only http(s) links can be looked up." };
  try {
    // Follow up to 4 redirects by hand so every hop is checked against private addresses.
    let res: Response | null = null;
    let current = url;
    for (let hop = 0; hop < 5; hop++) {
      const { address } = await lookup(current.hostname).catch(() => ({ address: "" }));
      if (!address) return { ok: false, url: url.href, marketplace, message: "That website couldn't be found." };
      if (isPrivateIp(address)) return { ok: false, url: url.href, marketplace, message: "That address points to a private network." };
      res = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
        headers: { "user-agent": "Mozilla/5.0 (compatible; HeartwaysTracker/1.0)", accept: "text/html", "accept-language": "en-IN,en;q=0.9" },
      });
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current);
        if (!/^https?:$/.test(current.protocol)) break;
        continue;
      }
      break;
    }
    if (!res) throw new Error("no response");
    if (!res.ok) return { ok: false, url: url.href, marketplace, message: `The site refused the lookup (${res.status}). Fill in the details yourself.` };
    const reader = res.body?.getReader();
    let html = "";
    if (reader) {
      const dec = new TextDecoder();
      while (html.length < 600_000) {
        const { done, value } = await reader.read();
        if (done) break;
        html += dec.decode(value, { stream: true });
        if (html.includes("</head>")) break;
      }
      reader.cancel().catch(() => {});
    }
    const title = meta(html, ["og:title", "twitter:title"]) ?? (html.match(/<title[^>]*>([^<]{3,300})<\/title>/i)?.[1] ? decode(html.match(/<title[^>]*>([^<]{3,300})<\/title>/i)![1]) : undefined);
    let image = meta(html, ["og:image", "og:image:url", "twitter:image"]);
    if (image) {
      try { image = new URL(image, url).href; } catch { image = undefined; }
    }
    const description = meta(html, ["og:description", "description"]);
    const looksBlocked = !title || /robot check|captcha|access denied|page not found/i.test(title);
    if (looksBlocked) return { ok: false, url: url.href, marketplace, message: "The site didn't share the product details (it may block automatic lookups). Fill them in yourself." };
    return { ok: true, url: url.href, marketplace, title: title.slice(0, 250), image, description: description?.slice(0, 500) };
  } catch (e) {
    return { ok: false, url: url.href, marketplace, message: `Lookup failed (${(e as Error).name === "TimeoutError" ? "timed out" : "network error"}). Fill in the details yourself.` };
  }
}
