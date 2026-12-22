import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const NEODB_PROXY_PREFIX = '/_neodb_proxy';
export const INTERNAL_NEODB_COMPANION_ORIGIN = 'https://neodb.invalid';
export const NEODB_CONNECTION_ID_HEADER = 'x-neodb-connection-id';
export const NEODB_CONNECTION_ID_QUERY_PARAM = '_neodb_cid';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function canonicalFileKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

const fileOperationQueues = new Map<string, Promise<unknown>>();

function enqueueFileOperation<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = canonicalFileKey(filePath);
  const previous = fileOperationQueues.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  const cleanup = next
    .then(
      () => undefined,
      () => undefined,
    )
    .then(() => {
      if (fileOperationQueues.get(key) === cleanup) {
        fileOperationQueues.delete(key);
      }
    });
  fileOperationQueues.set(key, cleanup);
  return next;
}

async function serializedReadFile(filePath: string): Promise<string> {
  return enqueueFileOperation(filePath, () => readFile(filePath, 'utf8'));
}

async function atomicWriteFile0600(filePath: string, content: string): Promise<void> {
  await enqueueFileOperation(filePath, async () => {
    const dir = path.dirname(filePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomUUID()}`;
    try {
      await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 });
      await chmod(tempPath, 0o600).catch(() => undefined);
      await rename(tempPath, filePath);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
  });
}

async function serializedRemoveFile(filePath: string): Promise<void> {
  await enqueueFileOperation(filePath, async () => {
    await rm(filePath, { force: true });
  });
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

export const CREDENTIAL_REQUEST_HEADERS = [
  'authorization',
  'cookie',
  'proxy-authorization',
  'x-api-key',
  'x-auth-token',
  'x-access-token',
  'x-csrf-token',
  'x-neodb-token',
] as const;

export const CREDENTIAL_QUERY_KEYS = new Set([
  'access_token',
  'api_key',
  'apikey',
  'auth',
  'authorization',
  'cookie',
  'key',
  'password',
  'pw',
  'secret',
  'session',
  'session_token',
  'token',
  'x-access-token',
  'x-api-key',
  'x-auth-token',
  'x-neodb-token',
  'x_api_key',
]);

const NON_CREDENTIAL_FORWARDED_HEADERS = [
  'accept',
  'accept-language',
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

export type NeoDbReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface NeoDbReconnectHint {
  readonly serverUrl: string;
  readonly username: string;
  readonly reason: NeoDbReconnectReason;
}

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
  readonly connectionId: string;
  readonly sessionOnly: boolean;
}

export interface NeoDbPublicConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly username: string;
  readonly displayName: string | null;
  readonly avatar: string | null;
  readonly profileUrl: string | null;
  readonly connectedAt: string;
  readonly connectionId: string;
  readonly sessionOnly: boolean;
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
  readonly getActiveAuthHeaders?: (
    origin: string,
    connectionId?: string | null,
  ) => Record<string, string> | null;
  readonly getActiveConnectionId?: () => string | null;
  readonly getActiveServerBasePath?: (origin: string) => string | null;
  readonly getActiveServerOrigin?: () => string | null;
  readonly rendererOrigin: string;
  readonly requireActiveAuth?: boolean;
  readonly requireConnectionId?: boolean;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ParsedNeoDbProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
  readonly canonicalPathSegments: readonly string[];
  readonly canonicalPathname: string;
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

export function parseCanonicalPathSegments(rawPathname: string): readonly string[] {
  if (typeof rawPathname !== 'string' || hasControlChars(rawPathname)) {
    throw new NeoDbProxyValidationError('Proxy target path contains control characters.', 400);
  }
  if (rawPathname.includes('\\')) {
    throw new NeoDbProxyValidationError('Proxy target path contains forbidden characters.', 400);
  }

  const trimmedStart = rawPathname.startsWith('/') ? rawPathname.slice(1) : rawPathname;
  if (trimmedStart === '') {
    return [];
  }

  const rawSegments = trimmedStart.split('/');
  const canonical: string[] = [];

  for (let i = 0; i < rawSegments.length; i += 1) {
    const rawSegment = rawSegments[i] ?? '';
    if (rawSegment === '') {
      if (i === rawSegments.length - 1) {
        continue;
      }
      throw new NeoDbProxyValidationError('Proxy target path contains empty segments.', 400);
    }

    if (/%2f|%5c/iu.test(rawSegment)) {
      throw new NeoDbProxyValidationError(
        'Proxy target path segment contains encoded path separators.',
        400,
      );
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new NeoDbProxyValidationError(
        'Proxy target path segment has invalid percent-encoding.',
        400,
      );
    }

    if (decoded.includes('\0') || hasControlChars(decoded)) {
      throw new NeoDbProxyValidationError(
        'Proxy target path segment contains control characters.',
        400,
      );
    }

    if (decoded.includes('/') || decoded.includes('\\')) {
      throw new NeoDbProxyValidationError(
        'Proxy target path segment contains forbidden path separators.',
        400,
      );
    }

    if (decoded === '.' || decoded === '..') {
      throw new NeoDbProxyValidationError(
        'Proxy target path must not contain dot traversal segments.',
        400,
      );
    }

    canonical.push(decoded);
  }

  return canonical;
}

function buildCanonicalPathname(segments: readonly string[]): string {
  if (segments.length === 0) {
    return '/';
  }
  return `/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
}

function isPathnameWithinBase(pathname: string, configuredBasePathname: string): boolean {
  const segments = parseCanonicalPathSegments(pathname);
  const baseSegments = parseCanonicalPathSegments(configuredBasePathname);
  return (
    segments.length >= baseSegments.length &&
    baseSegments.every((seg, idx) => segments[idx] === seg)
  );
}

export function stripQueryCredentials(url: URL): void {
  const keysToDelete: string[] = [];
  for (const key of url.searchParams.keys()) {
    if (CREDENTIAL_QUERY_KEYS.has(key.toLowerCase())) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    url.searchParams.delete(key);
  }
}

function stripCrossOriginQueryCredentials(sourceUrl: URL, targetUrl: URL): void {
  const sourceCredentialValues = new Set<string>();
  for (const [key, value] of sourceUrl.searchParams.entries()) {
    const lower = key.toLowerCase();
    if (!CREDENTIAL_QUERY_KEYS.has(lower) || !value) {
      continue;
    }
    sourceCredentialValues.add(value);
  }

  const keysToDelete: string[] = [];
  for (const [key, value] of targetUrl.searchParams.entries()) {
    const lower = key.toLowerCase();
    if (
      lower === NEODB_CONNECTION_ID_QUERY_PARAM ||
      CREDENTIAL_QUERY_KEYS.has(lower) ||
      (value.length > 0 && sourceCredentialValues.has(value))
    ) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    targetUrl.searchParams.delete(key);
  }
}

export function normalizeNeoDbServerUrl(rawUrl: string): string {
  const origin = validateNeoDbServerOrigin(rawUrl);
  const parsed = new URL(rawUrl.trim());
  if (parsed.search || parsed.hash) {
    throw new NeoDbProxyValidationError(
      'NeoDB instance URL must not contain query parameters or hash fragments.',
    );
  }
  const canonicalSegments = parseCanonicalPathSegments(parsed.pathname);
  const trimmedSegments =
    canonicalSegments.length > 0 &&
    canonicalSegments[canonicalSegments.length - 1]?.toLowerCase() === 'api'
      ? canonicalSegments.slice(0, -1)
      : canonicalSegments;
  const subpath = trimmedSegments.length > 0 ? buildCanonicalPathname(trimmedSegments) : '';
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
    connectionId: profile.connectionId,
    sessionOnly: profile.sessionOnly,
  };
}

export class NeoDbServerOriginAllowlist {
  private readonly origins = new Set<string>();
  private readonly storageFilePath: null | string;
  private opQueue: Promise<unknown> = Promise.resolve();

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

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.opQueue.then(task, task);
    this.opQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async allowOrigin(rawUrl: string): Promise<string> {
    const canonical = validateNeoDbServerOrigin(rawUrl);
    return this.enqueue(async () => {
      if (!this.origins.has(canonical)) {
        this.origins.add(canonical);
        await this.persist();
      }
      return canonical;
    });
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
    return this.enqueue(async () => {
      if (!this.storageFilePath) {
        return;
      }
      try {
        const raw = await serializedReadFile(this.storageFilePath);
        const parsed = JSON.parse(raw) as { origins?: unknown };
        if (!Array.isArray(parsed?.origins)) {
          this.origins.clear();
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
        this.origins.clear();
      }
    });
  }

  async syncOrigins(
    rawUrls: readonly string[],
    options: { readonly persistEmptyOnDisk?: boolean } = {},
  ): Promise<readonly string[]> {
    const next = new Set<string>();
    for (const item of rawUrls) {
      if (typeof item !== 'string' || !item.trim()) {
        continue;
      }
      next.add(validateNeoDbServerOrigin(item));
    }
    return this.enqueue(async () => {
      this.origins.clear();
      for (const origin of next) {
        this.origins.add(origin);
      }
      await this.persist(options.persistEmptyOnDisk ? [] : undefined);
      return this.list();
    });
  }

  async clear(): Promise<void> {
    return this.enqueue(async () => {
      this.origins.clear();
      await this.persist();
    });
  }

  private async persist(overrideOrigins?: readonly string[]): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    const originsToPersist = overrideOrigins ?? this.list();
    await atomicWriteFile0600(
      this.storageFilePath,
      `${JSON.stringify({ origins: originsToPersist }, null, 2)}\n`,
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
  private reconnectHint: NeoDbReconnectHint | null = null;
  private opQueue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storageFilePath: string | null,
    private readonly allowlist: NeoDbServerOriginAllowlist,
    private readonly cipher?: NeoDbSecretCipher,
  ) {}

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.opQueue.then(task, task);
    this.opQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  get(): NeoDbConnectionProfile | null {
    return this.profile;
  }

  getPublicProfile(): NeoDbPublicConnectionProfile | null {
    return this.profile ? toPublicConnectionProfile(this.profile) : null;
  }

  getReconnectHint(): NeoDbReconnectHint | null {
    return this.reconnectHint;
  }

  getActiveConnectionId(): string | null {
    return this.profile?.connectionId ?? null;
  }

  getActiveServerOrigin(): string | null {
    return this.profile?.serverOrigin ?? null;
  }

  getBasePathnameForOrigin(origin: string): string | null {
    if (!this.profile) {
      return null;
    }
    try {
      const canonical = validateNeoDbServerOrigin(origin);
      if (canonical !== this.profile.serverOrigin) {
        return null;
      }
      return new URL(this.profile.serverUrl).pathname;
    } catch {
      return null;
    }
  }

  getAccessTokenForOrigin(origin: string, connectionId?: string | null): string | null {
    if (!this.profile || !this.profile.accessToken) {
      return null;
    }
    if (connectionId !== undefined && connectionId !== null && connectionId !== this.profile.connectionId) {
      return null;
    }
    try {
      const canonical = validateNeoDbServerOrigin(origin);
      return canonical === this.profile.serverOrigin ? this.profile.accessToken : null;
    } catch {
      return null;
    }
  }

  getAuthHeadersForOrigin(
    origin: string,
    connectionId?: string | null,
  ): Record<string, string> | null {
    const token = this.getAccessTokenForOrigin(origin, connectionId);
    if (!token) {
      return null;
    }
    return {
      authorization: `Bearer ${token}`,
    };
  }

  private async writeDiskPayload(payload: Record<string, unknown>): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    await atomicWriteFile0600(this.storageFilePath, `${JSON.stringify(payload, null, 2)}\n`);
  }

  async load(): Promise<NeoDbConnectionProfile | null> {
    return this.enqueue(async () => {
      if (!this.storageFilePath) {
        await this.allowlist.syncOrigins(this.profile ? [this.profile.serverOrigin] : []);
        return this.profile;
      }

      let raw: string;
      try {
        raw = await serializedReadFile(this.storageFilePath);
      } catch {
        this.profile = null;
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([]);
        return null;
      }

      try {
        const parsed = JSON.parse(raw) as StoredConnectionFilePayload;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new NeoDbProxyValidationError('Stored NeoDB connection payload is invalid.');
        }

        const serverUrl = normalizeNeoDbServerUrl(
          typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '',
        );
        const serverOrigin = new URL(serverUrl).origin;
        const username =
          typeof parsed.username === 'string' && parsed.username.trim()
            ? parsed.username.trim()
            : '';
        if (!username || hasControlChars(username)) {
          throw new NeoDbProxyValidationError('Stored NeoDB username is invalid.');
        }

        const displayName =
          typeof parsed.displayName === 'string' && parsed.displayName.trim()
            ? parsed.displayName.trim()
            : null;
        const avatar =
          typeof parsed.avatar === 'string' && parsed.avatar.trim() ? parsed.avatar.trim() : null;
        const profileUrl =
          typeof parsed.profileUrl === 'string' && parsed.profileUrl.trim()
            ? parsed.profileUrl.trim()
            : null;
        const connectedAt =
          typeof parsed.connectedAt === 'string' && parsed.connectedAt.trim()
            ? parsed.connectedAt.trim()
            : new Date().toISOString();

        const hasLegacyPlaintext =
          (typeof parsed.accessToken === 'string' && parsed.accessToken.trim().length > 0) ||
          'accessToken' in parsed;
        const hasEncryptedField =
          typeof parsed.accessTokenEncrypted === 'string' &&
          parsed.accessTokenEncrypted.trim().length > 0;

        let decryptedToken: string | null = null;
        if (hasEncryptedField && this.cipher?.isAvailable()) {
          try {
            decryptedToken = validateNeoDbAccessToken(
              this.cipher.decrypt((parsed.accessTokenEncrypted as string).trim()),
            );
          } catch {
            decryptedToken = null;
          }
        }

        if (decryptedToken) {
          if (hasLegacyPlaintext) {
            await this.writeDiskPayload({
              serverUrl,
              accessTokenEncrypted: (parsed.accessTokenEncrypted as string).trim(),
              username,
              displayName,
              avatar,
              profileUrl,
              connectedAt,
            });
          }

          this.profile = {
            serverUrl,
            serverOrigin,
            accessToken: decryptedToken,
            username,
            displayName,
            avatar,
            profileUrl,
            connectedAt,
            connectionId: randomUUID(),
            sessionOnly: false,
          };
          this.reconnectHint = null;
          await this.allowlist.syncOrigins([serverOrigin]);
          return this.profile;
        }

        // Fail closed: NEVER accept plaintext accessToken from disk. Purge legacy plaintext immediately.
        this.profile = null;
        if (hasLegacyPlaintext) {
          await this.writeDiskPayload({
            serverUrl,
            ...(hasEncryptedField
              ? { accessTokenEncrypted: (parsed.accessTokenEncrypted as string).trim() }
              : {}),
            username,
            displayName,
            avatar,
            profileUrl,
            connectedAt,
          });
          this.reconnectHint = {
            serverUrl,
            username,
            reason: 'legacy-plaintext-purged',
          };
        } else if (hasEncryptedField) {
          this.reconnectHint = {
            serverUrl,
            username,
            reason: 'encryption-unavailable',
          };
        } else {
          this.reconnectHint = {
            serverUrl,
            username,
            reason: 'session-only-reconnect',
          };
        }

        await this.allowlist.syncOrigins([]);
        return null;
      } catch {
        if (raw.includes('accessToken')) {
          await serializedRemoveFile(this.storageFilePath).catch(() => undefined);
        }
        this.profile = null;
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([]);
        return null;
      }
    });
  }

  async save(
    input: {
      readonly serverUrl: string;
      readonly accessToken: string;
      readonly username: string;
      readonly displayName?: string | null;
      readonly avatar?: string | null;
      readonly profileUrl?: string | null;
      readonly connectedAt?: string;
    },
    options: { readonly shouldCommit?: () => boolean } = {},
  ): Promise<NeoDbConnectionProfile> {
    const serverUrl = normalizeNeoDbServerUrl(input.serverUrl);
    const serverOrigin = new URL(serverUrl).origin;
    const accessToken = validateNeoDbAccessToken(input.accessToken);
    const username = typeof input.username === 'string' ? input.username.trim() : '';
    if (!username || hasControlChars(username)) {
      throw new NeoDbProxyValidationError('Verified NeoDB username is required.');
    }

    const displayName =
      typeof input.displayName === 'string' && input.displayName.trim()
        ? input.displayName.trim()
        : null;
    const avatar =
      typeof input.avatar === 'string' && input.avatar.trim() ? input.avatar.trim() : null;
    const profileUrl =
      typeof input.profileUrl === 'string' && input.profileUrl.trim()
        ? input.profileUrl.trim()
        : null;
    const connectedAt =
      typeof input.connectedAt === 'string' && input.connectedAt.trim()
        ? input.connectedAt.trim()
        : new Date().toISOString();

    return this.enqueue(async () => {
      if (options.shouldCommit && !options.shouldCommit()) {
        throw new NeoDbProxyValidationError(
          'NeoDB connection change was superseded by a newer connect or disconnect request.',
          409,
        );
      }

      let encryptedToken: string | null = null;
      if (this.cipher?.isAvailable()) {
        try {
          const candidate = this.cipher.encrypt(accessToken);
          if (typeof candidate === 'string' && candidate.trim()) {
            encryptedToken = candidate.trim();
          }
        } catch {
          encryptedToken = null;
        }
      }
      const sessionOnly = encryptedToken === null;

      const next: NeoDbConnectionProfile = {
        serverUrl,
        serverOrigin,
        accessToken,
        username,
        displayName,
        avatar,
        profileUrl,
        connectedAt,
        connectionId: randomUUID(),
        sessionOnly,
      };

      if (this.storageFilePath) {
        // NEVER persist plaintext accessToken to disk. When OS safeStorage encryption is
        // unavailable, store only non-sensitive server metadata (overwriting any stale legacy
        // plaintext token) and keep the Bearer token strictly in session-only process memory.
        await this.writeDiskPayload({
          serverUrl: next.serverUrl,
          ...(encryptedToken ? { accessTokenEncrypted: encryptedToken } : {}),
          username: next.username,
          displayName: next.displayName,
          avatar: next.avatar,
          profileUrl: next.profileUrl,
          connectedAt: next.connectedAt,
        });
      }

      this.profile = next;
      this.reconnectHint = null;
      // Evict any prior server origin immediately; in session-only mode keep disk allowlist empty.
      await this.allowlist.syncOrigins([serverOrigin], { persistEmptyOnDisk: sessionOnly });

      return next;
    });
  }

  async clear(): Promise<void> {
    return this.enqueue(async () => {
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.clear();
      if (this.storageFilePath) {
        await serializedRemoveFile(this.storageFilePath);
      }
    });
  }
}

