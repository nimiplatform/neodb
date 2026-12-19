import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  encodeNeoDbProxyBaseUrl,
  handleNeoDbProxyRequest,
  INTERNAL_NEODB_COMPANION_ORIGIN,
  NeoDbServerOriginAllowlist,
  parseNeoDbProxyRequestUrl,
  validateNeoDbServerOrigin,
} from '../../src-electron/neodb-proxy';

describe('NeoDB scoped main-process proxy security boundaries', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('rejects non-HTTP(S) schemes, cloud metadata endpoints, link-local hosts, embedded credentials, and control chars', () => {
    expect(validateNeoDbServerOrigin('https://neodb.social')).toBe('https://neodb.social');
    expect(validateNeoDbServerOrigin('http://127.0.0.1:8000/api')).toBe('http://127.0.0.1:8000');
    expect(validateNeoDbServerOrigin('https://neodb.example.org:8443')).toBe(
      'https://neodb.example.org:8443',
    );
    expect(validateNeoDbServerOrigin('http://[::1]:8000')).toBe('http://[::1]:8000');

    expect(() => validateNeoDbServerOrigin('file:///etc/passwd')).toThrow();
    expect(() => validateNeoDbServerOrigin('ftp://neodb.social')).toThrow();
    expect(() => validateNeoDbServerOrigin('http://169.254.169.254/latest/meta-data')).toThrow(
      /blocked/i,
    );
    expect(() => validateNeoDbServerOrigin('http://[fd00:ec2::254]/latest')).toThrow(/blocked/i);
    expect(() =>
      validateNeoDbServerOrigin('http://metadata.google.internal/computeMetadata/v1/'),
    ).toThrow(/blocked/i);
    expect(() => validateNeoDbServerOrigin('http://[fe80::1]:8000')).toThrow(/blocked/i);
    expect(() => validateNeoDbServerOrigin('https://user:pass@neodb.social')).toThrow(
      /credentials/i,
    );
    expect(() => validateNeoDbServerOrigin('https://neodb.social/\u0000evil')).toThrow();
    expect(() => validateNeoDbServerOrigin('https://neodb.invalid/')).toThrow(/blocked/i);

    const ipv6Encoded = encodeNeoDbProxyBaseUrl(
      'http://[::1]:8000',
      INTERNAL_NEODB_COMPANION_ORIGIN,
    );
    const parsed = parseNeoDbProxyRequestUrl(
      new URL(`${ipv6Encoded}/api/me/shelf/complete?category=book`),
    );
    expect(parsed.targetOrigin).toBe('http://[::1]:8000');
    expect(parsed.targetUrl.href).toBe('http://[::1]:8000/api/me/shelf/complete?category=book');
  });

  it('rejects arbitrary unconfigured hosts and cross-site requests with 403 (0 requests forwarded)', async () => {
    let unconfiguredHits = 0;
    const unconfiguredServer = http.createServer((_req, res) => {
      unconfiguredHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ leaked: true }));
    });
    await new Promise<void>((resolve) =>
      unconfiguredServer.listen(0, '127.0.0.1', () => resolve()),
    );
    cleanups.push(
      () => new Promise<void>((resolve) => unconfiguredServer.close(() => resolve())),
    );
    const unconfiguredPort = (unconfiguredServer.address() as { port: number }).port;
    const unconfiguredOrigin = `http://127.0.0.1:${unconfiguredPort}`;

    const allowlist = new NeoDbServerOriginAllowlist(null, ['https://neodb.social']);
    const unconfiguredProxyUrl = `${encodeNeoDbProxyBaseUrl(
      unconfiguredOrigin,
      INTERNAL_NEODB_COMPANION_ORIGIN,
    )}/api/me`;

    const unconfiguredRes = await handleNeoDbProxyRequest(new Request(unconfiguredProxyUrl), {
      allowlist,
      rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
    });
    expect(unconfiguredRes.status).toBe(403);
    expect(unconfiguredHits).toBe(0);

    const crossSiteRes = await handleNeoDbProxyRequest(
      new Request(`${INTERNAL_NEODB_COMPANION_ORIGIN}/_neodb_proxy/https/neodb.social/api/me`, {
        headers: {
          origin: 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        },
      }),
      {
        allowlist,
        rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      },
    );
    expect(crossSiteRes.status).toBe(403);
  });

  it('blocks SSRF redirects to cloud metadata or unconfigured origins with 403', async () => {
    const sourceServer = http.createServer((req, res) => {
      if (req.url === '/redirect-metadata') {
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
        return;
      }
      if (req.url === '/redirect-unconfigured') {
        res.writeHead(302, { Location: 'http://127.0.0.1:65431/secret' });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new NeoDbServerOriginAllowlist(null, [sourceOrigin]);
    const proxyBase = encodeNeoDbProxyBaseUrl(sourceOrigin, INTERNAL_NEODB_COMPANION_ORIGIN);

    const metaRes = await handleNeoDbProxyRequest(new Request(`${proxyBase}/redirect-metadata`), {
      allowlist,
      rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
    });
    expect(metaRes.status).toBe(403);

    const unconfiguredRedirectRes = await handleNeoDbProxyRequest(
      new Request(`${proxyBase}/redirect-unconfigured`),
      {
        allowlist,
        rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      },
    );
    expect(unconfiguredRedirectRes.status).toBe(403);
  });

  it('strips Authorization and Cookie on bodyless cross-origin redirects', async () => {
    let seenHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      seenHeaders = {
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetPort = (targetServer.address() as { port: number }).port;
    const targetOrigin = `http://127.0.0.1:${targetPort}`;

    const sourceServer = http.createServer((_req, res) => {
      res.writeHead(302, { Location: `${targetOrigin}/api/me` });
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new NeoDbServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeNeoDbProxyBaseUrl(sourceOrigin, INTERNAL_NEODB_COMPANION_ORIGIN);

    const res = await handleNeoDbProxyRequest(
      new Request(`${proxyBase}/api/redirect-get`, {
        method: 'GET',
        headers: {
          cookie: 'sessionid=sensitive-neodb-cookie',
        },
      }),
      {
        allowlist,
        getAccessTokenForOrigin: (origin) => (origin === sourceOrigin ? 'secret-neodb-pat' : null),
        rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      },
    );

    expect(res.status).toBe(200);
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();
  });

  it('fails closed (403, 0 bytes forwarded) on cross-origin 307 and 308 POST redirects carrying a request body, while stripping Authorization/Cookie on 303 POST->GET', async () => {
    let targetHitCount = 0;
    let targetBytesReceived = 0;
    let lastTargetMethod: string | undefined;
    let lastTargetHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      targetHitCount += 1;
      lastTargetMethod = req.method;
      lastTargetHeaders = {
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
      };
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        targetBytesReceived += Buffer.concat(chunks).length;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetPort = (targetServer.address() as { port: number }).port;
    const targetOrigin = `http://127.0.0.1:${targetPort}`;

    const sourceServer = http.createServer((req, res) => {
      if (req.url === '/redirect-307') {
        res.writeHead(307, { Location: `${targetOrigin}/api/me/shelf/item/book-1` });
        res.end();
        return;
      }
      if (req.url === '/redirect-308') {
        res.writeHead(308, { Location: `${targetOrigin}/api/me/shelf/item/book-1` });
        res.end();
        return;
      }
      if (req.url === '/redirect-303') {
        res.writeHead(303, { Location: `${targetOrigin}/api/me` });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new NeoDbServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeNeoDbProxyBaseUrl(sourceOrigin, INTERNAL_NEODB_COMPANION_ORIGIN);

    for (const pathSegment of ['/redirect-307', '/redirect-308']) {
      const res = await handleNeoDbProxyRequest(
        new Request(`${proxyBase}${pathSegment}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: 'sessionid=secret-cookie',
            origin: INTERNAL_NEODB_COMPANION_ORIGIN,
          },
          body: JSON.stringify({
            shelf_type: 'complete',
            visibility: 2,
            rating_grade: 10,
            comment_text: 'Private review draft',
          }),
        }),
        {
          allowlist,
          getAccessTokenForOrigin: (origin) => (origin === sourceOrigin ? 'secret-neodb-pat' : null),
          rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
        },
      );
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe('Upstream cross-origin redirect with request body is forbidden.');
    }

    // Zero hits & zero bytes forwarded to target server across both 307 and 308
    expect(targetHitCount).toBe(0);
    expect(targetBytesReceived).toBe(0);

    // Cross-origin 303 converts POST -> bodyless GET and strips Authorization & Cookie
    const seeOtherRes = await handleNeoDbProxyRequest(
      new Request(`${proxyBase}/redirect-303`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sessionid=secret-cookie',
          origin: INTERNAL_NEODB_COMPANION_ORIGIN,
        },
        body: JSON.stringify({ shelf_type: 'wishlist', visibility: 0 }),
      }),
      {
        allowlist,
        getAccessTokenForOrigin: (origin) => (origin === sourceOrigin ? 'secret-neodb-pat' : null),
        rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      },
    );
    expect(seeOtherRes.status).toBe(200);
    expect(targetHitCount).toBe(1);
    expect(targetBytesReceived).toBe(0);
    expect(lastTargetMethod).toBe('GET');
    expect(lastTargetHeaders.authorization).toBeUndefined();
    expect(lastTargetHeaders.cookie).toBeUndefined();
  });
});
