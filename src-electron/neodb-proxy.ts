import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const NEODB_PROXY_PREFIX = '/_neodb_proxy';
export const INTERNAL_NEODB_COMPANION_ORIGIN = 'https://neodb.invalid';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const BLOCKED_METADATA_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  '[::ffff:169.254.169.254]',
  '[::ffff:a9fe:a9fe]',
  '[::ffff:a9fe:aa02]',
  '[fd00:ec2::254]',
  'fd00:ec2::254',
  'neodb.invalid',
  'instance-data',
  'metadata',
  'metadata.google.internal',
]);

const ALLOWED_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'PATCH', 'POST', 'PUT']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 3;

export const CREDENTIAL_REQUEST_HEADERS = ['authorization', 'cookie'] as const;

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  ...CREDENTIAL_REQUEST_HEADERS,
  'cache-control',
  'content-type',
  'if-modified-since',
  'if-none-match',
] as const;

const STRIPPED_RESPONSE_HEADERS = new Set([
  'clear-site-data',
  'connection',
  'content-security-policy',
  'content-security-policy-report-only',
  'keep-alive',
  'location',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

export interface NeoDbSecretCipher {
  readonly isAvailable: () => boolean;
  readonly encrypt: (plaintext: string) => string;
  readonly decrypt: (ciphertext: string) => string;
}

export interface NeoDbConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly accessToken: string;
  readonly username: string;
  readonly displayName: string | null;
  readonly avatar: string | null;
  readonly profileUrl: string | null;
  readonly connectedAt: string;
}

export interface NeoDbPublicConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly username: string;
  readonly displayName: string | null;
  readonly avatar: string | null;
  readonly profileUrl: string | null;
  readonly connectedAt: string;
}

export interface VerifiedNeoDbConnection {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly username: string;
  readonly displayName: string | null;
  readonly avatar: string | null;
  readonly profileUrl: string | null;
}

export interface NeoDbProxyHandlerOptions {
  readonly allowlist: NeoDbServerOriginAllowlist;
  readonly fetchImpl?: typeof fetch;
  readonly getAccessTokenForOrigin?: (origin: string) => string | null | undefined;
  readonly rendererOrigin: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ParsedNeoDbProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
}

export class NeoDbProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'NeoDbProxyValidationError';
    this.statusCode = statusCode;
  }
}

export function validateNeoDbAccessToken(rawToken: string): string {
  if (typeof rawToken !== 'string') {
    throw new NeoDbProxyValidationError('NeoDB Personal Access Token must be a string.');
  }
  const stripped = rawToken.trim().replace(/^Bearer\s+/iu, '').trim();
  if (!stripped || stripped.length > 2048 || hasControlChars(stripped) || /\s/u.test(stripped)) {
    throw new NeoDbProxyValidationError(
      'NeoDB Personal Access Token is empty or contains invalid characters.',
    );
  }
  return stripped;
}