export interface NeoDbConnectionMutationTracker {
  readonly nextEpoch: () => number;
  readonly getEpoch: () => number;
}

export async function connectNeoDbInstance(options: {
  readonly serverUrl: string;
  readonly accessToken: string;
  readonly connectionStore: NeoDbConnectionStore;
  readonly rendererOrigin: string;
  readonly epochTracker: NeoDbConnectionMutationTracker;
  readonly verifyConnection?: typeof verifyNeoDbConnection;
}): Promise<NeoDbPublicConnectionProfile & { readonly proxyBaseUrl: string }> {
  const epoch = options.epochTracker.nextEpoch();
  const verify = options.verifyConnection ?? verifyNeoDbConnection;
  const verified = await verify({
    serverUrl: options.serverUrl,
    accessToken: options.accessToken,
  });
  if (epoch !== options.epochTracker.getEpoch()) {
    throw new NeoDbProxyValidationError(
      'NeoDB connection request was superseded by a newer connect or disconnect request.',
      409,
    );
  }
  const saved = await options.connectionStore.save(
    {
      serverUrl: verified.serverUrl,
      accessToken: options.accessToken,
      username: verified.username,
      displayName: verified.displayName,
      avatar: verified.avatar,
      profileUrl: verified.profileUrl,
    },
    {
      shouldCommit: () => epoch === options.epochTracker.getEpoch(),
    },
  );
  if (epoch !== options.epochTracker.getEpoch()) {
    throw new NeoDbProxyValidationError(
      'NeoDB connection request was superseded by a newer connect or disconnect request.',
      409,
    );
  }
  const pub = toPublicConnectionProfile(saved);
  return {
    ...pub,
    proxyBaseUrl: encodeNeoDbProxyBaseUrl(pub.serverUrl, options.rendererOrigin),
  };
}

