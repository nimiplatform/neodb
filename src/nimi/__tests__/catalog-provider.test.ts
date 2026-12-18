import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { describe, expect, it, vi } from 'vitest';
import { createStarterNeoDbState } from '../../neodb/starterData';
import {
  buildNeoDbCatalogStats,
  dispatchNeoDbCatalogOperation,
  NEODB_CATALOG_INTEGRATION_ID,
  NEODB_CATALOG_OPERATIONS,
  NEODB_GET_STATS_OP,
  NEODB_LIST_ITEMS_OP,
  probeCatalogIntegrationScope,
  serveNeoDbCatalogScope,
} from '../catalog-provider';
import { NIMI_CONNECTION_REQUIRED_REASON_CODE, setRequireRuntimeOverride } from '../runtime';

describe('NeoDB Cross-App Integration Provider (io.github.nimiplatform.neodb.catalog.v1)', () => {
  it('declares catalog.list_items and catalog.get_stats with retryPolicy: none and supportsCancel: false', () => {
    expect(NEODB_CATALOG_INTEGRATION_ID).toBe('io.github.nimiplatform.neodb.catalog.v1');
    expect(NEODB_CATALOG_OPERATIONS).toHaveLength(2);
    for (const op of NEODB_CATALOG_OPERATIONS) {
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
      expect(op.effect).toBe('read');
    }
    expect(NEODB_CATALOG_OPERATIONS.map((o) => o.name)).toEqual([
      NEODB_LIST_ITEMS_OP,
      NEODB_GET_STATS_OP,
    ]);
  });

  it('dispatches catalog.list_items with category, status, minRating10, tag, and limit filters', () => {
    const starter = createStarterNeoDbState();
    const res = dispatchNeoDbCatalogOperation(
      () => starter,
      NEODB_LIST_ITEMS_OP,
      JSON.stringify({ category: 'movie', minRating10: 9, limit: 5 }),
    ) as { totalMatched: number; items: { title: string; stars: number }[] };

    expect(res.totalMatched).toBe(2);
    expect(res.items.map((i) => i.title)).toContain('In the Mood for Love');
    expect(res.items.map((i) => i.title)).toContain('Yi Yi');

    const byTag = dispatchNeoDbCatalogOperation(
      () => starter,
      NEODB_LIST_ITEMS_OP,
      JSON.stringify({ tag: 'book-club' }),
    ) as { totalMatched: number; items: { title: string }[] };
    expect(byTag.totalMatched).toBe(2);

    expect(() =>
      dispatchNeoDbCatalogOperation(() => starter, 'catalog.unknown', '{}'),
    ).toThrow('NEODB_UNSUPPORTED_OPERATION');
    expect(() =>
      dispatchNeoDbCatalogOperation(
        () => starter,
        NEODB_LIST_ITEMS_OP,
        JSON.stringify({ category: 'invalid' }),
      ),
    ).toThrow('NEODB_INVALID_INPUT');
  });

  it('dispatches catalog.get_stats with complete 10-point rating distribution and category counts', () => {
    const starter = createStarterNeoDbState();
    const stats = dispatchNeoDbCatalogOperation(
      () => starter,
      NEODB_GET_STATS_OP,
      '{}',
    ) as ReturnType<typeof buildNeoDbCatalogStats>;

    expect(stats.totalItems).toBe(14);
    expect(stats.countsByCategory.book).toBe(4);
    expect(stats.countsByCategory.movie).toBe(3);
    expect(stats.countsByCategory.podcast).toBe(1);
    expect(stats.ratingDistribution10).toHaveLength(10);
    expect(stats.collectionsCount).toBe(3);
  });

  it('serves live integration calls via direct scope.client.integration and unregisters cleanly on abort', async () => {
    const starter = createStarterNeoDbState();
    const controller = new AbortController();

    const completeProvider = vi.fn().mockImplementation(async () => {
      controller.abort();
      return {};
    });
    const unregisterProvider = vi.fn().mockResolvedValue({});
    const registerProvider = vi.fn().mockResolvedValue({
      targetRef: 'target-neodb-1',
    });
    const pollProvider = vi.fn().mockResolvedValue({
      calls: [
        {
          callId: 'call-stats-1',
          targetRef: 'target-neodb-1',
          operation: NEODB_GET_STATS_OP,
          inputJson: '{}',
        },
      ],
      canceledCallIds: [],
    });

    const provider = {
      registerProvider,
      pollProvider,
      completeProvider,
      unregisterProvider,
    } as unknown as NimiAppIntegrationProvider;

    await serveNeoDbCatalogScope(provider, () => starter, controller.signal);

    expect(registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'io.github.nimiplatform.neodb.catalog.v1',
      }),
    );
    expect(completeProvider).toHaveBeenCalledTimes(1);
    const completedArg = completeProvider.mock.calls[0][0] as {
      callId: string;
      resultJson: string;
      errorCode: string;
    };
    expect(completedArg.callId).toBe('call-stats-1');
    expect(completedArg.errorCode).toBe('');
    const parsedStats = JSON.parse(completedArg.resultJson) as { totalItems: number };
    expect(parsedStats.totalItems).toBe(14);
    expect(unregisterProvider).toHaveBeenCalledWith({ targetRef: 'target-neodb-1' });
  });

  it('omits action when calling requireNimiRuntime for integration probing', async () => {
    const requireSpy = vi.fn().mockResolvedValue({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: false,
    });
    setRequireRuntimeOverride(requireSpy);

    const scope = await probeCatalogIntegrationScope();
    expect(scope).toBeNull();
    expect(requireSpy).toHaveBeenCalledWith({
      feature: 'NeoDB Catalog Integration',
      silent: true,
    });
    expect(requireSpy.mock.calls[0][0]).not.toHaveProperty('action');
  });
});
