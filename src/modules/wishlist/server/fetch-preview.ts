import 'server-only';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import zlib from 'node:zlib';
import { isIP } from 'node:net';
import type { LookupAddress, LookupOptions } from 'node:dns';
import type { Readable } from 'node:stream';
import { DomainError } from '@/lib/errors';
import { detectCharset, parseLinkPreview, resolveWebUrl } from '../preview';
import { isPublicAddress } from '../address';
import type { LinkPreview } from '../types';

const MAX_BYTES = 1_500_000,
  MAX_REDIRECTS = 4,
  TIMEOUT_MS = 8000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 KashflowLinkPreview/1.0';

const failed = (
  message = '이 링크에서 썸네일을 가져오지 못했어요. 이미지 주소를 직접 입력할 수 있어요.',
) => new DomainError('PREVIEW_FAILED', message, 422);
const blocked = () =>
  new DomainError('PREVIEW_BLOCKED', '이 주소는 미리보기를 가져올 수 없어요.', 422);

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;
// Every connection re-validates DNS answers, so redirects and rebinding cannot reach private hosts.
function guardedLookup(hostname: string, options: LookupOptions, callback: LookupCallback) {
  dns.lookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
    if (error) return callback(error, []);
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
      const err = Object.assign(new Error('blocked address'), { code: 'EBLOCKED' });
      return callback(err, []);
    }
    if (options?.all) callback(null, list);
    else callback(null, list[0].address, list[0].family);
  });
}
const agents = {
  'http:': new http.Agent({ lookup: guardedLookup as never }),
  'https:': new https.Agent({ lookup: guardedLookup as never }),
};

// `testPort` exists only so unit tests can reach a local fixture server.
export function assertFetchable(raw: string, testPort?: number): URL {
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw blocked();
  if (url.port && !['80', '443', String(testPort)].includes(url.port)) throw blocked();
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local'))
    throw blocked();
  if (isIP(host) && !isPublicAddress(host)) throw blocked();
  return url;
}

type Page = { url: string; contentType: string; body: Buffer };
function requestOnce(url: URL, signal: AbortSignal): Promise<Page | { redirect: string }> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(
      url,
      {
        method: 'GET',
        agent: agents[url.protocol as 'http:' | 'https:'],
        signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml;q=0.9,image/*;q=0.8,*/*;q=0.5',
          'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.7',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          const next = resolveWebUrl(res.headers.location, url.href);
          return next ? resolve({ redirect: next }) : reject(failed());
        }
        if (status < 200 || status >= 300) {
          res.resume();
          return reject(failed());
        }
        const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase();
        let stream: Readable = res;
        if (encoding === 'gzip') stream = res.pipe(zlib.createGunzip());
        else if (encoding === 'br') stream = res.pipe(zlib.createBrotliDecompress());
        else if (encoding === 'deflate') stream = res.pipe(zlib.createInflate());
        const contentType = String(res.headers['content-type'] ?? '').toLowerCase();
        if (contentType.startsWith('image/')) {
          res.destroy();
          return resolve({ url: url.href, contentType, body: Buffer.alloc(0) });
        }
        const chunks: Buffer[] = [];
        let size = 0,
          done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve({ url: url.href, contentType, body: Buffer.concat(chunks) });
        };
        stream.on('data', (chunk: Buffer) => {
          if (done) return;
          size += chunk.length;
          chunks.push(chunk);
          if (size >= MAX_BYTES) {
            finish();
            res.destroy();
          }
        });
        stream.on('end', finish);
        stream.on('error', (e) => (done ? undefined : chunks.length ? finish() : reject(e)));
      },
    );
    req.on('error', (e: NodeJS.ErrnoException) =>
      reject(e.code === 'EBLOCKED' ? blocked() : e instanceof DomainError ? e : failed()),
    );
    req.end();
  });
}

export async function fetchLinkPreview(raw: string, testPort?: number): Promise<LinkPreview> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = assertFetchable(raw, testPort);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let result: Awaited<ReturnType<typeof requestOnce>>;
    try {
      result = await requestOnce(url, signal);
    } catch (error) {
      throw error instanceof DomainError ? error : failed();
    }
    if ('redirect' in result) {
      url = assertFetchable(result.redirect, testPort);
      continue;
    }
    if (result.contentType.startsWith('image/'))
      return { url: raw, imageUrl: result.url, title: null, price: null };
    if (!/html|xml/.test(result.contentType) && result.contentType) throw failed();
    const charset = detectCharset(result.contentType, result.body);
    const html = new TextDecoder(charset).decode(result.body);
    const parsed = parseLinkPreview(html, result.url);
    if (!parsed.imageUrl && !parsed.title) throw failed();
    return { url: raw, ...parsed };
  }
  throw failed();
}
