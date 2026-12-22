import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import {
  encodeNeoDbProxyBaseUrl,
  handleNeoDbProxyRequest,
  INTERNAL_NEODB_COMPANION_ORIGIN,
  NEODB_CONNECTION_ID_HEADER,
  type NeoDbConnectionStore,
  type NeoDbServerOriginAllowlist,
} from './neodb-proxy.js';

export type NeoDbShelfIntegrationClient = Pick<
  NimiElectronAppBusinessServices['integration'],
  'registerProvider' | 'pollProvider' | 'completeProvider' | 'unregisterProvider'
>;

export const NEODB_SHELF_INTEGRATION_ID = 'io.github.nimiplatform.neodb.shelf.v1';
export const NEODB_SHELF_INTEGRATION_DISPLAY_NAME = 'NeoDB · Connected Cultural Shelf';

export const SHELF_LIST_ITEMS_OP = 'shelf.list_items';
export const SHELF_SEARCH_CATALOG_OP = 'shelf.search_catalog';

const VALID_SHELF_TYPES = ['wishlist', 'progress', 'complete', 'dropped'] as const;
const VALID_SHELF_TYPE_SET = new Set<string>(VALID_SHELF_TYPES);

const VALID_CATEGORIES = ['book', 'movie', 'tv', 'music', 'game', 'podcast'] as const;
const VALID_CATEGORY_SET = new Set<string>(VALID_CATEGORIES);

export interface NeoDbIntegrationCatalogItemSummary {
  readonly uuid: string;
  readonly title: string;
  readonly category: string;
  readonly brief: string;
  readonly rating: number | null;
  readonly ratingCount: number | null;
  readonly year: number | null;
  readonly creators: readonly string[];
  readonly url: string | null;
  readonly apiUrl: string | null;
}

export interface NeoDbIntegrationShelfMarkSummary {
  readonly shelfType: string;
  readonly ratingGrade: number | null;
  readonly commentText: string | null;
  readonly tags: readonly string[];
  readonly visibility: number;
  readonly createdTime: string | null;
  readonly item: NeoDbIntegrationCatalogItemSummary;
}

export const NEODB_SHELF_OPERATIONS = [
  {
    name: SHELF_LIST_ITEMS_OP,
    displayName: 'List NeoDB shelf items',
    description:
      'Reads live shelf marks (wishlist, progress, complete, dropped) from your connected NeoDB instance via GET /api/me/shelf/{type}, optionally filtered by category. Never exposes raw Bearer tokens.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        shelf_type: { type: 'string', enum: [...VALID_SHELF_TYPES] },
        category: { type: 'string', enum: [...VALID_CATEGORIES] },
        page: { type: 'integer', minimum: 1, maximum: 100 },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: SHELF_SEARCH_CATALOG_OP,
    displayName: 'Search NeoDB cultural catalog',
    description:
      'Searches your connected NeoDB instance catalog live via GET /api/catalog/search across books, movies, TV, music, games, and podcasts. Never exposes raw Bearer tokens.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200 },
        category: { type: 'string', enum: [...VALID_CATEGORIES] },
        page: { type: 'integer', minimum: 1, maximum: 50 },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: ['query'],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
] as const;

export type NeoDbShelfOperationName = (typeof NEODB_SHELF_OPERATIONS)[number]['name'];
const OPERATION_NAMES = new Set<string>(NEODB_SHELF_OPERATIONS.map((op) => op.name));

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asStringList(value: unknown, maxItems = 12): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim());
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function extractYear(obj: Record<string, unknown>): number | null {
  for (const key of ['year', 'pub_year', 'release_year'] as const) {
    const num = asFiniteNumber(obj[key]);
    if (num !== null && num >= 1000 && num <= 2999) {
      return Math.trunc(num);
    }
  }
  const releaseDate = asNonEmptyString(obj.release_date);
  if (releaseDate) {
    const match = /^(\d{4})/u.exec(releaseDate);
    if (match) {
      return Number.parseInt(match[1], 10);
    }
  }
  return null;
}

function extractCreators(obj: Record<string, unknown>): string[] {
  const seen = new Set<string>();
  const add = (names: readonly string[]) => {
    for (const name of names) {
      if (name && !seen.has(name) && seen.size < 8) {
        seen.add(name);
      }
    }
  };

  for (const field of ['author', 'director', 'artist', 'developer', 'host', 'hosts', 'playwright'] as const) {
    add(asStringList(obj[field], 6));
  }

  if (seen.size === 0 && Array.isArray(obj.credits)) {
    for (const credit of obj.credits) {
      if (credit && typeof credit === 'object' && !Array.isArray(credit)) {
        const name = asNonEmptyString((credit as Record<string, unknown>).name);
        if (name) {
          add([name]);
        }
      }
    }
  }

  return [...seen];
}

