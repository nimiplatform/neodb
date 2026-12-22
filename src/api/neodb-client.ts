export type NeoDbShelfType = 'wishlist' | 'progress' | 'complete' | 'dropped';
export type NeoDbCategory = 'book' | 'movie' | 'tv' | 'music' | 'game' | 'podcast';
export type NeoDbVisibility = 0 | 1 | 2;

export const NEODB_SHELF_TABS: readonly {
  readonly id: NeoDbShelfType;
  readonly label: string;
}[] = [
  { id: 'complete', label: 'Complete' },
  { id: 'progress', label: 'In Progress' },
  { id: 'wishlist', label: 'Wishlist' },
  { id: 'dropped', label: 'Dropped' },
];

export const NEODB_CATEGORIES: readonly {
  readonly id: NeoDbCategory;
  readonly label: string;
}[] = [
  { id: 'book', label: 'Book' },
  { id: 'movie', label: 'Movie' },
  { id: 'tv', label: 'TV' },
  { id: 'music', label: 'Music' },
  { id: 'game', label: 'Game' },
  { id: 'podcast', label: 'Podcast' },
];

export const NEODB_VISIBILITY_OPTIONS: readonly {
  readonly value: NeoDbVisibility;
  readonly label: string;
  readonly description: string;
}[] = [
  { value: 0, label: 'Public', description: 'Visible to everyone and federated timelines' },
  { value: 1, label: 'Followers Only', description: 'Visible to approved followers' },
  { value: 2, label: 'Private', description: 'Visible only to you' },
];

export interface NeoDbUserProfile {
  readonly username: string;
  readonly display_name?: string;
  readonly avatar?: string;
  readonly url?: string;
  readonly external_accounts?: readonly {
    readonly platform: string;
    readonly handle: string;
    readonly url?: string | null;
  }[];
  readonly roles?: readonly string[];
}

export interface NeoDbCredit {
  readonly role?: string;
  readonly name: string;
  readonly character_name?: string;
}

export interface NeoDbCatalogItem {
  readonly uuid: string;
  readonly id?: string;
  readonly type?: string;
  readonly url?: string;
  readonly api_url?: string;
  readonly category: string;
  readonly parent_uuid?: string | null;
  readonly title?: string;
  readonly display_title?: string;
  readonly orig_title?: string | null;
  readonly subtitle?: string | null;
  readonly description?: string;
  readonly brief?: string;
  readonly cover_image_url?: string | null;
  readonly rating?: number | null;
  readonly rating_count?: number | null;
  readonly tags?: readonly string[] | null;
  readonly credits?: readonly NeoDbCredit[];
  // Category-specific creator & release fields returned by official NeoDB schemas
  readonly author?: readonly string[];
  readonly translator?: readonly string[];
  readonly publisher?: readonly string[];
  readonly director?: readonly string[];
  readonly playwright?: readonly string[];
  readonly actor?: readonly string[];
  readonly artist?: readonly string[];
  readonly company?: readonly string[];
  readonly developer?: readonly string[];
  readonly host?: readonly string[];
  readonly hosts?: readonly string[];
  readonly genre?: readonly string[];
  readonly language?: readonly string[];
  readonly platform?: readonly string[];
  readonly release_date?: string | null;
  readonly year?: number | null;
  readonly pub_year?: number | null;
  readonly release_year?: number | null;
  readonly pages?: number | string | null;
  readonly isbn?: string | null;
  readonly imdb?: string | null;
  readonly season_count?: number | null;
  readonly episode_count?: number | null;
  readonly track_list?: string | null;
  readonly external_resources?: readonly { readonly url: string }[] | null;
}

export interface NeoDbShelfMark {
  readonly shelf_type: NeoDbShelfType;
  readonly visibility: NeoDbVisibility;
  readonly post_id?: number | null;
  readonly item: NeoDbCatalogItem;
  readonly created_time: string;
  readonly comment_text: string | null;
  readonly rating_grade: number | null;
  readonly tags: readonly string[];
}

export interface NeoDbPaginatedResponse<T> {
  readonly data: readonly T[];
  readonly pages: number;
  readonly count: number;
}

