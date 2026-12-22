import { configureNimiElectronAppHostProfile } from '@nimiplatform/kit/shell/electron/host-profile';
import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  net,
  protocol,
  safeStorage,
  session,
  webContents,
} from 'electron';
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  connectNeoDbInstance,
  disconnectNeoDbInstance,
  encodeNeoDbProxyBaseUrl,
  handleNeoDbProxyRequest,
  isNeoDbProxyPathname,
  NeoDbConnectionStore,
  NeoDbServerOriginAllowlist,
  verifyNeoDbConnection,
  type NeoDbConnectionMutationTracker,
  type NeoDbSecretCipher,
} from './neodb-proxy.js';
import {
  createNeoDbSessionLifecycleHandlers,
  type NeoDbSessionLifecycleController,
} from './neodb-session-lifecycle.js';
import { NeoDbShelfCompanion } from './neodb-shelf-companion.js';

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

// Bind userData, sessionData, and temp to the Nimi-assigned Host profile on this PC
// before any session, window, or companion state initializes.
try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(
    `[nimi-app-host-profile] ${error instanceof Error ? error.message : String(error)}\n`,
  );
  app.exit(78);
  throw error;
}

const {
  createNimiElectronAppChromeHost,
  isAllowedElectronRendererUrl,
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
  registerNimiElectronAppBridge,
} = await import('@nimiplatform/kit/shell/electron/main');

const APP_ID = 'io.github.nimiplatform.neodb';
const NATIVE_BUNDLE_IDENTIFIER = 'ai.nimi.apps.io.github.nimiplatform.neodb';
const COMPANION_STORAGE_DIR = 'neodb-companion';
const ALLOWLIST_FILENAME = 'proxy-allowlist.json';
const CONNECTION_FILENAME = 'connection.json';
const IS_PRODUCTION_BUNDLE =
  typeof __NIMI_ELECTRON_PRODUCTION__ !== 'undefined' && __NIMI_ELECTRON_PRODUCTION__;

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '..');
const appIconPath = path.join(
  currentDir,
  process.platform === 'win32'
    ? 'app-icon.ico'
    : process.platform === 'darwin'
      ? 'app-icon-macos.png'
      : 'app-icon.png',
);
if (IS_PRODUCTION_BUNDLE && !existsSync(appIconPath)) {
  throw new Error('Packaged App icon is missing.');
}
const windowIcon = existsSync(appIconPath) ? appIconPath : undefined;
const preloadPath = path.join(currentDir, 'preload.cjs');
const productionRendererUrl = 'https://neodb.invalid/';
const developmentRendererUrl = readDevelopmentRendererUrl();
const rendererUrl = developmentRendererUrl || productionRendererUrl;
const allowedRendererUrls = [rendererUrl];

let resettingRenderer = false;
let quitting = false;
let allowlist: NeoDbServerOriginAllowlist | undefined;
let connectionStore: NeoDbConnectionStore | undefined;
let sessionLifecycle: NeoDbSessionLifecycleController | undefined;
let connectionMutationEpoch = 0;

const connectionEpochTracker: NeoDbConnectionMutationTracker = {
  nextEpoch: () => {
    connectionMutationEpoch += 1;
    return connectionMutationEpoch;
  },
  getEpoch: () => connectionMutationEpoch,
};

app.setName('NeoDB');
if (process.platform === 'win32') {
  app.setAppUserModelId(
    IS_PRODUCTION_BUNDLE ? NATIVE_BUNDLE_IDENTIFIER : `ai.nimi.dev.apps.${APP_ID}`,
  );
}

const chromeHost = createNimiElectronAppChromeHost({
  allowedRendererUrls,
  app,
  menu: {
    buildFromTemplate: (template) =>
      Menu.buildFromTemplate(template as Electron.MenuItemConstructorOptions[]),
    setApplicationMenu: (menu) => Menu.setApplicationMenu(menu as Electron.Menu | null),
  },
  metadata: { name: 'NeoDB', version: '0.15.0' },
  titleBarStyle: 'native',
});

protocol.registerSchemesAsPrivileged([NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION]);

function assertAllowedIpcSender(event: Electron.IpcMainInvokeEvent): void {
  const senderUrl = event.senderFrame?.url || event.sender.getURL();
  if (!isAllowedElectronRendererUrl(senderUrl, allowedRendererUrls)) {
    throw new Error('Unauthorized renderer origin.');
  }
}

const electronSafeStorageCipher: NeoDbSecretCipher = {
  isAvailable: () => {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  },
  encrypt: (plaintext) => safeStorage.encryptString(plaintext).toString('base64'),
  decrypt: (ciphertext) => safeStorage.decryptString(Buffer.from(ciphertext, 'base64')),
};

