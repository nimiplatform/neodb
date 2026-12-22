import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NeoDbApiClient, getItemCreators, getItemYear } from '@/api/neodb-client';
import {
  encodeNeoDbProxyBaseUrl,
  handleNeoDbProxyRequest,
  INTERNAL_NEODB_COMPANION_ORIGIN,
  NeoDbConnectionStore,
  NeoDbServerOriginAllowlist,
  verifyNeoDbConnection,
  type NeoDbSecretCipher,
} from '../../src-electron/neodb-proxy';
import { startNeoDbWireTestServer } from './neodb-test-server';

describe('NeoDB official REST wire protocol via scoped main-process proxy', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('verifies GET /api/me, encrypts Bearer token via safeStorage cipher, and never exposes raw token to renderer', async () => {
    const server = await startNeoDbWireTestServer();
    cleanups.push(() => server.close());

    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'neodb-store-test-'));
    cleanups.push(() => rm(tempDir, { recursive: true, force: true }));

    // Invalid token must fail closed with 401
    await expect(
      verifyNeoDbConnection({
        serverUrl: server.origin,
        accessToken: 'wrong_token_value',
      }),
    ).rejects.toThrow(/Invalid or expired NeoDB Personal Access Token/i);

    // Valid token verifies GET /api/me
    const verified = await verifyNeoDbConnection({
      serverUrl: server.origin,
      accessToken: server.accessToken,
    });
    expect(verified.username).toBe('alice_reader');
    expect(verified.displayName).toBe('Alice Chen');
    expect(verified.serverOrigin).toBe(server.origin);

    // Simulate OS safeStorage encryption round-trip on disk
    const mockSafeStorageCipher: NeoDbSecretCipher = {
      isAvailable: () => true,
      encrypt: (plaintext) => `ENC:${Buffer.from(plaintext, 'utf8').toString('base64')}`,
      decrypt: (ciphertext) =>
        Buffer.from(ciphertext.replace(/^ENC:/u, ''), 'base64').toString('utf8'),
    };

    const allowlistPath = path.join(tempDir, 'proxy-allowlist.json');
    const connectionPath = path.join(tempDir, 'connection.json');
    const allowlist = new NeoDbServerOriginAllowlist(allowlistPath);
    const store = new NeoDbConnectionStore(connectionPath, allowlist, mockSafeStorageCipher);

    await store.save({
      serverUrl: verified.serverUrl,
      accessToken: server.accessToken,
      username: verified.username,
      displayName: verified.displayName,
      avatar: verified.avatar,
      profileUrl: verified.profileUrl,
    });

    // Disk file must hold encrypted token, never raw plaintext token
    const diskText = await readFile(connectionPath, 'utf8');
    expect(diskText).toContain('accessTokenEncrypted');
    expect(diskText).not.toContain(server.accessToken);

    // Public profile exposed to renderer must never include accessToken
    const publicProfile = store.getPublicProfile();
    expect(publicProfile?.username).toBe('alice_reader');
    expect(JSON.stringify(publicProfile)).not.toContain(server.accessToken);

    // Reloading from disk decrypts cleanly for main-process proxy use
    const reloadedAllowlist = new NeoDbServerOriginAllowlist(allowlistPath);
    await reloadedAllowlist.load();
    const reloadedStore = new NeoDbConnectionStore(
      connectionPath,
      reloadedAllowlist,
      mockSafeStorageCipher,
    );
    const loaded = await reloadedStore.load();
    expect(loaded?.accessToken).toBe(server.accessToken);
    expect(reloadedAllowlist.isAllowed(server.origin)).toBe(true);
  });

  it('exercises /api/me, /api/me/shelf/{type}, /api/catalog/search, /api/{category}/{uuid}, and GET/POST/DELETE /api/me/shelf/item/{uuid}', async () => {
    const server = await startNeoDbWireTestServer();
    cleanups.push(() => server.close());

    const allowlist = new NeoDbServerOriginAllowlist(null, [server.origin]);
    const store = new NeoDbConnectionStore(null, allowlist);
    const savedProfile = await store.save({
      serverUrl: server.origin,
      accessToken: server.accessToken,
      username: server.username,
    });

    const proxyBaseUrl = encodeNeoDbProxyBaseUrl(server.origin, INTERNAL_NEODB_COMPANION_ORIGIN);

    // Wire NeoDbApiClient directly through handleNeoDbProxyRequest (matching main.ts production options!)
    const proxiedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const req = new Request(url, {
        ...init,
        headers: {
          ...(init?.headers instanceof Headers
            ? Object.fromEntries(init.headers.entries())
            : (init?.headers as Record<string, string> | undefined)),
          origin: INTERNAL_NEODB_COMPANION_ORIGIN,
        },
      });
      return handleNeoDbProxyRequest(req, {
        allowlist,
        getActiveAuthHeaders: (origin, connectionId) =>
          store.getAuthHeadersForOrigin(origin, connectionId),
        getActiveConnectionId: () => store.getActiveConnectionId(),
        getActiveServerBasePath: (origin) => store.getBasePathnameForOrigin(origin),
        getActiveServerOrigin: () => store.getActiveServerOrigin(),
        rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
        requireActiveAuth: true,
        requireConnectionId: true,
      });
    };

    const client = new NeoDbApiClient({
      proxyBaseUrl,
      serverOrigin: server.origin,
      connectionId: savedProfile.connectionId,
      fetchImpl: proxiedFetch,
    });

    // 1. GET /api/me
    const me = await client.getMe();
    expect(me.username).toBe('alice_reader');
    expect(me.display_name).toBe('Alice Chen');

    // 2. GET /api/me/shelf/{type} with category filtering
    const completeAll = await client.listShelf({ shelfType: 'complete', page: 1 });
    expect(completeAll.count).toBe(2);
    expect(completeAll.data.map((m) => m.item.uuid)).toEqual([
      'book-left-hand-01',
      'movie-yi-yi-02',
    ]);

    const completeMovies = await client.listShelf({
      shelfType: 'complete',
      category: 'movie',
      page: 1,
    });
    expect(completeMovies.count).toBe(1);
    expect(completeMovies.data[0].item.title).toBe('Yi Yi');

    const wishlist = await client.listShelf({ shelfType: 'wishlist', page: 1 });
    expect(wishlist.count).toBe(1);
    expect(wishlist.data[0].item.title).toBe('Disco Elysium');

    // 3. GET /api/catalog/search
    const searchRes = await client.searchCatalog({ query: 'invisible', category: 'podcast' });
    expect(searchRes.count).toBe(1);
    expect(searchRes.data[0].uuid).toBe('podcast-99pi-05');
    expect(searchRes.data[0].title).toBe('99% Invisible');

    // 4. GET /api/{category}/{uuid} (including music -> /api/album/{uuid})
    const bookDetail = await client.getItemDetail({
      category: 'book',
      uuid: 'book-left-hand-01',
    });
    expect(bookDetail.title).toBe('The Left Hand of Darkness');
    expect(getItemCreators(bookDetail)).toEqual(['Ursula K. Le Guin']);
    expect(getItemYear(bookDetail)).toBe(1969);

    const albumDetail = await client.getItemDetail({
      category: 'music',
      uuid: 'album-in-rainbows-03',
    });
    expect(albumDetail.title).toBe('In Rainbows');
    expect(getItemCreators(albumDetail)).toEqual(['Radiohead']);
    expect(getItemYear(albumDetail)).toBe(2007);

    // 5. Same-origin cover proxying works; foreign-origin cover URL is rejected (returns null)
    const proxiedCover = client.resolveProxiedAssetUrl(bookDetail.cover_image_url);
    expect(proxiedCover).toContain('/_neodb_proxy/');
    const coverRes = await proxiedFetch(proxiedCover!);
    expect(coverRes.status).toBe(200);
    expect(coverRes.headers.get('content-type')).toBe('image/png');
    expect(client.resolveProxiedAssetUrl('https://evil.example/tracker.png')).toBeNull();

    // 6. GET /api/me/shelf/item/{uuid} -> null on 404 (unmarked podcast)
    const unmarked = await client.getItemMark('podcast-99pi-05');
    expect(unmarked).toBeNull();

    // 7. POST /api/me/shelf/item/{uuid} -> writes real mark back to server
    const saveResp = await client.saveItemMark('podcast-99pi-05', {
      shelf_type: 'complete',
      visibility: 1,
      rating_grade: 9,
      comment_text: 'Fascinating deep dives into overlooked urban design.',
      tags: ['design', 'architecture'],
      post_to_fediverse: false,
    });
    expect(saveResp.message).toBe('OK');

    // 8. Verify write-back persisted via GET /api/me/shelf/item/{uuid} and GET /api/me/shelf/complete
    const savedMark = await client.getItemMark('podcast-99pi-05');
    expect(savedMark).not.toBeNull();
    expect(savedMark?.shelf_type).toBe('complete');
    expect(savedMark?.rating_grade).toBe(9);
    expect(savedMark?.visibility).toBe(1);
    expect(savedMark?.comment_text).toBe('Fascinating deep dives into overlooked urban design.');
    expect(savedMark?.tags).toEqual(['design', 'architecture']);

    const completePodcasts = await client.listShelf({
      shelfType: 'complete',
      category: 'podcast',
    });
    expect(completePodcasts.count).toBe(1);
    expect(completePodcasts.data[0].item.uuid).toBe('podcast-99pi-05');

    // 9. Add/update book, movie, and music collections and read each back from the NeoDB service
    await client.saveItemMark('book-left-hand-01', {
      shelf_type: 'wishlist',
      visibility: 0,
      rating_grade: 9,
      comment_text: 'Re-reading Gethen chapters.',
      tags: ['sci-fi', 'reread'],
      post_to_fediverse: false,
    });
    const bookReadback = await client.listShelf({ shelfType: 'wishlist', category: 'book' });
    expect(bookReadback.data.map((m) => m.item.uuid)).toContain('book-left-hand-01');

    await client.saveItemMark('movie-yi-yi-02', {
      shelf_type: 'progress',
      visibility: 1,
      rating_grade: 10,
      comment_text: 'Director cut screening.',
      tags: ['taiwan-cinema'],
      post_to_fediverse: false,
    });
    const movieReadback = await client.listShelf({ shelfType: 'progress', category: 'movie' });
    expect(movieReadback.data.map((m) => m.item.uuid)).toContain('movie-yi-yi-02');

    await client.saveItemMark('album-in-rainbows-03', {
      shelf_type: 'complete',
      visibility: 0,
      rating_grade: 10,
      comment_text: 'Timeless vinyl press.',
      tags: ['art-rock', 'vinyl'],
      post_to_fediverse: false,
    });
    const musicReadback = await client.listShelf({ shelfType: 'complete', category: 'music' });
    expect(musicReadback.data.map((m) => m.item.uuid)).toContain('album-in-rainbows-03');

    // 10. DELETE /api/me/shelf/item/{uuid} removes the mark cleanly
    await client.deleteItemMark('podcast-99pi-05');
    expect(await client.getItemMark('podcast-99pi-05')).toBeNull();

    // Confirm main-process proxy injected Bearer token on authenticated calls
    const postReq = server.requests.find(
      (r) => r.method === 'POST' && r.url === '/api/me/shelf/item/podcast-99pi-05',
    );
    expect(postReq?.authorization).toBe(`Bearer ${server.accessToken}`);
  });
});