function sanitizeCatalogItem(raw: unknown): NeoDbIntegrationCatalogItemSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const uuid = asNonEmptyString(obj.uuid);
  if (!uuid) {
    return null;
  }
  const title =
    asNonEmptyString(obj.title) ?? asNonEmptyString(obj.display_title) ?? '(Untitled)';
  const brief = (
    asNonEmptyString(obj.description) ??
    asNonEmptyString(obj.brief) ??
    ''
  ).slice(0, 320);

  return {
    uuid,
    title,
    category: asNonEmptyString(obj.category) ?? 'other',
    brief,
    rating: asFiniteNumber(obj.rating),
    ratingCount: asFiniteNumber(obj.rating_count),
    year: extractYear(obj),
    creators: extractCreators(obj),
    url: asNonEmptyString(obj.url),
    apiUrl: asNonEmptyString(obj.api_url),
  };
}

function sanitizeShelfMark(raw: unknown): NeoDbIntegrationShelfMarkSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const item = sanitizeCatalogItem(obj.item);
  if (!item) {
    return null;
  }
  const ratingGrade = asFiniteNumber(obj.rating_grade);
  const visibility = asFiniteNumber(obj.visibility);

  return {
    shelfType: asNonEmptyString(obj.shelf_type) ?? 'complete',
    ratingGrade: ratingGrade !== null ? Math.trunc(ratingGrade) : null,
    commentText:
      typeof obj.comment_text === 'string' && obj.comment_text.trim()
        ? obj.comment_text.trim().slice(0, 500)
        : null,
    tags: asStringList(obj.tags, 20),
    visibility: visibility !== null ? Math.trunc(visibility) : 0,
    createdTime: asNonEmptyString(obj.created_time),
    item,
  };
}

function parseJsonObjectInput(rawInputJson: string): Record<string, unknown> {
  const trimmed = rawInputJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('NEODB_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('NEODB_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

function assertOnlyAllowedKeys(
  input: Record<string, unknown>,
  allowed: readonly string[],
): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) {
      throw new Error('NEODB_INVALID_INPUT');
    }
  }
}

function validateSafeIntegerInRange(value: unknown, min: number, max: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new Error('NEODB_INVALID_INPUT');
  }
  return value;
}

