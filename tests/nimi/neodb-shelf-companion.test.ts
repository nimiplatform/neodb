import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import { afterEach, describe, expect, it } from 'vitest';
import {
  NeoDbConnectionStore,
  NeoDbServerOriginAllowlist,
} from '../../src-electron/neodb-proxy';
import {
  NEODB_SHELF_INTEGRATION_ID,
  NEODB_SHELF_OPERATIONS,
  NeoDbShelfCompanion,
  SHELF_LIST_ITEMS_OP,
  SHELF_SEARCH_CATALOG_OP,
  type NeoDbShelfIntegrationClient,
} from '../../src-electron/neodb-shelf-companion';
import { startNeoDbWireTestServer } from './neodb-test-server';

function createMockIntegrationClient(
  callsToDeliver: readonly NimiIntegrationProviderCall[],
): {
  readonly client: NeoDbShelfIntegrationClient;
  readonly registered: Array<{ integrationId: string; operationNames: string[] }>;
  readonly completions: Array<{ callId: string; resultJson: string; errorCode: string }>;
  readonly unregistered: string[];
} {
  const registered: Array<{ integrationId: string; operationNames: string[] }> = [];
  const completions: Array<{ callId: string; resultJson: string; errorCode: string }> = [];
  const unregistered: string[] = [];
  let delivered = false;

  const client: NeoDbShelfIntegrationClient = {
    async registerProvider(input) {
      registered.push({
        integrationId: input.integrationId,
        operationNames: input.operations.map((op) => op.name),
      });
      return { targetRef: 'target-neodb-1' } as Awaited<
        ReturnType<NeoDbShelfIntegrationClient['registerProvider']>
      >;
    },
    async pollProvider() {
      if (!delivered) {
        delivered = true;
        return { calls: [...callsToDeliver], canceledCallIds: [] };
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { calls: [], canceledCallIds: [] };
    },
    async completeProvider(input) {
      completions.push({
        callId: input.callId,
        resultJson: input.resultJson ?? '',
        errorCode: input.errorCode ?? '',
      });
      return {} as Awaited<ReturnType<NeoDbShelfIntegrationClient['completeProvider']>>;
    },
    async unregisterProvider(input) {
      unregistered.push(input.targetRef);
      return {} as Awaited<ReturnType<NeoDbShelfIntegrationClient['unregisterProvider']>>;
    },
  };

  return { client, registered, completions, unregistered };
}

describe('NeoDB cross-app integration provider (io.github.nimiplatform.neodb.shelf.v1)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('serves live shelf.list_items and shelf.search_catalog backed by NeoDB without exposing raw Bearer tokens', async () => {
    const server = await startNeoDbWireTestServer();
    cleanups.push(() => server.close());

    const allowlist = new NeoDbServerOriginAllowlist(null, [server.origin]);
    const store = new NeoDbConnectionStore(null, allowlist);
    await store.save({
      serverUrl: server.origin,
      accessToken: server.accessToken,
      username: server.username,
    });

    const mock = createMockIntegrationClient([]);
    const companion = new NeoDbShelfCompanion(mock.client, store, allowlist);
    const controller = new AbortController();

    const listResult = await companion.executeOperation(
      SHELF_LIST_ITEMS_OP,
      JSON.stringify({ shelf_type: 'complete', category: 'book', page: 1, limit: 10 }),
      controller.signal,
    );
    expect(listResult.count).toBe(1);
    expect(listResult.username).toBe('alice_reader');
    const items = listResult.items as Array<{
      ratingGrade: number;
      item: { title: string; creators: string[] };
    }>;
    expect(items[0].ratingGrade).toBe(10);
    expect(items[0].item.title).toBe('The Left Hand of Darkness');
    expect(items[0].item.creators).toEqual(['Ursula K. Le Guin']);
    expect(JSON.stringify(listResult)).not.toContain(server.accessToken);

    const searchResult = await companion.executeOperation(
      SHELF_SEARCH_CATALOG_OP,
      JSON.stringify({ query: 'radiohead', category: 'music' }),
      controller.signal,
    );
    expect(searchResult.count).toBe(1);
    const searchItems = searchResult.items as Array<{ uuid: string; title: string }>;
    expect(searchItems[0].uuid).toBe('album-in-rainbows-03');
    expect(searchItems[0].title).toBe('In Rainbows');
    expect(JSON.stringify(searchResult)).not.toContain(server.accessToken);
  });

  it('fails closed when disconnected or given invalid inputs', async () => {
    const allowlist = new NeoDbServerOriginAllowlist(null, []);
    const store = new NeoDbConnectionStore(null, allowlist);
    const mock = createMockIntegrationClient([]);
    const companion = new NeoDbShelfCompanion(mock.client, store, allowlist);
    const controller = new AbortController();

    await expect(
      companion.executeOperation(SHELF_LIST_ITEMS_OP, '{}', controller.signal),
    ).rejects.toThrow('NEODB_NOT_CONNECTED');

    await expect(
      companion.executeOperation(
        SHELF_SEARCH_CATALOG_OP,
        JSON.stringify({ query: 'Le Guin' }),
        controller.signal,
      ),
    ).rejects.toThrow('NEODB_NOT_CONNECTED');

    // Connected, but invalid inputs must fail closed with NEODB_INVALID_INPUT
    const server = await startNeoDbWireTestServer();
    cleanups.push(() => server.close());
    await store.save({
      serverUrl: server.origin,
      accessToken: server.accessToken,
      username: server.username,
    });

    await expect(
      companion.executeOperation(SHELF_LIST_ITEMS_OP, '{malformed-json', controller.signal),
    ).rejects.toThrow('NEODB_INVALID_INPUT');

    await expect(
      companion.executeOperation(
        SHELF_LIST_ITEMS_OP,
        JSON.stringify({ shelf_type: 'archived' }),
        controller.signal,
      ),
    ).rejects.toThrow('NEODB_INVALID_INPUT');

    await expect(
      companion.executeOperation(
        SHELF_LIST_ITEMS_OP,
        JSON.stringify({ unknownField: 123 }),
        controller.signal,
      ),
    ).rejects.toThrow('NEODB_INVALID_INPUT');

    await expect(
      companion.executeOperation(SHELF_SEARCH_CATALOG_OP, JSON.stringify({ query: '   ' }), controller.signal),
    ).rejects.toThrow('NEODB_INVALID_INPUT');

    await expect(
      companion.executeOperation(
        SHELF_SEARCH_CATALOG_OP,
        JSON.stringify({ query: 'Yi Yi', category: 'invalid-category' }),
        controller.signal,
      ),
    ).rejects.toThrow('NEODB_INVALID_INPUT');
  });

  it('registers provider, serves polled calls, and unregisters cleanly on stop()', async () => {
    const server = await startNeoDbWireTestServer();
    cleanups.push(() => server.close());

    const allowlist = new NeoDbServerOriginAllowlist(null, [server.origin]);
    const store = new NeoDbConnectionStore(null, allowlist);
    await store.save({
      serverUrl: server.origin,
      accessToken: server.accessToken,
      username: server.username,
    });

    const mock = createMockIntegrationClient([
      {
        callId: 'call-list-1',
        targetRef: 'target-neodb-1',
        consumerRef: 'consumer-app-1',
        consumerDisplayName: 'Test Consumer App',
        operation: SHELF_LIST_ITEMS_OP,
        inputJson: JSON.stringify({ shelf_type: 'wishlist' }),
        inputAssets: [],
      },
      {
        callId: 'call-bad-2',
        targetRef: 'target-neodb-1',
        consumerRef: 'consumer-app-1',
        consumerDisplayName: 'Test Consumer App',
        operation: SHELF_SEARCH_CATALOG_OP,
        inputJson: JSON.stringify({ forbidden: true }),
        inputAssets: [],
      },
    ]);

    const companion = new NeoDbShelfCompanion(mock.client, store, allowlist);
    const servePromise = companion.serve();

    await new Promise((resolve) => setTimeout(resolve, 120));
    companion.stop();
    await servePromise;

    expect(mock.registered).toEqual([
      {
        integrationId: NEODB_SHELF_INTEGRATION_ID,
        operationNames: [SHELF_LIST_ITEMS_OP, SHELF_SEARCH_CATALOG_OP],
      },
    ]);

    const listCompletion = mock.completions.find((c) => c.callId === 'call-list-1');
    expect(listCompletion?.errorCode).toBe('');
    expect(JSON.parse(listCompletion?.resultJson || '{}').count).toBe(1);

    const badCompletion = mock.completions.find((c) => c.callId === 'call-bad-2');
    expect(badCompletion?.errorCode).toBe('NEODB_INVALID_INPUT');
    expect(badCompletion?.resultJson).toBe('');

    expect(mock.unregistered).toEqual(['target-neodb-1']);
  });

  it('exposes strictly read-only operations and rejects mutating/unknown cross-app calls with zero HTTP mutations', async () => {
    // Every declared operation must strictly have effect: 'read'
    expect(NEODB_SHELF_OPERATIONS.length).toBeGreaterThan(0);
    for (const op of NEODB_SHELF_OPERATIONS) {
      expect(op.effect).toBe('read');
    }

    const server = await startNeoDbWireTestServer();
    cleanups.push(() => server.close());

    const allowlist = new NeoDbServerOriginAllowlist(null, [server.origin]);
    const store = new NeoDbConnectionStore(null, allowlist);
    await store.save({
      serverUrl: server.origin,
      accessToken: server.accessToken,
      username: server.username,
    });

    const mock = createMockIntegrationClient([
      {
        callId: 'call-mutate-1',
        targetRef: 'target-neodb-1',
        consumerRef: 'consumer-ai-agent',
        consumerDisplayName: 'Test AI Agent',
        operation: 'shelf.save_mark',
        inputJson: JSON.stringify({ uuid: 'book-left-hand-01', rating_grade: 10 }),
        inputAssets: [],
      },
      {
        callId: 'call-delete-2',
        targetRef: 'target-neodb-1',
        consumerRef: 'consumer-ai-agent',
        consumerDisplayName: 'Test AI Agent',
        operation: 'shelf.delete_mark',
        inputJson: JSON.stringify({ uuid: 'book-left-hand-01' }),
        inputAssets: [],
      },
      {
        callId: 'call-read-3',
        targetRef: 'target-neodb-1',
        consumerRef: 'consumer-ai-agent',
        consumerDisplayName: 'Test AI Agent',
        operation: SHELF_LIST_ITEMS_OP,
        inputJson: JSON.stringify({ shelf_type: 'complete' }),
        inputAssets: [],
      },
    ]);

    const companion = new NeoDbShelfCompanion(mock.client, store, allowlist);
    const servePromise = companion.serve();
    await new Promise((resolve) => setTimeout(resolve, 120));
    companion.stop();
    await servePromise;

    expect(mock.completions.find((c) => c.callId === 'call-mutate-1')?.errorCode).toBe(
      'NEODB_OPERATION_UNAVAILABLE',
    );
    expect(mock.completions.find((c) => c.callId === 'call-delete-2')?.errorCode).toBe(
      'NEODB_OPERATION_UNAVAILABLE',
    );
    expect(mock.completions.find((c) => c.callId === 'call-read-3')?.errorCode).toBe('');

    // Verify ZERO mutating HTTP requests (POST/PUT/PATCH/DELETE) ever touched the NeoDB service
    const mutatingRequests = server.requests.filter((r) =>
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method),
    );
    expect(mutatingRequests).toEqual([]);
  });
});
