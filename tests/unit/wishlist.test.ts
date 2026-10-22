import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import dns from 'node:dns';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { parseLinkPreview, normalizeKrwPrice, detectCharset } from '@/modules/wishlist/preview';
import { isPublicAddress } from '@/modules/wishlist/address';
import { wishlistItemSchema } from '@/modules/wishlist/schema';
import { assertFetchable, fetchLinkPreview } from '@/modules/wishlist/server/fetch-preview';
const hooks = vi.hoisted(() => ({ allowLoopback: false }));
vi.mock('@/modules/wishlist/address', async (load) => {
  const actual = await load<typeof import('@/modules/wishlist/address')>();
  return {
    isPublicAddress: (ip: string) =>
      (hooks.allowLoopback && ip === '127.0.0.1') || actual.isPublicAddress(ip),
  };
});

describe('link preview parsing', () => {
  it('prefers og:image and resolves relative URLs against the final page', () => {
    const html = `<html><head>
      <meta content="/img/a.jpg" property="og:image">
      <meta name="twitter:image" content="https://cdn.example.com/b.jpg">
      <meta property="og:title" content="에어팟 프로 &amp; 케이스">
      <meta property="product:price:amount" content="359,000"><meta property="product:price:currency" content="KRW">
      <title>무시됨</title></head></html>`;
    expect(parseLinkPreview(html, 'https://shop.example.com/p/1')).toEqual({
      imageUrl: 'https://shop.example.com/img/a.jpg',
      title: '에어팟 프로 & 케이스',
      price: '359000',
    });
  });
  it('falls back to JSON-LD product data, then <title>', () => {
    const html = `<head><title> 신발 | Store </title>
      <script type="application/ld+json">{"@graph":[{"@type":"Product","name":"러닝화","image":["//img.example.com/s.png"],"offers":{"price":"129000.00","priceCurrency":"KRW"}}]}</script></head>`;
    expect(parseLinkPreview(html, 'https://store.example.com/x')).toEqual({
      imageUrl: 'https://img.example.com/s.png',
      title: '러닝화',
      price: '129000',
    });
    expect(parseLinkPreview('<title>Only &#xD55C;글</title>', 'https://a.example')).toEqual({
      imageUrl: null,
      title: 'Only 한글',
      price: null,
    });
  });
  it('rejects non-web image schemes and foreign or fractional prices', () => {
    const html = `<meta property="og:image" content="javascript:alert(1)"><meta property="og:image:url" content="data:image/png;base64,AA">`;
    expect(parseLinkPreview(html, 'https://a.example').imageUrl).toBeNull();
    expect(normalizeKrwPrice('19.99', 'USD')).toBeNull();
    expect(normalizeKrwPrice('1000.50')).toBeNull();
    expect(normalizeKrwPrice('₩ 12,000원')).toBe('12000');
    expect(normalizeKrwPrice(0)).toBeNull();
  });
  it('detects legacy Korean charsets', () => {
    expect(detectCharset('text/html; charset=EUC-KR', new Uint8Array())).toBe('euc-kr');
    expect(detectCharset(null, new TextEncoder().encode('<meta charset="euc-kr">'))).toBe('euc-kr');
    expect(detectCharset('text/html; charset=bogus', new Uint8Array())).toBe('utf-8');
  });
});

describe('preview network guard', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.1',
    '192.168.0.10',
    '169.254.169.254',
    '100.64.1.1',
    '0.0.0.0',
    '::1',
    '::',
    'fe80::1',
    'fd00::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
  ])('blocks %s', (ip) => expect(isPublicAddress(ip)).toBe(false));
  it.each(['8.8.8.8', '211.249.220.24', '2404:6800:4004:80c::200e'])('allows %s', (ip) =>
    expect(isPublicAddress(ip)).toBe(true),
  );
  it('rejects local hosts, credentials and odd ports before connecting', () => {
    for (const url of [
      'http://localhost/x',
      'http://printer.local/',
      'http://127.0.0.1/',
      'http://[::1]/',
      'http://user:pw@example.com/',
      'https://example.com:8443/',
      'file:///etc/passwd',
    ])
      expect(() => assertFetchable(url), url).toThrow();
    expect(assertFetchable('https://www.example.com/item?id=1').hostname).toBe('www.example.com');
  });
  it('refuses a public-looking hostname that resolves to a private address', async () => {
    const spy = vi
      .spyOn(dns, 'lookup')
      .mockImplementation(((
        _h: string,
        _o: unknown,
        cb: (e: null, a: { address: string; family: number }[]) => void,
      ) => cb(null, [{ address: '127.0.0.1', family: 4 }])) as never);
    await expect(fetchLinkPreview('http://rebind.example.com/')).rejects.toMatchObject({
      code: 'PREVIEW_BLOCKED',
    });
    spy.mockRestore();
  });
});