void app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !IS_PRODUCTION_BUNDLE && windowIcon) {
    app.dock?.setIcon(windowIcon);
  }

  const companionDir = path.join(app.getPath('userData'), COMPANION_STORAGE_DIR);
  allowlist = new NeoDbServerOriginAllowlist(path.join(companionDir, ALLOWLIST_FILENAME));
  await allowlist.load();
  connectionStore = new NeoDbConnectionStore(
    path.join(companionDir, CONNECTION_FILENAME),
    allowlist,
    electronSafeStorageCipher,
  );
  const loadedConnection = await connectionStore.load();
  await allowlist.syncOrigins(loadedConnection ? [loadedConnection.serverOrigin] : []);

  sessionLifecycle = createNeoDbSessionLifecycleHandlers({
    createCompanion: (services) => {
      if (!connectionStore || !allowlist) {
        return null;
      }
      return new NeoDbShelfCompanion(services.integration, connectionStore, allowlist);
    },
    resetRenderer: resetAccountScopedRenderer,
    onCompanionError: (error) => {
      process.stderr.write(
        `[neodb-shelf-companion] ${error instanceof Error ? error.message : 'Unavailable'}\n`,
      );
    },
  });

  registerNimiElectronAppBridge({
    allowedRendererUrls,
    appId: APP_ID,
    assetMediaPlatform: {
      protocol,
      webContents,
      webRequest: session.defaultSession.webRequest,
    },
    chromeHost,
    ipcMain,
    onSessionReady: (services) => {
      sessionLifecycle?.onSessionReady(services);
    },
    onSessionInvalidated: () => {
      sessionLifecycle?.onSessionInvalidated();
    },
  });

  const renderer = new URL(rendererUrl);

  ipcMain.handle('neodb:get-connection', async (event) => {
    assertAllowedIpcSender(event);
    if (!connectionStore) {
      return null;
    }
    const pub = connectionStore.getPublicProfile();
    if (!pub) {
      return null;
    }
    return {
      ...pub,
      proxyBaseUrl: encodeNeoDbProxyBaseUrl(pub.serverUrl, renderer.origin),
    };
  });

  ipcMain.handle('neodb:get-reconnect-hint', async (event) => {
    assertAllowedIpcSender(event);
    return connectionStore?.getReconnectHint() ?? null;
  });

  ipcMain.handle(
    'neodb:test-connection',
    async (event, payload: { serverUrl?: unknown; accessToken?: unknown }) => {
      assertAllowedIpcSender(event);
      const serverUrl = typeof payload?.serverUrl === 'string' ? payload.serverUrl : '';
      const accessToken = typeof payload?.accessToken === 'string' ? payload.accessToken : '';
      return verifyNeoDbConnection({ serverUrl, accessToken });
    },
  );

  ipcMain.handle(
    'neodb:connect',
    async (event, payload: { serverUrl?: unknown; accessToken?: unknown }) => {
      assertAllowedIpcSender(event);
      if (!connectionStore) {
        throw new Error('NeoDB connection store is not initialized.');
      }
      const serverUrl = typeof payload?.serverUrl === 'string' ? payload.serverUrl : '';
      const accessToken = typeof payload?.accessToken === 'string' ? payload.accessToken : '';
      return connectNeoDbInstance({
        serverUrl,
        accessToken,
        connectionStore,
        rendererOrigin: renderer.origin,
        epochTracker: connectionEpochTracker,
      });
    },
  );

  ipcMain.handle('neodb:disconnect', async (event) => {
    assertAllowedIpcSender(event);
    if (!connectionStore) {
      connectionEpochTracker.nextEpoch();
      return { ok: true };
    }
    return disconnectNeoDbInstance({
      connectionStore,
      epochTracker: connectionEpochTracker,
    });
  });

  protocol.handle(renderer.protocol.slice(0, -1), async (request) => {
    const url = new URL(request.url);
    if (url.host !== renderer.host) {
      return new Response(null, { status: 403 });
    }

    if (isNeoDbProxyPathname(url.pathname)) {
      if (!allowlist || !connectionStore) {
        return Response.json(
          { error: 'NeoDB companion proxy is not ready.' },
          { status: 503 },
        );
      }
      return handleNeoDbProxyRequest(request, {
        allowlist,
        getActiveAuthHeaders: (origin, connectionId) =>
          connectionStore?.getAuthHeadersForOrigin(origin, connectionId) ?? null,
        getActiveConnectionId: () => connectionStore?.getActiveConnectionId() ?? null,
        getActiveServerBasePath: (origin) =>
          connectionStore?.getBasePathnameForOrigin(origin) ?? null,
        getActiveServerOrigin: () => connectionStore?.getActiveServerOrigin() ?? null,
        rendererOrigin: renderer.origin,
        requireActiveAuth: true,
        requireConnectionId: true,
      });
    }

    if (developmentRendererUrl) {
      return net.fetch(request, { bypassCustomProtocolHandlers: true });
    }

    const baseDir = path.join(appRoot, 'dist', 'renderer');
    const isRootHtml = url.pathname === '/' || url.pathname === '/index.html';
    if (isRootHtml) {
      const indexFile = path.join(baseDir, 'index.html');
      if (!existsSync(indexFile)) {
        return new Response(null, { status: 404 });
      }
      const rawHtml = await readFile(indexFile, 'utf8');
      return new Response(rawHtml, {
        headers: {
          'cache-control': 'no-store',
          'content-type': 'text/html; charset=utf-8',
        },
        status: 200,
      });
    }

    let requestedPath: string;
    try {
      requestedPath = decodeURIComponent(url.pathname);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (requestedPath.includes('\0')) {
      return new Response(null, { status: 400 });
    }
    const resolvedFile = path.resolve(baseDir, `.${requestedPath}`);
    const normalizedBase = path.resolve(baseDir);
    const within =
      process.platform === 'win32'
        ? resolvedFile.toLowerCase().startsWith(`${normalizedBase.toLowerCase()}${path.sep}`)
        : resolvedFile.startsWith(`${normalizedBase}${path.sep}`);
    if (within && existsSync(resolvedFile) && statSync(resolvedFile).isFile()) {
      return net.fetch(pathToFileURL(resolvedFile).href);
    }

    return new Response(null, { status: 404 });
  });

  await createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (
    process.platform !== 'darwin' &&
    !resettingRenderer &&
    BrowserWindow.getAllWindows().length === 0
  ) {
    app.quit();
  }
});