export async function disconnectNeoDbInstance(options: {
  readonly connectionStore: NeoDbConnectionStore;
  readonly epochTracker: NeoDbConnectionMutationTracker;
}): Promise<{ readonly ok: true }> {
  options.epochTracker.nextEpoch();
  await options.connectionStore.clear();
  return { ok: true };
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
  const rawRestPath = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';
  const canonicalPathSegments = parseCanonicalPathSegments(rawRestPath);
  const canonicalPathname = buildCanonicalPathname(canonicalPathSegments);

  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = canonicalPathname;
  targetUrl.search = requestUrl.search;

  if (targetUrl.origin !== targetOrigin) {
    throw new NeoDbProxyValidationError('Resolved target URL escaped target origin.');
  }

  return { targetOrigin, targetUrl, canonicalPathSegments, canonicalPathname };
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

  // Extract internal connection correlation ID from header or query and ALWAYS strip the internal param.
  const headerConnectionId = request.headers.get(NEODB_CONNECTION_ID_HEADER)?.trim() || null;
  const queryConnectionId =
    parsedTarget.targetUrl.searchParams.get(NEODB_CONNECTION_ID_QUERY_PARAM)?.trim() || null;
  parsedTarget.targetUrl.searchParams.delete(NEODB_CONNECTION_ID_QUERY_PARAM);

  if (
    headerConnectionId !== null &&
    queryConnectionId !== null &&
    headerConnectionId !== queryConnectionId
  ) {
    return Response.json(
      { error: 'Conflicting NeoDB session connection identifiers.' },
      { status: 409 },
    );
  }
  const suppliedConnectionId = headerConnectionId ?? queryConnectionId;

  if (!options.allowlist.isAllowed(parsedTarget.targetOrigin)) {
    return Response.json(
      { error: 'Target NeoDB instance origin is not authorized.' },
      { status: 403 },
    );
  }

  if (options.getActiveServerOrigin) {
    const activeOriginRaw = options.getActiveServerOrigin();
    let canonicalActiveOrigin: string | null = null;
    if (activeOriginRaw) {
      try {
        canonicalActiveOrigin = validateNeoDbServerOrigin(activeOriginRaw);
      } catch {
        canonicalActiveOrigin = null;
      }
    }
    if (!canonicalActiveOrigin || canonicalActiveOrigin !== parsedTarget.targetOrigin) {
      return Response.json(
        { error: 'Target NeoDB instance origin does not match the selected server.' },
        { status: 403 },
      );
    }
  }

  const isMutatingMethod = method !== 'GET' && method !== 'HEAD';
  const checkConnectionIdMismatch = (): Response | null => {
    if (!options.getActiveConnectionId) {
      return null;
    }
    const activeConnectionId = options.getActiveConnectionId();
    const enforceConnectionId = options.requireConnectionId !== false || isMutatingMethod;
    if (
      (enforceConnectionId &&
        (!suppliedConnectionId ||
          !activeConnectionId ||
          suppliedConnectionId !== activeConnectionId)) ||
      (!enforceConnectionId &&
        suppliedConnectionId !== null &&
        (!activeConnectionId || suppliedConnectionId !== activeConnectionId))
    ) {
      return Response.json(
        {
          error:
            'NeoDB instance connection changed or was disconnected. Refresh before retrying.',
        },
        { status: 409 },
      );
    }
    return null;
  };

  const initialConnectionMismatch = checkConnectionIdMismatch();
  if (initialConnectionMismatch) {
    return initialConnectionMismatch;
  }

  let configuredBasePathname: string | null = null;
  if (options.getActiveServerBasePath) {
    configuredBasePathname = options.getActiveServerBasePath(parsedTarget.targetOrigin);
    if (
      configuredBasePathname === null ||
      !isPathnameWithinBase(parsedTarget.canonicalPathname, configuredBasePathname)
    ) {
      return Response.json(
        { error: 'Target NeoDB request path is outside the selected server base path.' },
        { status: 403 },
      );
    }
  }

  // Forward ONLY non-credential headers from the renderer; auth is injected solely in main process.
  const forwardedHeaders = new Headers();
  for (const headerName of NON_CREDENTIAL_FORWARDED_HEADERS) {
    const value = request.headers.get(headerName);
    if (value && !hasControlChars(value)) {
      forwardedHeaders.set(headerName, value);
    }
  }

  if (options.requireActiveAuth) {
    stripQueryCredentials(parsedTarget.targetUrl);
  }

  // Inject Bearer token inside the main process strictly for the configured NeoDB origin.
  let injectedAuthHeader = false;
  if (options.getActiveAuthHeaders) {
    const activeHeaders = options.getActiveAuthHeaders(
      parsedTarget.targetOrigin,
      suppliedConnectionId,
    );
    if (activeHeaders) {
      for (const [key, value] of Object.entries(activeHeaders)) {
        const trimmed = typeof value === 'string' ? value.trim() : '';
        if (trimmed && !hasControlChars(trimmed)) {
          forwardedHeaders.set(key, trimmed);
          if (key.toLowerCase() === 'authorization') {
            injectedAuthHeader = true;
          }
        }
      }
    }
  } else if (options.getAccessTokenForOrigin) {
    const storedToken = options.getAccessTokenForOrigin(parsedTarget.targetOrigin);
    if (storedToken && !hasControlChars(storedToken)) {
      forwardedHeaders.set('authorization', `Bearer ${storedToken}`);
      injectedAuthHeader = true;
    }
  }

  if (options.requireActiveAuth && !injectedAuthHeader) {
    return Response.json(
      {
        error:
          'No active NeoDB credentials are available for this origin. Connect to your NeoDB instance first.',
      },
      { status: 401 },
    );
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
      const preFetchMismatch = checkConnectionIdMismatch();
      if (preFetchMismatch) {
        return preFetchMismatch;
      }
      if (options.getActiveServerOrigin && currentUrl.origin === parsedTarget.targetOrigin) {
        const activeOriginNow = options.getActiveServerOrigin();
        if (!activeOriginNow || activeOriginNow !== parsedTarget.targetOrigin) {
          return Response.json(
            { error: 'Target NeoDB instance origin does not match the selected server.' },
            { status: 403 },
          );
        }
      }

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
        if (nextUrl.username || nextUrl.password) {
          throw new NeoDbProxyValidationError(
            'Upstream redirect target must not embed credentials.',
            403,
          );
        }
        validateNeoDbServerOrigin(nextUrl.href);
        const canonicalNextSegments = parseCanonicalPathSegments(nextUrl.pathname);
        nextUrl.pathname = buildCanonicalPathname(canonicalNextSegments);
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

      const isCrossOriginRedirect =
        nextUrl.origin !== currentUrl.origin || nextUrl.origin !== parsedTarget.targetOrigin;

      if (isCrossOriginRedirect) {
        if (upstream.status === 307 || upstream.status === 308) {
          return Response.json(
            { error: 'Upstream cross-origin 307/308 redirect is forbidden.' },
            { status: 403 },
          );
        }
      } else if (
        configuredBasePathname !== null &&
        !isPathnameWithinBase(nextUrl.pathname, configuredBasePathname)
      ) {
        return Response.json(
          { error: 'Upstream redirect target escaped configured server base path.' },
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

      if (isCrossOriginRedirect) {
        if (currentBody !== undefined || (currentMethod !== 'GET' && currentMethod !== 'HEAD')) {
          return Response.json(
            { error: 'Upstream cross-origin redirect with request body is forbidden.' },
            { status: 403 },
          );
        }
        for (const headerName of CREDENTIAL_REQUEST_HEADERS) {
          forwardedHeaders.delete(headerName);
        }
        stripCrossOriginQueryCredentials(currentUrl, nextUrl);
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
  const parsedServer = new URL(serverUrl);
  const serverOrigin = parsedServer.origin;
  const accessToken = validateNeoDbAccessToken(options.accessToken);
  const verifyConnectionId = randomUUID();

  const allowlist = new NeoDbServerOriginAllowlist(null, [serverOrigin]);
  const proxyBase = encodeNeoDbProxyBaseUrl(serverUrl, INTERNAL_NEODB_COMPANION_ORIGIN);
  const proxyOptions: NeoDbProxyHandlerOptions = {
    allowlist,
    fetchImpl: options.fetchImpl,
    getActiveAuthHeaders: (origin) =>
      origin === serverOrigin ? { authorization: `Bearer ${accessToken}` } : null,
    getActiveConnectionId: () => verifyConnectionId,
    getActiveServerBasePath: (origin) => (origin === serverOrigin ? parsedServer.pathname : null),
    getActiveServerOrigin: () => serverOrigin,
    rendererOrigin: INTERNAL_NEODB_COMPANION_ORIGIN,
    requireActiveAuth: true,
    requireConnectionId: true,
    timeoutMs: options.timeoutMs ?? 15_000,
  };

  const meRes = await handleNeoDbProxyRequest(
    new Request(`${proxyBase}/api/me`, {
      headers: {
        accept: 'application/json',
        [NEODB_CONNECTION_ID_HEADER]: verifyConnectionId,
      },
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