export function validateNeoDbServerOrigin(rawUrl: string): string {
  if (typeof rawUrl !== 'string') {
    throw new NeoDbProxyValidationError('NeoDB instance URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlChars(trimmed)) {
    throw new NeoDbProxyValidationError(
      'NeoDB instance URL is empty or contains invalid characters.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new NeoDbProxyValidationError(
      'NeoDB instance URL must be a valid absolute HTTP(S) URL.',
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new NeoDbProxyValidationError(
      'Only http:// and https:// NeoDB instance URLs are allowed.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new NeoDbProxyValidationError('NeoDB instance URL must not embed credentials.');
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new NeoDbProxyValidationError(
      `NeoDB instance host "${parsed.hostname}" is blocked by security policy.`,
      403,
    );
  }

  if (isNeoDbProxyPathname(parsed.pathname)) {
    throw new NeoDbProxyValidationError(
      'NeoDB instance URL cannot target the local proxy path.',
    );
  }

  return parsed.origin;
}

export function normalizeNeoDbServerUrl(rawUrl: string): string {
  const origin = validateNeoDbServerOrigin(rawUrl);
  const parsed = new URL(rawUrl.trim());
  if (parsed.search || parsed.hash) {
    throw new NeoDbProxyValidationError(
      'NeoDB instance URL must not contain query parameters or hash fragments.',
    );
  }
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '').replace(/\/api$/iu, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;
  return `${origin}${subpath}`;
}

export function toPublicConnectionProfile(
  profile: NeoDbConnectionProfile,
): NeoDbPublicConnectionProfile {
  return {
    serverUrl: profile.serverUrl,
    serverOrigin: profile.serverOrigin,
    username: profile.username,
    displayName: profile.displayName,
    avatar: profile.avatar,
    profileUrl: profile.profileUrl,
    connectedAt: profile.connectedAt,
  };
}

export class NeoDbServerOriginAllowlist {
  private readonly origins = new Set<string>();
  private readonly storageFilePath: null | string;

  constructor(storageFilePath: null | string = null, initialUrls: readonly string[] = []) {
    this.storageFilePath = storageFilePath;
    for (const rawUrl of initialUrls) {
      try {
        this.origins.add(validateNeoDbServerOrigin(rawUrl));
      } catch {
        // Ignore invalid initial entries.
      }
    }
  }

  async allowOrigin(rawUrl: string): Promise<string> {
    const canonical = validateNeoDbServerOrigin(rawUrl);
    if (!this.origins.has(canonical)) {
      this.origins.add(canonical);
      await this.persist();
    }
    return canonical;
  }

  isAllowed(origin: string): boolean {
    try {
      const canonical = validateNeoDbServerOrigin(origin);
      return this.origins.has(canonical);
    } catch {
      return false;
    }
  }

  list(): readonly string[] {
    return [...this.origins].sort();
  }

  async load(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as { origins?: unknown };
      if (!Array.isArray(parsed?.origins)) {
        return;
      }
      this.origins.clear();
      for (const item of parsed.origins) {
        if (typeof item !== 'string') {
          continue;
        }
        try {
          this.origins.add(validateNeoDbServerOrigin(item));
        } catch {
          // Skip invalid or retired origins.
        }
      }
    } catch {
      // Allowlist file does not exist yet on fresh install.
    }
  }

  async syncOrigins(rawUrls: readonly string[]): Promise<readonly string[]> {
    const next = new Set<string>();
    for (const item of rawUrls) {
      if (typeof item !== 'string' || !item.trim()) {
        continue;
      }
      try {
        next.add(validateNeoDbServerOrigin(item));
      } catch {
        // Ignore invalid URL drafts.
      }
    }
    this.origins.clear();
    for (const origin of next) {
      this.origins.add(origin);
    }
    await this.persist();
    return this.list();
  }

  async clear(): Promise<void> {
    this.origins.clear();
    await this.persist();
  }

  private async persist(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    const dir = path.dirname(this.storageFilePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    await writeFile(
      this.storageFilePath,
      `${JSON.stringify({ origins: this.list() }, null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
  }
}

interface StoredConnectionFilePayload {
  readonly serverUrl?: unknown;
  readonly accessToken?: unknown;
  readonly accessTokenEncrypted?: unknown;
  readonly username?: unknown;
  readonly displayName?: unknown;
  readonly avatar?: unknown;
  readonly profileUrl?: unknown;
  readonly connectedAt?: unknown;
}

export class NeoDbConnectionStore {
  private profile: NeoDbConnectionProfile | null = null;

  constructor(
    private readonly storageFilePath: string | null,
    private readonly allowlist: NeoDbServerOriginAllowlist,
    private readonly cipher?: NeoDbSecretCipher,
  ) {}

  get(): NeoDbConnectionProfile | null {
    return this.profile;
  }

  getPublicProfile(): NeoDbPublicConnectionProfile | null {
    return this.profile ? toPublicConnectionProfile(this.profile) : null;
  }

  getAccessTokenForOrigin(origin: string): string | null {
    if (!this.profile) {
      return null;
    }
    try {
      const canonical = validateNeoDbServerOrigin(origin);
      return canonical === this.profile.serverOrigin ? this.profile.accessToken : null;
    } catch {
      return null;
    }
  }

  async load(): Promise<NeoDbConnectionProfile | null> {
    if (!this.storageFilePath) {
      return this.profile;
    }
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as StoredConnectionFilePayload;
      const serverUrl = normalizeNeoDbServerUrl(
        typeof parsed?.serverUrl === 'string' ? parsed.serverUrl : '',
      );
      const serverOrigin = new URL(serverUrl).origin;

      let accessToken = '';
      if (
        typeof parsed?.accessTokenEncrypted === 'string' &&
        parsed.accessTokenEncrypted.trim() &&
        this.cipher?.isAvailable()
      ) {
        accessToken = validateNeoDbAccessToken(this.cipher.decrypt(parsed.accessTokenEncrypted));
      } else if (typeof parsed?.accessToken === 'string' && parsed.accessToken.trim()) {
        accessToken = validateNeoDbAccessToken(parsed.accessToken);
      } else {
        this.profile = null;
        return null;
      }

      const username =
        typeof parsed.username === 'string' && parsed.username.trim()
          ? parsed.username.trim()
          : '';
      if (!username) {
        this.profile = null;
        return null;
      }

      this.profile = {
        serverUrl,
        serverOrigin,
        accessToken,
        username,
        displayName:
          typeof parsed.displayName === 'string' && parsed.displayName.trim()
            ? parsed.displayName.trim()
            : null,
        avatar:
          typeof parsed.avatar === 'string' && parsed.avatar.trim() ? parsed.avatar.trim() : null,
        profileUrl:
          typeof parsed.profileUrl === 'string' && parsed.profileUrl.trim()
            ? parsed.profileUrl.trim()
            : null,
        connectedAt:
          typeof parsed.connectedAt === 'string' && parsed.connectedAt.trim()
            ? parsed.connectedAt.trim()
            : new Date().toISOString(),
      };
      await this.allowlist.syncOrigins([serverOrigin]);
      return this.profile;
    } catch {
      this.profile = null;
      return null;
    }
  }

  async save(input: {
    readonly serverUrl: string;
    readonly accessToken: string;
    readonly username: string;
    readonly displayName?: string | null;
    readonly avatar?: string | null;
    readonly profileUrl?: string | null;
    readonly connectedAt?: string;
  }): Promise<NeoDbConnectionProfile> {
    const serverUrl = normalizeNeoDbServerUrl(input.serverUrl);
    const serverOrigin = new URL(serverUrl).origin;
    const accessToken = validateNeoDbAccessToken(input.accessToken);
    const username = typeof input.username === 'string' ? input.username.trim() : '';
    if (!username || hasControlChars(username)) {
      throw new NeoDbProxyValidationError('Verified NeoDB username is required.');
    }

    const next: NeoDbConnectionProfile = {
      serverUrl,
      serverOrigin,
      accessToken,
      username,
      displayName:
        typeof input.displayName === 'string' && input.displayName.trim()
          ? input.displayName.trim()
          : null,
      avatar: typeof input.avatar === 'string' && input.avatar.trim() ? input.avatar.trim() : null,
      profileUrl:
        typeof input.profileUrl === 'string' && input.profileUrl.trim()
          ? input.profileUrl.trim()
          : null,
      connectedAt: input.connectedAt ?? new Date().toISOString(),
    };

    this.profile = next;
    await this.allowlist.syncOrigins([serverOrigin]);

    if (this.storageFilePath) {
      const dir = path.dirname(this.storageFilePath);
      await mkdir(dir, { mode: 0o700, recursive: true });
      const encrypted = this.cipher?.isAvailable() ? this.cipher.encrypt(accessToken) : null;
      const diskPayload = {
        serverUrl: next.serverUrl,
        ...(encrypted ? { accessTokenEncrypted: encrypted } : { accessToken: next.accessToken }),
        username: next.username,
        displayName: next.displayName,
        avatar: next.avatar,
        profileUrl: next.profileUrl,
        connectedAt: next.connectedAt,
      };
      await writeFile(
        this.storageFilePath,
        `${JSON.stringify(diskPayload, null, 2)}\n`,
        { encoding: 'utf8', mode: 0o600 },
      );
    }

    return next;
  }

  async clear(): Promise<void> {
    this.profile = null;
    await this.allowlist.clear();
    if (this.storageFilePath) {
      await rm(this.storageFilePath, { force: true });
    }
  }
}

export function encodeNeoDbProxyBaseUrl(rawServerUrl: string, proxyOrigin: string): string {
  const trimmed = rawServerUrl.trim();
  const normalizedProxyOrigin = new URL(proxyOrigin).origin;
  const existingPrefix = `${normalizedProxyOrigin}${NEODB_PROXY_PREFIX}/`;
  if (trimmed.startsWith(existingPrefix)) {
    return trimmed.replace(/\/+$/u, '');
  }

  const normalizedServerUrl = normalizeNeoDbServerUrl(trimmed);
  const parsed = new URL(normalizedServerUrl);
  const scheme = parsed.protocol === 'https:' ? 'https' : 'http';
  const hostSegment = parsed.hostname.includes(':')
    ? encodeURIComponent(parsed.host)
    : parsed.host;
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;

  return `${normalizedProxyOrigin}${NEODB_PROXY_PREFIX}/${scheme}/${hostSegment}${subpath}`;
}

export function isNeoDbProxyPathname(pathname: string): boolean {
  return pathname === NEODB_PROXY_PREFIX || pathname.startsWith(`${NEODB_PROXY_PREFIX}/`);
}

export function parseNeoDbProxyRequestUrl(requestUrl: URL): ParsedNeoDbProxyTarget {
  const rawHref = requestUrl.href;
  if (hasControlChars(rawHref)) {
    throw new NeoDbProxyValidationError('Proxy request URL contains control characters.');
  }

  const prefixWithSlash = `${NEODB_PROXY_PREFIX}/`;
  if (!requestUrl.pathname.startsWith(prefixWithSlash)) {
    throw new NeoDbProxyValidationError('Invalid NeoDB proxy path prefix.');
  }

  const remainder = requestUrl.pathname.slice(prefixWithSlash.length);
  const segments = remainder.split('/');
  const schemeSegment = segments[0] ?? '';
  const rawHostSegment = segments[1] ?? '';

  if (schemeSegment !== 'http' && schemeSegment !== 'https') {
    throw new NeoDbProxyValidationError('Proxy scheme segment must be http or https.');
  }
  if (!rawHostSegment) {
    throw new NeoDbProxyValidationError('Proxy target host segment is missing.');
  }

  let decodedHost: string;
  try {
    decodedHost = decodeURIComponent(rawHostSegment);
  } catch {
    throw new NeoDbProxyValidationError(
      'Proxy target host segment has invalid percent-encoding.',
    );
  }

  if (!decodedHost || hasControlChars(decodedHost) || /[\\/?#@\s]/u.test(decodedHost)) {
    throw new NeoDbProxyValidationError(
      'Proxy target host segment contains forbidden characters.',
    );
  }

  let candidateBase: URL;
  try {
    candidateBase = new URL(`${schemeSegment}://${decodedHost}`);
  } catch {
    throw new NeoDbProxyValidationError('Proxy target host is not a valid origin.');
  }

  if (
    candidateBase.host.toLowerCase() !== decodedHost.toLowerCase() ||
    candidateBase.pathname !== '/'
  ) {
    throw new NeoDbProxyValidationError(
      'Proxy target host failed canonical host verification.',
    );
  }

  const targetOrigin = validateNeoDbServerOrigin(candidateBase.origin);
  const restSegments = segments.slice(2);
  const restPath = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';

  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = restPath;
  targetUrl.search = requestUrl.search;

  if (targetUrl.origin !== targetOrigin) {
    throw new NeoDbProxyValidationError('Resolved target URL escaped target origin.');
  }

  return { targetOrigin, targetUrl };
}

export async function handleNeoDbProxyRequest(
  request: Request,
  options: NeoDbProxyHandlerOptions,
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const secFetchSite = request.headers.get('sec-fetch-site');
  const requestOrigin = request.headers.get('origin');

  if (
    secFetchSite === 'cross-site' ||
    (requestOrigin !== null && requestOrigin !== options.rendererOrigin)
  ) {
    return Response.json(
      { error: 'Cross-origin access to NeoDB companion proxy is forbidden.' },
      { status: 403 },
    );
  }

  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }
  if (!ALLOWED_METHODS.has(method)) {
    return Response.json({ error: `Unsupported HTTP method: ${method}` }, { status: 405 });
  }

  let parsedTarget: ParsedNeoDbProxyTarget;
  try {
    parsedTarget = parseNeoDbProxyRequestUrl(new URL(request.url));
  } catch (error) {
    const status = error instanceof NeoDbProxyValidationError ? error.statusCode : 400;
    const message = error instanceof Error ? error.message : 'Invalid NeoDB proxy URL.';
    return Response.json({ error: message }, { status });
  }

  if (!options.allowlist.isAllowed(parsedTarget.targetOrigin)) {
    return Response.json(
      { error: 'Target NeoDB instance origin is not authorized.' },
      { status: 403 },
    );
  }

  const forwardedHeaders = new Headers();
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(headerName);
    if (value && !hasControlChars(value)) {
      forwardedHeaders.set(headerName, value);
    }
  }

  // Inject Bearer token inside the main process strictly for the configured NeoDB origin.
  const storedToken = options.getAccessTokenForOrigin?.(parsedTarget.targetOrigin);
  if (storedToken && !hasControlChars(storedToken)) {
    forwardedHeaders.set('authorization', `Bearer ${storedToken}`);
  }

  forwardedHeaders.set('accept-encoding', 'identity');

  const signals: AbortSignal[] = [request.signal];
  if (options.signal) {
    signals.push(options.signal);
  }
  if (options.timeoutMs && options.timeoutMs > 0) {
    signals.push(AbortSignal.timeout(options.timeoutMs));
  }
  const combinedSignal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const bufferedBody = hasBody && request.body ? await request.arrayBuffer() : undefined;

  let currentUrl = parsedTarget.targetUrl;
  let currentMethod = method;
  let currentBody = bufferedBody;
  let upstream: Response | undefined;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      upstream = await fetchImpl(currentUrl, {
        headers: forwardedHeaders,
        method: currentMethod,
        ...(currentBody !== undefined && currentMethod !== 'GET' && currentMethod !== 'HEAD'
          ? { body: currentBody }
          : {}),
        redirect: 'manual',
        signal: combinedSignal,
      });

      if (!REDIRECT_STATUSES.has(upstream.status)) {
        break;
      }

      const locationHeader = upstream.headers.get('location');
      void upstream.body?.cancel().catch(() => undefined);

      if (!locationHeader || hop === MAX_REDIRECT_HOPS) {
        return Response.json(
          { error: 'Upstream NeoDB server returned an invalid or excessive redirect.' },
          { status: 502 },
        );
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(locationHeader, currentUrl);
        validateNeoDbServerOrigin(nextUrl.origin);
      } catch (error) {
        const status = error instanceof NeoDbProxyValidationError ? error.statusCode : 403;
        return Response.json(
          { error: 'Upstream redirect target was blocked by security policy.' },
          { status },
        );
      }

      if (!options.allowlist.isAllowed(nextUrl.origin)) {
        return Response.json(
          { error: 'Upstream redirect to an unconfigured server origin is forbidden.' },
          { status: 403 },
        );
      }

      if (
        upstream.status === 303 ||
        ((upstream.status === 301 || upstream.status === 302) && currentMethod === 'POST')
      ) {
        currentMethod = 'GET';
        currentBody = undefined;
        forwardedHeaders.delete('content-type');
      }

      if (nextUrl.origin !== currentUrl.origin) {
        if (currentBody !== undefined || (currentMethod !== 'GET' && currentMethod !== 'HEAD')) {
          return Response.json(
            { error: 'Upstream cross-origin redirect with request body is forbidden.' },
            { status: 403 },
          );
        }
        for (const headerName of CREDENTIAL_REQUEST_HEADERS) {
          forwardedHeaders.delete(headerName);
        }
      }

      currentUrl = nextUrl;
    }
  } catch (error) {
    if (combinedSignal?.aborted) {
      return new Response(null, { status: 499 });
    }
    return Response.json(
      {
        error:
          error instanceof Error
            ? `Unable to reach NeoDB instance: ${error.message}`
            : 'Unable to reach NeoDB instance.',
      },
      { status: 502 },
    );
  }

  if (!upstream) {
    return Response.json({ error: 'No response from NeoDB instance.' }, { status: 502 });
  }

  const hadContentEncoding = upstream.headers.has('content-encoding');
  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower) || lower.startsWith('access-control-')) {
      return;
    }
    if (hadContentEncoding && (lower === 'content-encoding' || lower === 'content-length')) {
      return;
    }
    responseHeaders.set(key, value);
  });

  responseHeaders.set('x-content-type-options', 'nosniff');
  if (!isMediaContentType(responseHeaders.get('content-type'))) {
    responseHeaders.set('content-security-policy', "sandbox; default-src 'none'");
  }

  const statusWithoutBody =
    upstream.status === 204 || upstream.status === 205 || upstream.status === 304;

  return new Response(statusWithoutBody ? null : upstream.body, {
    headers: responseHeaders,
    status: upstream.status,
  });
}