export interface NeoDbMarkInput {
  readonly shelf_type: NeoDbShelfType;
  readonly visibility: NeoDbVisibility;
  readonly rating_grade: number;
  readonly comment_text: string;
  readonly tags: readonly string[];
  readonly post_to_fediverse?: boolean;
}

export class NeoDbApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'NeoDbApiError';
    this.status = status;
  }
}

export const NEODB_CONNECTION_ID_HEADER = 'x-neodb-connection-id';
export const NEODB_CONNECTION_ID_QUERY_PARAM = '_neodb_cid';

export interface NeoDbApiClientOptions {
  readonly proxyBaseUrl: string;
  readonly serverOrigin: string;
  readonly connectionId?: string;
  readonly fetchImpl?: typeof fetch;
}

const SAFE_API_DETAIL_PATH_RE =
  /^\/(?:api\/)?(book|movie|tv|tv\/season|tv\/episode|album|music|game|podcast|podcast\/episode|performance)\/[A-Za-z0-9._-]+$/u;

export function resolveItemDetailApiPath(input: {
  readonly category: string;
  readonly uuid: string;
  readonly apiUrl?: string | null;
}): string {
  const apiUrl = input.apiUrl?.trim();
  if (apiUrl && SAFE_API_DETAIL_PATH_RE.test(apiUrl)) {
    return apiUrl.startsWith('/api/') ? apiUrl : `/api${apiUrl}`;
  }
  const cleanUuid = encodeURIComponent(input.uuid.trim());
  const normalizedCat = input.category.trim().toLowerCase();
  const routeSegment =
    normalizedCat === 'music'
      ? 'album'
      : normalizedCat === 'book' ||
          normalizedCat === 'movie' ||
          normalizedCat === 'tv' ||
          normalizedCat === 'album' ||
          normalizedCat === 'game' ||
          normalizedCat === 'podcast' ||
          normalizedCat === 'performance'
        ? normalizedCat
        : 'book';
  return `/api/${routeSegment}/${cleanUuid}`;
}

export function getItemTitle(item: NeoDbCatalogItem): string {
  return (item.title || item.display_title || '(Untitled)').trim();
}

export function getItemBrief(item: NeoDbCatalogItem): string {
  return (item.description || item.brief || '').trim();
}

export function getItemYear(item: NeoDbCatalogItem): number | null {
  for (const candidate of [item.year, item.pub_year, item.release_year]) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 1000) {
      return Math.trunc(candidate);
    }
  }
  if (typeof item.release_date === 'string' && item.release_date.trim()) {
    const match = /^(\d{4})/u.exec(item.release_date.trim());
    if (match) {
      return Number.parseInt(match[1], 10);
    }
  }
  return null;
}

export function getItemCreators(item: NeoDbCatalogItem): readonly string[] {
  const seen = new Set<string>();
  const addList = (list?: readonly string[]) => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      if (typeof entry === 'string' && entry.trim() && !seen.has(entry.trim())) {
        seen.add(entry.trim());
      }
    }
  };

  addList(item.author);
  addList(item.director);
  addList(item.artist);
  addList(item.developer);
  addList(item.host);
  addList(item.hosts);
  addList(item.playwright);

  if (seen.size === 0 && Array.isArray(item.credits)) {
    for (const credit of item.credits) {
      if (credit?.name?.trim() && !seen.has(credit.name.trim())) {
        seen.add(credit.name.trim());
      }
    }
  }

  return [...seen].slice(0, 8);
}

export function getCategoryLabel(category: string): string {
  const lower = category.trim().toLowerCase();
  const match = NEODB_CATEGORIES.find((c) => c.id === lower);
  if (match) return match.label;
  if (lower === 'album') return 'Music';
  if (lower === 'performance') return 'Performance';
  return category ? category.charAt(0).toUpperCase() + category.slice(1) : 'Work';
}

export function getShelfLabel(shelfType: NeoDbShelfType): string {
  return NEODB_SHELF_TABS.find((t) => t.id === shelfType)?.label ?? shelfType;
}

export function getVisibilityLabel(visibility: number): string {
  return NEODB_VISIBILITY_OPTIONS.find((v) => v.value === visibility)?.label ?? 'Public';
}

