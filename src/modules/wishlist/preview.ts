// Pure HTML metadata extraction for wishlist link previews (no network access).
export type ParsedPreview = { imageUrl: string | null; title: string | null; price: string | null };

const named: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
};
export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (match, code: string) => {
    const lower = code.toLowerCase();
    if (lower.startsWith('#x')) return safeCodePoint(parseInt(lower.slice(2), 16)) ?? match;
    if (lower.startsWith('#')) return safeCodePoint(parseInt(lower.slice(1), 10)) ?? match;
    return named[lower] ?? match;
  });
}
function safeCodePoint(n: number) {
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : null;
}
export function parseAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const body = tag.replace(/^<\s*[a-z0-9-]+/i, '').replace(/\/?>$/, '');
  for (const m of body.matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const key = m[1].toLowerCase();
    if (!(key in attributes)) attributes[key] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '').trim();
  }
  return attributes;
}
export function resolveWebUrl(value: string | null | undefined, base: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim(), base);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const href = url.href;
    return href.length <= 2000 ? href : null;
  } catch {
    return null;
  }
}
export function normalizeKrwPrice(raw: unknown, currency?: unknown): string | null {
  if (currency !== undefined && currency !== null && currency !== '') {
    if (typeof currency !== 'string' || !['KRW', '원', '₩'].includes(currency.trim().toUpperCase()))
      return null;
  }
  const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw : '';
  const cleaned = text.replace(/[\s,₩원]/g, '');
  const m = /^(\d{1,15})(?:\.(\d+))?$/.exec(cleaned);
  if (!m || (m[2] && /[1-9]/.test(m[2]))) return null;
  const value = m[1].replace(/^0+(?=\d)/, '');
  return value === '0' ? null : value;
}
function firstImage(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = firstImage(v);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return firstImage(o.url ?? o.contentUrl);
  }
  return null;
}
type Product = { image: string | null; name: string | null; price: string | null };
function findProduct(node: unknown, depth = 0): Product | null {
  if (!node || typeof node !== 'object' || depth > 6) return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findProduct(child, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const o = node as Record<string, unknown>;
  const type = o['@type'];
  const isProduct = Array.isArray(type) ? type.includes('Product') : type === 'Product';
  if (isProduct) {
    const offers = Array.isArray(o.offers) ? o.offers[0] : o.offers;
    const offer = (offers && typeof offers === 'object' ? offers : {}) as Record<string, unknown>;
    return {
      image: firstImage(o.image),
      name: typeof o.name === 'string' ? o.name : null,
      price: normalizeKrwPrice(offer.price ?? offer.lowPrice, offer.priceCurrency),
    };
  }
  return findProduct(o['@graph'], depth + 1);
}
function cleanTitle(value: string | undefined | null): string | null {
  const title = decodeEntities(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return title ? title.slice(0, 200) : null;
}
export function parseLinkPreview(html: string, baseUrl: string): ParsedPreview {
  const head = html.slice(0, 600_000);
  const meta = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = parseAttributes(m[0]);
    const key = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (key && a.content && !meta.has(key)) meta.set(key, a.content);
  }
  let linkImage: string | null = null;
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = parseAttributes(m[0]);
    if ((a.rel ?? '').toLowerCase().split(/\s+/).includes('image_src') && a.href) {
      linkImage = a.href;
      break;
    }
  }
  let product: Product | null = null;
  for (const m of head.matchAll(
    /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      product = findProduct(JSON.parse(m[1].trim()));
    } catch {
      /* Ignore malformed structured data. */
    }
    if (product) break;
  }
  const imageCandidates = [
    meta.get('og:image:secure_url'),
    meta.get('og:image'),
    meta.get('og:image:url'),
    meta.get('twitter:image'),
    meta.get('twitter:image:src'),
    product?.image,
    linkImage,
    meta.get('image'),
  ];
  let imageUrl: string | null = null;
  for (const candidate of imageCandidates) {
    imageUrl = resolveWebUrl(candidate, baseUrl);
    if (imageUrl) break;
  }
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const title =
    cleanTitle(meta.get('og:title')) ??
    cleanTitle(product?.name) ??
    cleanTitle(meta.get('twitter:title')) ??
    cleanTitle(titleTag);
  const price =
    normalizeKrwPrice(
      meta.get('product:price:amount') ?? meta.get('og:price:amount'),
      meta.get('product:price:currency') ?? meta.get('og:price:currency'),
    ) ??
    product?.price ??
    null;
  return { imageUrl, title, price };
}
export function detectCharset(contentType: string | null, head: Uint8Array): string {
  const fromHeader = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType ?? '')?.[1];
  const ascii = new TextDecoder('latin1').decode(head.subarray(0, 4096));
  const fromMeta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(ascii)?.[1];
  const label = (fromHeader || fromMeta || 'utf-8').toLowerCase();
  try {
    new TextDecoder(label);
    return label;
  } catch {
    return 'utf-8';
  }
}