app.on('before-quit', () => {
  quitting = true;
  sessionLifecycle?.stop();
  sessionLifecycle = undefined;
});

async function createMainWindow(): Promise<void> {
  const win = new BrowserWindow({
    autoHideMenuBar: true,
    height: 860,
    icon: windowIcon,
    minHeight: 600,
    minWidth: 520,
    title: 'NeoDB',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: preloadPath,
      sandbox: true,
    },
    width: 1320,
  });
  chromeHost.bindWindow(win);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      if (
        !isAllowedElectronRendererUrl(targetUrl, allowedRendererUrls) ||
        isNeoDbProxyPathname(new URL(targetUrl).pathname)
      ) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });
  try {
    await win.loadURL(rendererUrl);
  } catch (error) {
    if (!win.isDestroyed()) {
      throw error;
    }
  }
}

function readDevelopmentRendererUrl(): string {
  const flag = '--nimi-dev-renderer-url';
  const prefix = '--nimi-dev-renderer-url=';
  const hasDevelopmentRendererArgument = process.argv.some(
    (value) => value === flag || value.startsWith(prefix),
  );
  if (IS_PRODUCTION_BUNDLE && hasDevelopmentRendererArgument) {
    throw new Error('The production Electron bundle rejects --nimi-dev-renderer-url.');
  }
  if (process.argv.includes(flag)) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) {
    return '';
  }
  if (values.length !== 1) {
    throw new Error('Nimi development renderer URL must be singular.');
  }
  const selected = values[0];
  if (!selected) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'http:' ||
    !['127.0.0.1', '::1', '[::1]', 'localhost'].includes(parsed.hostname.toLowerCase()) ||
    !parsed.port ||
    parsed.username ||
    parsed.password ||
    (parsed.pathname !== '/' && parsed.pathname !== '') ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error('Nimi development renderer URL must be exact loopback.');
  }
  return parsed.origin;
}

// Resets only the renderer's Nimi AI / Integration session; machine-local
// app-owned-os-storage userData (saved NeoDB instance config & allowlist) stays on this PC.
function resetAccountScopedRenderer(): void {
  const windows = BrowserWindow.getAllWindows();
  if (quitting || windows.length === 0) {
    return;
  }
  resettingRenderer = true;
  try {
    for (const win of windows) {
      win.destroy();
    }
    void createMainWindow().catch((error: unknown) => {
      process.stderr.write(
        `[nimi-app-session-reset] ${error instanceof Error ? error.message : String(error)}\n`,
      );
    });
  } finally {
    resettingRenderer = false;
  }
}