export class NeoDbApiClient {
  private readonly proxyBaseUrl: string;
  private readonly proxyOriginPrefix: string;
  private readonly serverBaseSubpath: string;
  private readonly serverOrigin: string;
  private readonly connectionId: string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: NeoDbApiClientOptions) {
    this.proxyBaseUrl = options.proxyBaseUrl.replace(/\/+$/u, '');
    this.serverOrigin = new URL(options.serverOrigin).origin;
    this.connectionId = options.connectionId?.trim() || null;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

    const parsedProxyBase = new URL(this.proxyBaseUrl);
    const segments = parsedProxyBase.pathname.split('/').filter(Boolean);
    if (segments[0] === '_neodb_proxy' && segments.length >= 3) {
      this.proxyOriginPrefix = `${parsedProxyBase.origin}/${segments.slice(0, 3).join('/')}`;
      this.serverBaseSubpath = segments.length > 3 ? `/${segments.slice(3).join('/')}` : '';
    } else {
      this.proxyOriginPrefix = this.proxyBaseUrl;
      this.serverBaseSubpath = '';
    }
  }

  /**
   * Resolves a cover or avatar image URL through the scoped main-process proxy
   * ONLY when the asset lives on the user's configured NeoDB instance origin.
   */
  resolveProxiedAssetUrl(rawAssetUrl: string | null | undefined): string | null {
    if (!rawAssetUrl || !rawAssetUrl.trim()) {
      return null;
    }
    const trimmed = rawAssetUrl.trim();
    const attachConnectionId = (proxiedUrl: string): string => {
      if (!this.connectionId) {
        return proxiedUrl;
      }
      const parsed = new URL(proxiedUrl);
      parsed.searchParams.set(NEODB_CONNECTION_ID_QUERY_PARAM, this.connectionId);
      return parsed.href;
    };
    try {
      if (trimmed.startsWith('/')) {
        if (trimmed.startsWith('//')) {
          return null;
        }
        if (
          this.serverBaseSubpath &&
          (trimmed === this.serverBaseSubpath || trimmed.startsWith(`${this.serverBaseSubpath}/`))
        ) {
          return attachConnectionId(`${this.proxyOriginPrefix}${trimmed}`);
        }
        return attachConnectionId(`${this.proxyBaseUrl}${trimmed}`);
      }
      const parsed = new URL(trimmed);
      if (parsed.origin === this.serverOrigin) {
        if (this.serverBaseSubpath) {
          if (
            parsed.pathname !== this.serverBaseSubpath &&
            !parsed.pathname.startsWith(`${this.serverBaseSubpath}/`)
          ) {
            return null;
          }
          return attachConnectionId(`${this.proxyOriginPrefix}${parsed.pathname}${parsed.search}`);
        }
        return attachConnectionId(`${this.proxyBaseUrl}${parsed.pathname}${parsed.search}`);
      }
      return null;
    } catch {
      return null;
    }
  }

  private async requestJson<T>(
    apiPath: string,
    init: {
      readonly method?: 'GET' | 'POST' | 'DELETE';
      readonly body?: unknown;
      readonly signal?: AbortSignal;
      readonly allow404Null?: boolean;
    } = {},
  ): Promise<T> {
    const method = init.method ?? 'GET';
    const headers: Record<string, string> = {
      accept: 'application/json',
      ...(this.connectionId ? { [NEODB_CONNECTION_ID_HEADER]: this.connectionId } : {}),
    };
    let serializedBody: string | undefined;
    if (init.body !== undefined) {
      headers['content-type'] = 'application/json';
      serializedBody = JSON.stringify(init.body);
    }

    const response = await this.fetchImpl(`${this.proxyBaseUrl}${apiPath}`, {
      method,
      headers,
      ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });

    if (init.allow404Null && response.status === 404) {
      return null as T;
    }

    if (!response.ok) {
      const detail = await readErrorMessage(response);
      throw new NeoDbApiError(
        detail || `NeoDB API request failed (HTTP ${response.status})`,
        response.status,
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  async getMe(signal?: AbortSignal): Promise<NeoDbUserProfile> {
    return this.requestJson<NeoDbUserProfile>('/api/me', { signal });
  }

  async listShelf(options: {
    readonly shelfType: NeoDbShelfType;
    readonly category?: NeoDbCategory | null;
    readonly page?: number;
    readonly signal?: AbortSignal;
  }): Promise<NeoDbPaginatedResponse<NeoDbShelfMark>> {
    const params = new URLSearchParams();
    params.set('page', String(Math.max(1, Math.trunc(options.page ?? 1))));
    if (options.category) {
      params.set('category', options.category);
    }
    const raw = await this.requestJson<Partial<NeoDbPaginatedResponse<NeoDbShelfMark>>>(
      `/api/me/shelf/${options.shelfType}?${params.toString()}`,
      { signal: options.signal },
    );
    const data = Array.isArray(raw?.data) ? raw.data : [];
    return {
      data,
      pages: typeof raw?.pages === 'number' && Number.isFinite(raw.pages) ? raw.pages : 0,
      count: typeof raw?.count === 'number' && Number.isFinite(raw.count) ? raw.count : data.length,
    };
  }

  async searchCatalog(options: {
    readonly query: string;
    readonly category?: NeoDbCategory | null;
    readonly page?: number;
    readonly signal?: AbortSignal;
  }): Promise<NeoDbPaginatedResponse<NeoDbCatalogItem>> {
    const trimmed = options.query.trim();
    if (!trimmed) {
      return { data: [], pages: 0, count: 0 };
    }
    const params = new URLSearchParams();
    params.set('query', trimmed);
    params.set('page', String(Math.max(1, Math.trunc(options.page ?? 1))));
    if (options.category) {
      params.set('category', options.category);
    }
    const raw = await this.requestJson<Partial<NeoDbPaginatedResponse<NeoDbCatalogItem>>>(
      `/api/catalog/search?${params.toString()}`,
      { signal: options.signal },
    );
    const data = Array.isArray(raw?.data) ? raw.data : [];
    return {
      data,
      pages: typeof raw?.pages === 'number' && Number.isFinite(raw.pages) ? raw.pages : 0,
      count: typeof raw?.count === 'number' && Number.isFinite(raw.count) ? raw.count : data.length,
    };
  }

  async getItemDetail(options: {
    readonly category: string;
    readonly uuid: string;
    readonly apiUrl?: string | null;
    readonly signal?: AbortSignal;
  }): Promise<NeoDbCatalogItem> {
    const detailPath = resolveItemDetailApiPath(options);
    return this.requestJson<NeoDbCatalogItem>(detailPath, { signal: options.signal });
  }

  async getItemMark(uuid: string, signal?: AbortSignal): Promise<NeoDbShelfMark | null> {
    const encoded = encodeURIComponent(uuid.trim());
    return this.requestJson<NeoDbShelfMark | null>(`/api/me/shelf/item/${encoded}`, {
      signal,
      allow404Null: true,
    });
  }

  async saveItemMark(
    uuid: string,
    input: NeoDbMarkInput,
    signal?: AbortSignal,
  ): Promise<{ readonly message?: string }> {
    const encoded = encodeURIComponent(uuid.trim());
    const clampedRating = Math.max(0, Math.min(10, Math.trunc(input.rating_grade)));
    const payload = {
      shelf_type: input.shelf_type,
      visibility: input.visibility,
      rating_grade: clampedRating,
      comment_text: input.comment_text.trim(),
      tags: input.tags
        .map((tag) => tag.trim())
        .filter((tag, idx, arr) => tag.length > 0 && arr.indexOf(tag) === idx),
      post_to_fediverse: Boolean(input.post_to_fediverse),
    };
    return this.requestJson<{ readonly message?: string }>(`/api/me/shelf/item/${encoded}`, {
      method: 'POST',
      body: payload,
      signal,
    });
  }

  async deleteItemMark(
    uuid: string,
    signal?: AbortSignal,
  ): Promise<{ readonly message?: string }> {
    const encoded = encodeURIComponent(uuid.trim());
    return this.requestJson<{ readonly message?: string }>(`/api/me/shelf/item/${encoded}`, {
      method: 'DELETE',
      signal,
    });
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as { message?: unknown; error?: unknown; detail?: unknown };
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
      if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
        return parsed.detail.trim();
      }
    } catch {
      // Plain text error body
    }
    return text.slice(0, 200);
  } catch {
    return '';
  }
}