export class NeoDbShelfCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly integration: NeoDbShelfIntegrationClient,
    private readonly connectionStore: NeoDbConnectionStore,
    private readonly allowlist: NeoDbServerOriginAllowlist,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  getTargetRef(): string | undefined {
    return this.target;
  }

  async serve(): Promise<void> {
    if (this.lifetime.signal.aborted) {
      return;
    }
    const registration = await this.integration.registerProvider({
      integrationId: NEODB_SHELF_INTEGRATION_ID,
      displayName: NEODB_SHELF_INTEGRATION_DISPLAY_NAME,
      operations: [...NEODB_SHELF_OPERATIONS],
      skill:
        'List live NeoDB shelf items and search the connected NeoDB cultural catalog across books, movies, TV, music, games, and podcasts without exposing raw Bearer tokens. Home grants each operation individually.',
    });
    this.target = registration.targetRef;

    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25_000 });
        if (this.lifetime.signal.aborted) {
          break;
        }
        for (const canceledCallId of batch.canceledCallIds) {
          this.active.get(canceledCallId)?.abort();
        }
        for (const call of batch.calls) {
          void this.handleCall(call).catch(() => {
            // Invalidated sessions cannot deliver completions.
          });
        }
      }
    } finally {
      this.stop();
      if (this.target) {
        try {
          await this.integration.unregisterProvider({ targetRef: this.target });
        } catch {
          // Ignore unregister failure after session invalidation or shutdown.
        }
      }
    }
  }

  stop(): void {
    this.lifetime.abort();
    for (const controller of this.active.values()) {
      controller.abort();
    }
  }

  async executeOperation(
    operation: NeoDbShelfOperationName,
    rawInputJson: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const input = parseJsonObjectInput(rawInputJson);
    signal.throwIfAborted();

    const connection = this.connectionStore.get();
    if (!connection || !this.allowlist.isAllowed(connection.serverOrigin)) {
      throw new Error('NEODB_NOT_CONNECTED');
    }

    const proxyBase = encodeNeoDbProxyBaseUrl(
      connection.serverUrl,
      INTERNAL_NEODB_COMPANION_ORIGIN,
    );

    const callProxy = async (apiPath: string): Promise<Response> => {
      const req = new Request(`${proxyBase}${apiPath}`, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          [NEODB_CONNECTION_ID_HEADER]: connection.connectionId,
        },
      });
      return handleNeoDbProxyRequest(req, {
        allowlist: this.allowlist,
        fetchImpl: this.fetchImpl,
        getActiveAuthHeaders: (origin) =>
          this.connectionStore.getAuthHeadersForOrigin(origin, connection.connectionId),
        getActiveConnectionId: () => this.connectionStore.getActiveConnectionId(),
        getActiveServerBasePath: (origin) => this.connectionStore.getBasePathnameForOrigin(origin),
        getActiveServerOrigin: () => this.connectionStore.getActiveServerOrigin(),
        rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
        requireActiveAuth: true,
        requireConnectionId: true,
        signal,
        timeoutMs: 20_000,
      });
    };

    switch (operation) {
      case SHELF_LIST_ITEMS_OP: {
        assertOnlyAllowedKeys(input, ['shelf_type', 'category', 'page', 'limit']);

        let shelfType = 'complete';
        if (input.shelf_type !== undefined) {
          if (typeof input.shelf_type !== 'string' || !VALID_SHELF_TYPE_SET.has(input.shelf_type)) {
            throw new Error('NEODB_INVALID_INPUT');
          }
          shelfType = input.shelf_type;
        }

        let category: string | null = null;
        if (input.category !== undefined) {
          if (typeof input.category !== 'string' || !VALID_CATEGORY_SET.has(input.category)) {
            throw new Error('NEODB_INVALID_INPUT');
          }
          category = input.category;
        }

        const page =
          input.page !== undefined ? validateSafeIntegerInRange(input.page, 1, 100) : 1;
        const limit =
          input.limit !== undefined ? validateSafeIntegerInRange(input.limit, 1, 50) : 20;

        const params = new URLSearchParams();
        params.set('page', String(page));
        if (category) {
          params.set('category', category);
        }

        const resp = await callProxy(`/api/me/shelf/${shelfType}?${params.toString()}`);
        if (!resp.ok) {
          throw new Error(`NEODB_REQUEST_${resp.status}`);
        }
        const payload = (await resp.json()) as {
          data?: unknown;
          pages?: unknown;
          count?: unknown;
        };
        if (!payload || !Array.isArray(payload.data)) {
          throw new Error('NEODB_UPSTREAM_INVALID');
        }

        const items = payload.data
          .map((row) => sanitizeShelfMark(row))
          .filter((row): row is NeoDbIntegrationShelfMarkSummary => row !== null)
          .slice(0, limit);

        return {
          serverOrigin: connection.serverOrigin,
          username: connection.username,
          shelfType,
          category,
          page,
          pages: asFiniteNumber(payload.pages) ?? (items.length > 0 ? 1 : 0),
          count: asFiniteNumber(payload.count) ?? items.length,
          items,
        };
      }

      case SHELF_SEARCH_CATALOG_OP: {
        assertOnlyAllowedKeys(input, ['query', 'category', 'page', 'limit']);

        if (typeof input.query !== 'string') {
          throw new Error('NEODB_INVALID_INPUT');
        }
        const query = input.query.trim();
        if (query.length < 1 || query.length > 200) {
          throw new Error('NEODB_INVALID_INPUT');
        }

        let category: string | null = null;
        if (input.category !== undefined) {
          if (typeof input.category !== 'string' || !VALID_CATEGORY_SET.has(input.category)) {
            throw new Error('NEODB_INVALID_INPUT');
          }
          category = input.category;
        }

        const page =
          input.page !== undefined ? validateSafeIntegerInRange(input.page, 1, 50) : 1;
        const limit =
          input.limit !== undefined ? validateSafeIntegerInRange(input.limit, 1, 50) : 20;

        const params = new URLSearchParams();
        params.set('query', query);
        params.set('page', String(page));
        if (category) {
          params.set('category', category);
        }

        const resp = await callProxy(`/api/catalog/search?${params.toString()}`);
        if (!resp.ok) {
          throw new Error(`NEODB_REQUEST_${resp.status}`);
        }
        const payload = (await resp.json()) as {
          data?: unknown;
          pages?: unknown;
          count?: unknown;
        };
        if (!payload || !Array.isArray(payload.data)) {
          throw new Error('NEODB_UPSTREAM_INVALID');
        }

        const items = payload.data
          .map((row) => sanitizeCatalogItem(row))
          .filter((row): row is NeoDbIntegrationCatalogItemSummary => row !== null)
          .slice(0, limit);

        return {
          serverOrigin: connection.serverOrigin,
          query,
          category,
          page,
          pages: asFiniteNumber(payload.pages) ?? (items.length > 0 ? 1 : 0),
          count: asFiniteNumber(payload.count) ?? items.length,
          items,
        };
      }
    }
  }

  private async dispatch(
    call: NimiIntegrationProviderCall,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (
      call.targetRef !== this.target ||
      !call.consumerRef ||
      !OPERATION_NAMES.has(call.operation)
    ) {
      throw new Error('NEODB_OPERATION_UNAVAILABLE');
    }
    return this.executeOperation(
      call.operation as NeoDbShelfOperationName,
      call.inputJson,
      signal,
    );
  }

  private async handleCall(call: NimiIntegrationProviderCall): Promise<void> {
    const controller = new AbortController();
    this.active.set(call.callId, controller);
    try {
      let resultJson = '';
      let errorCode = '';
      try {
        resultJson = JSON.stringify(await this.dispatch(call, controller.signal));
      } catch (error) {
        errorCode =
          error instanceof Error && /^NEODB_[A-Z0-9_]+$/u.test(error.message)
            ? error.message
            : 'NEODB_REQUEST_FAILED';
      }
      if (controller.signal.aborted || this.lifetime.signal.aborted) {
        return;
      }
      await this.integration.completeProvider({
        callId: call.callId,
        resultJson,
        errorCode,
      });
    } finally {
      this.active.delete(call.callId);
    }
  }
}
