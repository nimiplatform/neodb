import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  connectNeoDbInstance,
  disconnectNeoDbInstance,
  encodeNeoDbProxyBaseUrl,
  handleNeoDbProxyRequest,
  INTERNAL_NEODB_COMPANION_ORIGIN,
  NEODB_CONNECTION_ID_HEADER,
  NEODB_CONNECTION_ID_QUERY_PARAM,
  NeoDbConnectionStore,
  NeoDbServerOriginAllowlist,
  parseNeoDbProxyRequestUrl,
  validateNeoDbServerOrigin,
  type NeoDbConnectionMutationTracker,
  type NeoDbSecretCipher,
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
      expect(body.error).toBe('Upstream cross-origin 307/308 redirect is forbidden.');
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

  it('unconditionally rejects cross-origin 307 and 308 redirects even for bodyless GET/HEAD requests (403, 0 hits)', async () => {
    let targetHits = 0;
    const targetServer = http.createServer((_req, res) => {
      targetHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetOrigin = `http://127.0.0.1:${(targetServer.address() as { port: number }).port}`;

    const sourceServer = http.createServer((req, res) => {
      if (req.url === '/get-307') {
        res.writeHead(307, { Location: `${targetOrigin}/api/me` });
        res.end();
        return;
      }
      if (req.url === '/head-308') {
        res.writeHead(308, { Location: `${targetOrigin}/api/me` });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourceOrigin = `http://127.0.0.1:${(sourceServer.address() as { port: number }).port}`;

    const allowlist = new NeoDbServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeNeoDbProxyBaseUrl(sourceOrigin, INTERNAL_NEODB_COMPANION_ORIGIN);

    const res307 = await handleNeoDbProxyRequest(new Request(`${proxyBase}/get-307`, { method: 'GET' }), {
      allowlist,
      getAccessTokenForOrigin: (origin) => (origin === sourceOrigin ? 'secret-neodb-pat' : null),
      rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
    });
    expect(res307.status).toBe(403);

    const res308 = await handleNeoDbProxyRequest(
      new Request(`${proxyBase}/head-308`, { method: 'HEAD' }),
      {
        allowlist,
        getAccessTokenForOrigin: (origin) => (origin === sourceOrigin ? 'secret-neodb-pat' : null),
        rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      },
    );
    expect(res308.status).toBe(403);
    expect(targetHits).toBe(0);
  });

  it('strips credential headers and credential query parameters on cross-origin 302 redirects and rejects embedded-credential Location URLs', async () => {
    let seenUrl = '';
    let seenHeaders: http.IncomingHttpHeaders = {};
    const targetServer = http.createServer((req, res) => {
      seenUrl = req.url || '';
      seenHeaders = req.headers;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetOrigin = `http://127.0.0.1:${(targetServer.address() as { port: number }).port}`;

    const sourceServer = http.createServer((req, res) => {
      if (req.url?.startsWith('/redirect-query-leak')) {
        res.writeHead(302, {
          Location: `${targetOrigin}/cover.png?page=2&token=secret-pat&access_token=abc&api_key=xyz&${NEODB_CONNECTION_ID_QUERY_PARAM}=cid-1&copied=super-secret-value`,
        });
        res.end();
        return;
      }
      if (req.url === '/redirect-embedded-creds') {
        const parsedTarget = new URL(targetOrigin);
        res.writeHead(302, {
          Location: `http://user:pass@${parsedTarget.host}/api/me`,
        });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourceOrigin = `http://127.0.0.1:${(sourceServer.address() as { port: number }).port}`;

    const allowlist = new NeoDbServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeNeoDbProxyBaseUrl(sourceOrigin, INTERNAL_NEODB_COMPANION_ORIGIN);

    const res = await handleNeoDbProxyRequest(
      new Request(`${proxyBase}/redirect-query-leak?token=super-secret-value`, {
        method: 'GET',
        headers: {
          authorization: 'Bearer renderer-spoofed',
          cookie: 'sessionid=secret',
          'x-api-key': 'secret-api-key',
          'x-auth-token': 'secret-auth-token',
          'x-neodb-token': 'secret-neodb-token',
        },
      }),
      {
        allowlist,
        getActiveAuthHeaders: (origin) =>
          origin === sourceOrigin
            ? {
                authorization: 'Bearer main-process-secret',
                'x-api-key': 'injected-key',
              }
            : null,
        rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      },
    );
    expect(res.status).toBe(200);
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();
    expect(seenHeaders['x-api-key']).toBeUndefined();
    expect(seenHeaders['x-auth-token']).toBeUndefined();
    expect(seenHeaders['x-neodb-token']).toBeUndefined();
    expect(seenUrl).toBe('/cover.png?page=2');

    const embeddedCredsRes = await handleNeoDbProxyRequest(
      new Request(`${proxyBase}/redirect-embedded-creds`),
      {
        allowlist,
        rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      },
    );
    expect(embeddedCredsRes.status).toBe(403);
  });

  it('enforces mutating request connectionId guard (409, 0 upstream hits) including missing, stale, conflicting, and mid-body disconnects', async () => {
    let upstreamHits = 0;
    const server = http.createServer((_req, res) => {
      upstreamHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    const allowlist = new NeoDbServerOriginAllowlist(null, [origin]);
    const store = new NeoDbConnectionStore(null, allowlist);
    const saved = await store.save({
      serverUrl: origin,
      accessToken: 'neodb_pat_mutating_guard',
      username: 'alice',
    });
    const proxyBase = encodeNeoDbProxyBaseUrl(origin, INTERNAL_NEODB_COMPANION_ORIGIN);

    const seenAuthConnectionIds: Array<string | null | undefined> = [];
    const buildOptions = (requireConnectionId = true) => ({
      allowlist,
      getActiveAuthHeaders: (targetOrigin: string, cid?: string | null) => {
        seenAuthConnectionIds.push(cid);
        return store.getAuthHeadersForOrigin(targetOrigin, cid);
      },
      getActiveConnectionId: () => store.getActiveConnectionId(),
      getActiveServerBasePath: (targetOrigin: string) =>
        store.getBasePathnameForOrigin(targetOrigin),
      getActiveServerOrigin: () => store.getActiveServerOrigin(),
      rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      requireActiveAuth: true,
      requireConnectionId,
    });

    // Missing connectionId on POST/DELETE MUST fail closed with 409 even if requireConnectionId is false
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const missingRes = await handleNeoDbProxyRequest(
        new Request(`${proxyBase}/api/me/shelf/item/book-1`, {
          method,
          headers: { origin: INTERNAL_NEODB_COMPANION_ORIGIN, 'content-type': 'application/json' },
          ...(method !== 'DELETE' ? { body: JSON.stringify({ shelf_type: 'complete' }) } : {}),
        }),
        buildOptions(false),
      );
      expect(missingRes.status).toBe(409);
    }

    // Stale connectionId rejected with 409
    const staleRes = await handleNeoDbProxyRequest(
      new Request(`${proxyBase}/api/me/shelf/item/book-1`, {
        method: 'POST',
        headers: {
          origin: INTERNAL_NEODB_COMPANION_ORIGIN,
          'content-type': 'application/json',
          [NEODB_CONNECTION_ID_HEADER]: 'stale-connection-id',
        },
        body: JSON.stringify({ shelf_type: 'complete' }),
      }),
      buildOptions(true),
    );
    expect(staleRes.status).toBe(409);

    // Conflicting header & query connectionId rejected with 409
    const conflictRes = await handleNeoDbProxyRequest(
      new Request(
        `${proxyBase}/api/me/shelf/item/book-1?${NEODB_CONNECTION_ID_QUERY_PARAM}=other-id`,
        {
          method: 'POST',
          headers: {
            origin: INTERNAL_NEODB_COMPANION_ORIGIN,
            'content-type': 'application/json',
            [NEODB_CONNECTION_ID_HEADER]: saved.connectionId,
          },
          body: JSON.stringify({ shelf_type: 'complete' }),
        },
      ),
      buildOptions(true),
    );
    expect(conflictRes.status).toBe(409);
    expect(upstreamHits).toBe(0);

    // Valid matching connectionId succeeds and binds getActiveAuthHeaders(origin, connectionId)
    const okRes = await handleNeoDbProxyRequest(
      new Request(`${proxyBase}/api/me/shelf/item/book-1`, {
        method: 'POST',
        headers: {
          origin: INTERNAL_NEODB_COMPANION_ORIGIN,
          'content-type': 'application/json',
          [NEODB_CONNECTION_ID_HEADER]: saved.connectionId,
        },
        body: JSON.stringify({ shelf_type: 'complete' }),
      }),
      buildOptions(true),
    );
    expect(okRes.status).toBe(200);
    expect(upstreamHits).toBe(1);
    expect(seenAuthConnectionIds).toContain(saved.connectionId);

    // Disconnecting while request body stream is still being buffered aborts before fetch (409, 0 additional hits)
    let releaseBody!: () => void;
    const bodyGate = new Promise<void>((resolve) => {
      releaseBody = resolve;
    });
    const slowBody = new ReadableStream<Uint8Array>({
      async start(controller) {
        await bodyGate;
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ shelf_type: 'complete' })));
        controller.close();
      },
    });
    const midBodyReq = new Request(`${proxyBase}/api/me/shelf/item/book-1`, {
      method: 'POST',
      headers: {
        origin: INTERNAL_NEODB_COMPANION_ORIGIN,
        'content-type': 'application/json',
        [NEODB_CONNECTION_ID_HEADER]: saved.connectionId,
      },
      body: slowBody,
      duplex: 'half',
    } as RequestInit);

    const midBodyPromise = handleNeoDbProxyRequest(midBodyReq, buildOptions(true));
    await store.clear();
    releaseBody();
    const midBodyRes = await midBodyPromise;
    expect(midBodyRes.status).toBe(409);
    expect(upstreamHits).toBe(1);
  });

  it('fails closed when safeStorage is unavailable, never writes plaintext tokens, and purges legacy plaintext on load', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'neodb-safestorage-test-'));
    cleanups.push(() => rm(tempDir, { recursive: true, force: true }));

    const allowlistPath = path.join(tempDir, 'proxy-allowlist.json');
    const connectionPath = path.join(tempDir, 'connection.json');
    const unavailableCipher: NeoDbSecretCipher = {
      isAvailable: () => false,
      encrypt: () => {
        throw new Error('safeStorage unavailable');
      },
      decrypt: () => {
        throw new Error('safeStorage unavailable');
      },
    };

    const allowlist = new NeoDbServerOriginAllowlist(allowlistPath);
    const store = new NeoDbConnectionStore(connectionPath, allowlist, unavailableCipher);

    const secretToken = 'neodb_pat_must_never_touch_disk_plaintext';
    const saved = await store.save({
      serverUrl: 'https://neodb.example.org',
      accessToken: secretToken,
      username: 'alice_reader',
    });

    // Session-only in memory, ZERO plaintext or ciphertext written to disk, disk allowlist stays empty
    expect(saved.sessionOnly).toBe(true);
    expect(store.getAccessTokenForOrigin('https://neodb.example.org')).toBe(secretToken);
    expect(allowlist.isAllowed('https://neodb.example.org')).toBe(true);

    const connDisk = await readFile(connectionPath, 'utf8');
    expect(connDisk).not.toContain(secretToken);
    expect(connDisk).not.toContain('accessToken');
    expect(connDisk).not.toContain('accessTokenEncrypted');

    const allowlistDisk = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(allowlistDisk.origins).toEqual([]);

    // Restarting from disk fails closed with session-only-reconnect hint
    const restartedAllowlist = new NeoDbServerOriginAllowlist(allowlistPath);
    await restartedAllowlist.load();
    const restartedStore = new NeoDbConnectionStore(
      connectionPath,
      restartedAllowlist,
      unavailableCipher,
    );
    expect(await restartedStore.load()).toBeNull();
    expect(restartedStore.getReconnectHint()).toEqual({
      serverUrl: 'https://neodb.example.org',
      username: 'alice_reader',
      reason: 'session-only-reconnect',
    });
    expect(restartedAllowlist.list()).toEqual([]);

    // Legacy plaintext accessToken on disk must be refused AND purged immediately on load
    await writeFile(
      connectionPath,
      JSON.stringify({
        serverUrl: 'https://neodb.example.org',
        accessToken: secretToken,
        username: 'alice_reader',
      }),
      'utf8',
    );
    const legacyStore = new NeoDbConnectionStore(
      connectionPath,
      restartedAllowlist,
      unavailableCipher,
    );
    expect(await legacyStore.load()).toBeNull();
    expect(legacyStore.getReconnectHint()?.reason).toBe('legacy-plaintext-purged');
    const purgedDisk = await readFile(connectionPath, 'utf8');
    expect(purgedDisk).not.toContain(secretToken);
    expect(purgedDisk).not.toContain('accessToken');

    // Encrypted token on disk when safeStorage becomes unavailable fails closed with encryption-unavailable hint
    await writeFile(
      connectionPath,
      JSON.stringify({
        serverUrl: 'https://neodb.example.org',
        accessTokenEncrypted: 'ENC:c2VjcmV0',
        username: 'alice_reader',
      }),
      'utf8',
    );
    const lockedStore = new NeoDbConnectionStore(
      connectionPath,
      restartedAllowlist,
      unavailableCipher,
    );
    expect(await lockedStore.load()).toBeNull();
    expect(lockedStore.getReconnectHint()?.reason).toBe('encryption-unavailable');
    expect(restartedAllowlist.list()).toEqual([]);
  });

  it('serializes concurrent save/clear/load/syncOrigins operations without Windows rename EPERM or save/clear race resurrection', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'neodb-concurrency-test-'));
    cleanups.push(() => rm(tempDir, { recursive: true, force: true }));

    const allowlistPath = path.join(tempDir, 'proxy-allowlist.json');
    const connectionPath = path.join(tempDir, 'connection.json');
    const cipher: NeoDbSecretCipher = {
      isAvailable: () => true,
      encrypt: (p) => `ENC:${Buffer.from(p, 'utf8').toString('base64')}`,
      decrypt: (c) => Buffer.from(c.replace(/^ENC:/u, ''), 'base64').toString('utf8'),
    };

    const allowlist = new NeoDbServerOriginAllowlist(allowlistPath);
    const store = new NeoDbConnectionStore(connectionPath, allowlist, cipher);

    // Wave 1: rapid concurrent save/clear ending with clear() -> MUST NOT resurrect state
    const wave1: Array<Promise<unknown>> = [];
    for (let i = 0; i < 16; i += 1) {
      wave1.push(
        store.save({
          serverUrl: `https://instance-${i}.example.org`,
          accessToken: `neodb_pat_wave1_${i}`,
          username: `user_${i}`,
        }),
      );
      if (i % 3 === 0) {
        wave1.push(store.load());
      }
      if (i % 4 === 0) {
        wave1.push(store.clear());
      }
    }
    wave1.push(store.clear());
    await Promise.all(wave1);

    expect(store.get()).toBeNull();
    expect(allowlist.list()).toEqual([]);
    expect(existsSync(connectionPath)).toBe(false);

    // Wave 2: rapid concurrent clear/save/syncOrigins ending with final save -> exact final winner persists
    const wave2: Array<Promise<unknown>> = [];
    for (let i = 0; i < 16; i += 1) {
      wave2.push(store.clear());
      wave2.push(
        store.save({
          serverUrl: `https://instance-b-${i}.example.org`,
          accessToken: `neodb_pat_wave2_${i}`,
          username: `winner_${i}`,
        }),
      );
    }
    const finalSave = store.save({
      serverUrl: 'https://final-winner.example.org',
      accessToken: 'neodb_pat_final_winner',
      username: 'final_user',
    });
    wave2.push(finalSave);
    await Promise.all(wave2);

    expect(store.get()?.serverOrigin).toBe('https://final-winner.example.org');
    expect(store.get()?.username).toBe('final_user');
    expect(allowlist.list()).toEqual(['https://final-winner.example.org']);

    const reloadAllowlist = new NeoDbServerOriginAllowlist(allowlistPath);
    await reloadAllowlist.load();
    const reloadStore = new NeoDbConnectionStore(connectionPath, reloadAllowlist, cipher);
    const reloaded = await reloadStore.load();
    expect(reloaded?.serverOrigin).toBe('https://final-winner.example.org');
    expect(reloaded?.accessToken).toBe('neodb_pat_final_winner');
    expect(reloadAllowlist.list()).toEqual(['https://final-winner.example.org']);
  });

  it('prevents stale or concurrent connection switches from resurrecting cleared state or binding wrong credentials via connectionMutationEpoch', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'neodb-epoch-test-'));
    cleanups.push(() => rm(tempDir, { recursive: true, force: true }));

    const allowlistPath = path.join(tempDir, 'proxy-allowlist.json');
    const connectionPath = path.join(tempDir, 'connection.json');
    const cipher: NeoDbSecretCipher = {
      isAvailable: () => true,
      encrypt: (p) => `ENC:${Buffer.from(p, 'utf8').toString('base64')}`,
      decrypt: (c) => Buffer.from(c.replace(/^ENC:/u, ''), 'base64').toString('utf8'),
    };

    const allowlist = new NeoDbServerOriginAllowlist(allowlistPath);
    const store = new NeoDbConnectionStore(connectionPath, allowlist, cipher);

    let connectionMutationEpoch = 0;
    const epochTracker: NeoDbConnectionMutationTracker = {
      nextEpoch: () => {
        connectionMutationEpoch += 1;
        return connectionMutationEpoch;
      },
      getEpoch: () => connectionMutationEpoch,
    };

    // Scenario A: slow connect(A) superseded by disconnect() while verification is in-flight
    let releaseVerifyA!: () => void;
    const gateVerifyA = new Promise<void>((resolve) => {
      releaseVerifyA = resolve;
    });

    const connectAPromise = connectNeoDbInstance({
      serverUrl: 'https://server-a.example.org',
      accessToken: 'neodb_pat_server_a',
      connectionStore: store,
      rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      epochTracker,
      verifyConnection: async () => {
        await gateVerifyA;
        return {
          serverUrl: 'https://server-a.example.org',
          serverOrigin: 'https://server-a.example.org',
          username: 'user_a',
          displayName: 'User A',
          avatar: null,
          profileUrl: null,
        };
      },
    });

    await disconnectNeoDbInstance({ connectionStore: store, epochTracker });
    releaseVerifyA();

    await expect(connectAPromise).rejects.toThrow(/superseded/i);
    expect(store.get()).toBeNull();
    expect(allowlist.list()).toEqual([]);
    expect(existsSync(connectionPath)).toBe(false);

    // Scenario B: slow connect(A) superseded by fast connect(B) -> B wins, stale A rejected with 409
    let releaseSlowA!: () => void;
    const gateSlowA = new Promise<void>((resolve) => {
      releaseSlowA = resolve;
    });

    const slowConnectA = connectNeoDbInstance({
      serverUrl: 'https://server-a.example.org',
      accessToken: 'neodb_pat_server_a',
      connectionStore: store,
      rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      epochTracker,
      verifyConnection: async () => {
        await gateSlowA;
        return {
          serverUrl: 'https://server-a.example.org',
          serverOrigin: 'https://server-a.example.org',
          username: 'user_a',
          displayName: 'User A',
          avatar: null,
          profileUrl: null,
        };
      },
    });

    const fastConnectB = await connectNeoDbInstance({
      serverUrl: 'https://server-b.example.org',
      accessToken: 'neodb_pat_server_b',
      connectionStore: store,
      rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
      epochTracker,
      verifyConnection: async () => ({
        serverUrl: 'https://server-b.example.org',
        serverOrigin: 'https://server-b.example.org',
        username: 'user_b',
        displayName: 'User B',
        avatar: null,
        profileUrl: null,
      }),
    });

    releaseSlowA();
    await expect(slowConnectA).rejects.toThrow(/superseded/i);

    expect(fastConnectB.serverOrigin).toBe('https://server-b.example.org');
    expect(store.get()?.serverOrigin).toBe('https://server-b.example.org');
    expect(store.get()?.accessToken).toBe('neodb_pat_server_b');
    expect(store.get()?.username).toBe('user_b');
    expect(allowlist.list()).toEqual(['https://server-b.example.org']);
    expect(store.getAccessTokenForOrigin('https://server-a.example.org')).toBeNull();
  });
});
