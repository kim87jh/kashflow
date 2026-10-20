import type { Instrument } from '@/modules/investments/types';
import type { Article } from './types';
type RecordValue = Record<string, unknown>;
const record = (x: unknown): RecordValue =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as RecordValue) : {};
const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
function hasName(body: string, name: string) {
  const n = name.trim().toLocaleLowerCase();
  if (n.length < 3) return false;
  const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(
    body.toLocaleLowerCase(),
  );
}
export function normalizeArticles(raw: unknown, instrument: Instrument): Article[] {
  const data = record(raw).data;
  if (!Array.isArray(data)) return [];
  const rows = new Map<string, Article>();
  for (const value of data) {
    const item = record(value),
      title = text(item.title),
      publisher = text(item.source),
      published = text(item.published_at);
    if (
      !title ||
      !publisher ||
      !/[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/i.test(published) ||
      !Number.isFinite(Date.parse(published))
    )
      continue;
    let url: URL;
    try {
      url = new URL(text(item.url));
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue;
      url.hash = '';
      for (const key of Array.from(url.searchParams.keys()))
        if (key.startsWith('utm_')) url.searchParams.delete(key);
    } catch {
      continue;
    }
    const entities = Array.isArray(item.entities) ? item.entities.map(record) : [],
      symbol = instrument.code.toUpperCase(),
      names = [
        instrument.name,
        ...instrument.newsAliases,
        instrument.assetClass === 'crypto' ? instrument.providerId : '',
      ];
    const sameSymbol = entities.filter((e) => text(e.symbol).toUpperCase() === symbol);
    const direct =
      instrument.assetClass === 'crypto'
        ? sameSymbol.some(
            (e) =>
              text(e.type) === 'cryptocurrency' &&
              names.some((n) => n && text(e.name).toLowerCase() === n.toLowerCase()),
          )
        : sameSymbol.some((e) => text(e.exchange).toUpperCase() === instrument.exchange);
    if (!direct && sameSymbol.length) continue;
    const body = title + ' ' + text(item.description);
    if (!direct && !names.some((n) => hasName(body, n))) continue;
    const article: Article = {
      title,
      publisher,
      publishedAt: new Date(published).toISOString(),
      url: url.href,
      instrumentId: instrument.id,
      relevance: direct ? 'entity' : 'keyword',
      summary: text(item.description) || null,
    };
    const previous = rows.get(article.url);
    if (!previous || previous.publishedAt < article.publishedAt) rows.set(article.url, article);
  }
  return Array.from(rows.values())
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, 3);
}
