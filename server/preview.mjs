/**
 * Zero-dependency OpenGraph / link-preview fetcher with per-hop SSRF blocking.
 * Replaces link-preview-js so vulnerable HTML-parsing dependencies stay out of the tree.
 */
import dns from "node:dns";
import net from "node:net";

const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 512 * 1024;
const TIMEOUT_MS = 6000;

export function isPrivateAddress(rawAddr) {
  const addr = String(rawAddr || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!addr) return true;
  if (addr.startsWith("::ffff:")) {
    const mapped = addr.slice(7);
    if (net.isIPv4(mapped)) return isPrivateAddress(mapped);
  }
  const ipType = net.isIP(addr);
  if (ipType === 4) {
    const parts = addr.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (ipType === 6) {
    if (addr === "::" || addr === "::1") return true;
    if (/^(fc|fd)/.test(addr)) return true;
    if (/^fe[89ab]/.test(addr)) return true;
    return false;
  }
  return true;
}

function decodeHtml(s) {
  return String(s || "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .trim();
}

function parseAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m;
  while ((m = re.exec(tag))) {
    attrs[m[1].toLowerCase()] = decodeHtml(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

function resolveAsset(candidate, baseUrl) {
  if (!candidate) return null;
  try {
    const resolved = new URL(candidate, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return null;
    return resolved.href;
  } catch {
    return null;
  }
}

export function parseHtmlPreview(html, pageUrl) {
  const headSlice = String(html || "").slice(0, MAX_HTML_BYTES);
  const meta = {};
  let favicon = null;
  const metaRe = /<meta\s+[^>]*>/gi;
  let m;
  while ((m = metaRe.exec(headSlice))) {
    const attrs = parseAttrs(m[0]);
    const key = (attrs.property || attrs.name || "").toLowerCase();
    const content = attrs.content || "";
    if (key && content && !meta[key]) meta[key] = content;
  }
  const linkRe = /<link\s+[^>]*>/gi;
  while ((m = linkRe.exec(headSlice))) {
    const attrs = parseAttrs(m[0]);
    const rel = (attrs.rel || "").toLowerCase();
    if (rel.includes("icon") && attrs.href && !favicon) {
      favicon = resolveAsset(attrs.href, pageUrl);
    }
  }
  const titleMatch = headSlice.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTitle = titleMatch ? decodeHtml(titleMatch[1].replace(/\s+/g, " ")) : "";
  const host = (() => { try { return new URL(pageUrl).hostname; } catch { return ""; } })();
  return {
    url: pageUrl,
    title: meta["og:title"] || meta["twitter:title"] || htmlTitle || meta["og:site_name"] || host,
    description: meta["og:description"] || meta["twitter:description"] || meta.description || "",
    siteName: meta["og:site_name"] || "",
    image: resolveAsset(meta["og:image"] || meta["og:image:secure_url"] || meta["twitter:image"], pageUrl),
    favicon,
    mediaType: meta["og:type"] || "",
    ok: true,
  };
}

async function assertPublicHost(parsedUrl) {
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("unsupported protocol");
  }
  const host = parsedUrl.hostname.replace(/^\[|\]$/g, "");
  if (!host) throw new Error("missing hostname");
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error("private address blocked");
    return;
  }
  const records = await dns.promises.lookup(host, { all: true });
  if (!records.length) throw new Error("DNS lookup failed");
  for (const r of records) {
    if (isPrivateAddress(r.address)) throw new Error("private address blocked");
  }
}

async function readLimitedText(res, limit) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = value.byteLength > limit - total ? value.subarray(0, limit - total) : value;
      chunks.push(take);
      total += take.byteLength;
      if (total >= limit) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function fetchLinkPreview(rawUrl) {
  let current = new URL(rawUrl);
  const headers = {
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) FamilyTreeViewer/1.0",
    "accept-language": "en-US,en;q=0.8",
    accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
  };
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicHost(current);
    const res = await fetch(current.href, {
      redirect: "manual",
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error(`redirect ${res.status} without location`);
      if (hop === MAX_REDIRECTS) throw new Error("too many redirects");
      current = new URL(loc, current.href);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!ct.includes("html") && !ct.includes("xml")) {
      return {
        url: current.href,
        title: current.hostname,
        description: "",
        siteName: "",
        image: ct.startsWith("image/") ? current.href : null,
        favicon: null,
        mediaType: ct.split(";")[0] || "",
        ok: true,
      };
    }
    const html = await readLimitedText(res, MAX_HTML_BYTES);
    return parseHtmlPreview(html, current.href);
  }
  throw new Error("too many redirects");
}