describe('preview fetch transport', () => {
  let server: http.Server, port: number;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/moved') {
        res.writeHead(302, { Location: '/product' });
        return res.end();
      }
      if (req.url === '/product') {
        // "한글 상품" encoded as EUC-KR.
        const title = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xbb, 0xf3, 0xc7, 0xb0]);
        const html = Buffer.concat([
          Buffer.from(
            '<html><head><meta charset="euc-kr"><meta property="og:image" content="/thumb.jpg"><title>',
          ),
          title,
          Buffer.from('</title></head></html>'),
        ]);
        res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' });
        return res.end(zlib.gzipSync(html));
      }
      if (req.url === '/photo.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        return res.end(Buffer.alloc(10));
      }
      if (req.url === '/to-metadata') {
        res.writeHead(301, { Location: 'http://169.254.169.254/latest/meta-data/' });
        return res.end();
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());
  afterEach(() => {
    hooks.allowLoopback = false;
    vi.restoreAllMocks();
  });
  // The guard is exercised above; here a fake resolver points a public name at a local fixture.
  function routeToLocal() {
    hooks.allowLoopback = true;
    vi.spyOn(dns, 'lookup').mockImplementation(((
      _h: string,
      _o: unknown,
      cb: (e: null, a: { address: string; family: number }[]) => void,
    ) => cb(null, [{ address: '127.0.0.1', family: 4 }])) as never);
  }
  it('follows redirects, decompresses and decodes legacy charsets', async () => {
    routeToLocal();
    await expect(fetchLinkPreview(`http://shop.example.com:${port}/moved`, port)).resolves.toEqual({
      url: `http://shop.example.com:${port}/moved`,
      imageUrl: `http://shop.example.com:${port}/thumb.jpg`,
      title: '한글 상품',
      price: null,
    });
  });
  it('uses a direct image link as its own thumbnail', async () => {
    routeToLocal();
    await expect(
      fetchLinkPreview(`http://shop.example.com:${port}/photo.png`, port),
    ).resolves.toMatchObject({ imageUrl: `http://shop.example.com:${port}/photo.png` });
  });
  it('re-validates redirect targets and reports missing pages', async () => {
    routeToLocal();
    await expect(
      fetchLinkPreview(`http://shop.example.com:${port}/to-metadata`, port),
    ).rejects.toMatchObject({ code: 'PREVIEW_BLOCKED' });
    await expect(
      fetchLinkPreview(`http://shop.example.com:${port}/missing`, port),
    ).rejects.toMatchObject({ code: 'PREVIEW_FAILED' });
  });
});

describe('wishlist item input', () => {
  it('normalizes blanks and requires a reason only when cancelled', () => {
    const base = { name: ' 에어팟 ', category: '', url: '', imageUrl: '', note: '  ' };
    expect(wishlistItemSchema.parse(base)).toMatchObject({
      name: '에어팟',
      category: null,
      url: null,
      imageUrl: null,
      note: null,
      status: 'planned',
      cancelReason: null,
    });
    expect(
      wishlistItemSchema.parse({ ...base, status: 'purchased', cancelReason: '남은 사유' })
        .cancelReason,
    ).toBeNull();
    expect(() =>
      wishlistItemSchema.parse({ ...base, status: 'cancelled', cancelReason: ' ' }),
    ).toThrow('취소 사유');
    expect(() => wishlistItemSchema.parse({ ...base, url: 'javascript:alert(1)' })).toThrow();
    expect(() => wishlistItemSchema.parse({ ...base, price: '12.5' })).toThrow();
  });
});
