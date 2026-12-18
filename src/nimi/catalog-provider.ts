import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { computeCatalogAnalytics } from '../neodb/catalog';
import { rating10ToStars } from '../neodb/config';
import { loadNeoDbState } from '../neodb/portability';
import {
  CULTURAL_CATEGORIES,
  SHELF_STATUSES,
  type CulturalCategory,
  type NeoDbState,
  type ShelfStatus,
} from '../neodb/types';
import { guardNimiRuntime } from './runtime';

export const NEODB_CATALOG_INTEGRATION_ID = 'io.github.nimiplatform.neodb.catalog.v1';
export const NEODB_CATALOG_DISPLAY_NAME = 'NeoDB · Personal Cultural Catalog';
export const NEODB_LIST_ITEMS_OP = 'catalog.list_items';
export const NEODB_GET_STATS_OP = 'catalog.get_stats';

export interface NeoDbExportedItem {
  readonly id: string;
  readonly title: string;
  readonly originalTitle: string;
  readonly category: CulturalCategory;
  readonly status: ShelfStatus;
  readonly rating10: number | null;
  readonly stars: number | null;
  readonly year: number | null;
  readonly creator: string;
  readonly tags: readonly string[];
  readonly briefComment: string;
  readonly hasLongReview: boolean;
  readonly markedDate: string;
}

export interface ListCatalogItemsInput {
  readonly category?: CulturalCategory;
  readonly status?: ShelfStatus;
  readonly minRating10?: number;
  readonly tag?: string;
  readonly limit?: number;
}

export interface ListCatalogItemsOutput {
  readonly totalMatched: number;
  readonly items: readonly NeoDbExportedItem[];
}

export interface GetCatalogStatsOutput {
  readonly totalItems: number;
  readonly completedCount: number;
  readonly progressCount: number;
  readonly wishlistCount: number;
  readonly droppedCount: number;
  readonly ratedCount: number;
  readonly reviewsCount: number;
  readonly collectionsCount: number;
  readonly averageRating10: number | null;
  readonly averageStars: number | null;
  readonly countsByCategory: Readonly<Record<CulturalCategory, number>>;
  readonly ratingDistribution10: readonly {
    readonly score10: number;
    readonly stars: number;
    readonly count: number;
  }[];
  readonly topTags: readonly { readonly tag: string; readonly count: number }[];
}

const LIST_ITEMS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    category: { type: 'string', enum: [...CULTURAL_CATEGORIES] },
    status: { type: 'string', enum: [...SHELF_STATUSES] },
    minRating10: { type: 'integer', minimum: 1, maximum: 10 },
    tag: { type: 'string' },
    limit: { type: 'integer', minimum: 1, maximum: 200 },
  },
});

const LIST_ITEMS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalMatched: { type: 'integer' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          originalTitle: { type: 'string' },
          category: { type: 'string', enum: [...CULTURAL_CATEGORIES] },
          status: { type: 'string', enum: [...SHELF_STATUSES] },
          rating10: { type: ['integer', 'null'] },
          stars: { type: ['number', 'null'] },
          year: { type: ['integer', 'null'] },
          creator: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          briefComment: { type: 'string' },
          hasLongReview: { type: 'boolean' },
          markedDate: { type: 'string' },
        },
        required: [
          'id',
          'title',
          'originalTitle',
          'category',
          'status',
          'rating10',
          'stars',
          'year',
          'creator',
          'tags',
          'briefComment',
          'hasLongReview',
          'markedDate',
        ],
      },
    },
  },
  required: ['totalMatched', 'items'],
});

const GET_STATS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {},
});

const GET_STATS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalItems: { type: 'integer' },
    completedCount: { type: 'integer' },
    progressCount: { type: 'integer' },
    wishlistCount: { type: 'integer' },
    droppedCount: { type: 'integer' },
    ratedCount: { type: 'integer' },
    reviewsCount: { type: 'integer' },
    collectionsCount: { type: 'integer' },
    averageRating10: { type: ['number', 'null'] },
    averageStars: { type: ['number', 'null'] },
    countsByCategory: { type: 'object' },
    ratingDistribution10: { type: 'array' },
    topTags: { type: 'array' },
  },
  required: [
    'totalItems',
    'completedCount',
    'progressCount',
    'wishlistCount',
    'droppedCount',
    'ratedCount',
    'reviewsCount',
    'collectionsCount',
    'averageRating10',
    'averageStars',
    'countsByCategory',
    'ratingDistribution10',
    'topTags',
  ],
});