export async function verifyNeoDbConnection(options: {
  readonly serverUrl: string;
  readonly accessToken: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<VerifiedNeoDbConnection> {
  const serverUrl = normalizeNeoDbServerUrl(options.serverUrl);
  const serverOrigin = new URL(serverUrl).origin;
  const accessToken = validateNeoDbAccessToken(options.accessToken);

  const allowlist = new NeoDbServerOriginAllowlist(null, [serverOrigin]);
  const proxyBase = encodeNeoDbProxyBaseUrl(serverUrl, INTERNAL_NEODB_COMPANION_ORIGIN);
  const proxyOptions: NeoDbProxyHandlerOptions = {
    allowlist,
    fetchImpl: options.fetchImpl,
    getAccessTokenForOrigin: (origin) => (origin === serverOrigin ? accessToken : null),
    rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
    timeoutMs: options.timeoutMs ?? 15_000,
  };

  const meRes = await handleNeoDbProxyRequest(
    new Request(`${proxyBase}/api/me`, {
      headers: { accept: 'application/json' },
      method: 'GET',
    }),
    proxyOptions,
  );

  if (!meRes.ok) {
    const detail = await readErrorSummary(meRes);
    const hint =
      meRes.status === 401 || meRes.status === 403
        ? 'Invalid or expired NeoDB Personal Access Token (ensure read/write scopes)'
        : `Failed to verify NeoDB account via GET /api/me (HTTP ${meRes.status})`;
    throw new NeoDbProxyValidationError(`${hint}${detail ? `: ${detail}` : ''}.`, meRes.status);
  }

  const mePayload = (await safeReadJson(meRes)) as {
    username?: unknown;
    display_name?: unknown;
    avatar?: unknown;
    url?: unknown;
  } | null;

  if (!mePayload || typeof mePayload.username !== 'string' || !mePayload.username.trim()) {
    throw new NeoDbProxyValidationError(
      'Server returned an invalid /api/me response; verify this URL points to a NeoDB instance.',
      502,
    );
  }

  return {
    serverUrl,
    serverOrigin,
    username: mePayload.username.trim(),
    displayName:
      typeof mePayload.display_name === 'string' && mePayload.display_name.trim()
        ? mePayload.display_name.trim()
        : null,
    avatar:
      typeof mePayload.avatar === 'string' && mePayload.avatar.trim()
        ? mePayload.avatar.trim()
        : null,
    profileUrl:
      typeof mePayload.url === 'string' && mePayload.url.trim() ? mePayload.url.trim() : null,
  };
}

async function safeReadJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function readErrorSummary(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as { message?: unknown; detail?: unknown; error?: unknown };
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim().slice(0, 160);
      }
      if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
        return parsed.detail.trim().slice(0, 160);
      }
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim().slice(0, 160);
      }
    } catch {
      // Plain text error body
    }
    return text.slice(0, 160);
  } catch {
    return '';
  }
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  if (BLOCKED_METADATA_HOSTS.has(normalized)) {
    return true;
  }
  if (normalized.endsWith('.invalid')) {
    return true;
  }
  if (normalized.startsWith('169.254.')) {
    return true;
  }
  if (
    normalized.startsWith('[fe80:') ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('[::ffff:a9fe:')
  ) {
    return true;
  }
  return false;
}

function isMediaContentType(contentType: null | string): boolean {
  if (!contentType) {
    return false;
  }
  const lower = contentType.trim().toLowerCase();
  return lower.startsWith('audio/') || lower.startsWith('image/') || lower.startsWith('video/');
}