export const NEODB_CATALOG_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: NEODB_LIST_ITEMS_OP,
      displayName: 'List cultural catalog items',
      description:
        'Read books, movies, TV series, music albums, games, and podcasts from NeoDB filtered by category, shelf status, minimum 10-point rating, or tag.',
      inputSchemaJson: LIST_ITEMS_INPUT_SCHEMA,
      outputSchemaJson: LIST_ITEMS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: NEODB_GET_STATS_OP,
      displayName: 'Get Year-in-Culture catalog statistics',
      description:
        'Read summary statistics across NeoDB including shelf counts, category breakdown, 10-point rating distribution, average score, and top tags.',
      inputSchemaJson: GET_STATS_INPUT_SCHEMA,
      outputSchemaJson: GET_STATS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export function selectNeoDbCatalogItems(
  state: NeoDbState,
  input: ListCatalogItemsInput = {},
): ListCatalogItemsOutput {
  const rawLimit =
    typeof input.limit === 'number' && Number.isFinite(input.limit)
      ? Math.trunc(input.limit)
      : 50;
  const limit = Math.max(1, Math.min(200, rawLimit));
  const normalizedTag = (input.tag ?? '').trim().toLowerCase();

  const matched = state.items
    .filter((item) => {
      if (input.category && item.category !== input.category) return false;
      if (input.status && item.status !== input.status) return false;
      if (
        typeof input.minRating10 === 'number' &&
        Number.isFinite(input.minRating10) &&
        (item.rating10 === null || item.rating10 < input.minRating10)
      ) {
        return false;
      }
      if (
        normalizedTag &&
        !item.tags.some((t) => t.trim().toLowerCase() === normalizedTag)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.markedDate.localeCompare(a.markedDate));

  const items: NeoDbExportedItem[] = matched.slice(0, limit).map((item) => ({
    id: item.id,
    title: item.title,
    originalTitle: item.originalTitle,
    category: item.category,
    status: item.status,
    rating10: item.rating10,
    stars: rating10ToStars(item.rating10),
    year: item.year,
    creator: item.creator,
    tags: [...item.tags],
    briefComment: item.briefComment,
    hasLongReview: item.reviewBody.trim().length > 0,
    markedDate: item.markedDate,
  }));

  return {
    totalMatched: matched.length,
    items,
  };
}

export function buildNeoDbCatalogStats(state: NeoDbState): GetCatalogStatsOutput {
  const analytics = computeCatalogAnalytics(state);
  const countsByCategory = {
    book: 0,
    movie: 0,
    tv: 0,
    music: 0,
    game: 0,
    podcast: 0,
  };
  for (const row of analytics.categoryBreakdown) {
    countsByCategory[row.category] = row.count;
  }

  return {
    totalItems: analytics.totalItems,
    completedCount: analytics.completedCount,
    progressCount: analytics.progressCount,
    wishlistCount: analytics.wishlistCount,
    droppedCount: analytics.droppedCount,
    ratedCount: analytics.ratedCount,
    reviewsCount: analytics.reviewsCount,
    collectionsCount: analytics.collectionsCount,
    averageRating10: analytics.averageRating10,
    averageStars: analytics.averageStars,
    countsByCategory,
    ratingDistribution10: analytics.ratingDistribution.map((b) => ({
      score10: b.score10,
      stars: b.stars,
      count: b.count,
    })),
    topTags: analytics.topTags,
  };
}

export function dispatchNeoDbCatalogOperation(
  readState: () => NeoDbState,
  operation: string,
  inputJson: string,
): unknown {
  if (operation === NEODB_GET_STATS_OP) {
    return buildNeoDbCatalogStats(readState());
  }

  if (operation !== NEODB_LIST_ITEMS_OP) {
    throw new Error('NEODB_UNSUPPORTED_OPERATION');
  }

  const parsed = inputJson ? (JSON.parse(inputJson) as unknown) : {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('NEODB_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  let category: CulturalCategory | undefined;
  if (obj.category !== undefined) {
    if (
      typeof obj.category !== 'string' ||
      !(CULTURAL_CATEGORIES as readonly string[]).includes(obj.category)
    ) {
      throw new Error('NEODB_INVALID_INPUT');
    }
    category = obj.category as CulturalCategory;
  }

  let status: ShelfStatus | undefined;
  if (obj.status !== undefined) {
    if (
      typeof obj.status !== 'string' ||
      !(SHELF_STATUSES as readonly string[]).includes(obj.status)
    ) {
      throw new Error('NEODB_INVALID_INPUT');
    }
    status = obj.status as ShelfStatus;
  }

  const minRating10 = typeof obj.minRating10 === 'number' ? obj.minRating10 : undefined;
  const tag = typeof obj.tag === 'string' ? obj.tag : undefined;
  const limit = typeof obj.limit === 'number' ? obj.limit : undefined;

  return selectNeoDbCatalogItems(readState(), {
    category,
    status,
    minRating10,
    tag,
    limit,
  });
}

/**
 * Silent runtime probe for integration calls — intentionally omits `action`
 * per Nimi v2 integration contract.
 */
export async function probeCatalogIntegrationScope(): Promise<NimiAppScope | null> {
  const result = await guardNimiRuntime({
    feature: 'NeoDB Catalog Integration',
    silent: true,
  });
  return result.ok ? result.scope : null;
}

export function extractIntegrationProvider(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    !candidate ||
    typeof candidate.registerProvider !== 'function' ||
    typeof candidate.pollProvider !== 'function' ||
    typeof candidate.completeProvider !== 'function' ||
    typeof candidate.unregisterProvider !== 'function'
  ) {
    return null;
  }
  return candidate as NimiAppIntegrationProvider;
}

export async function serveNeoDbCatalogScope(
  provider: NimiAppIntegrationProvider,
  readState: () => NeoDbState,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: NEODB_CATALOG_INTEGRATION_ID,
    displayName: NEODB_CATALOG_DISPLAY_NAME,
    skill:
      'Read personal cultural catalog items (books, movies, TV series, music albums, games, podcasts) and Year-in-Culture statistics from NeoDB.',
    operations: [...NEODB_CATALOG_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('NEODB_TARGET_MISMATCH');
          }
          const payload = dispatchNeoDbCatalogOperation(
            readState,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^NEODB_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'NEODB_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers NeoDB as a local
 * `integration.provide` provider whenever the Runtime scope is connected.
 * Never opens Nimi Center or interrupts guest browsing.
 */
export function attachNeoDbCatalogProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly readState?: () => NeoDbState;
  } = {},
): () => void {
  const readState = options.readState ?? loadNeoDbState;
  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = extractIntegrationProvider(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveNeoDbCatalogScope(provider, readState, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
