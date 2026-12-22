import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiRequireRuntimeBlockedResult,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiScopeChangeReason,
  type NimiShellElement,
} from '@nimiplatform/app-shell';

export {
  getNimiShell,
  isNimiConnectionRequiredResult,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
};
export type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiRequireRuntimeBlockedResult,
  NimiRequireRuntimeOptions,
  NimiRequireRuntimeResult,
  NimiScopeChangeReason,
  NimiShellElement,
};

export type RequireRuntimeFn = (
  options?: NimiRequireRuntimeOptions,
) => Promise<NimiRequireRuntimeResult>;

/**
 * Canonical revocation reason codes emitted by `@nimiplatform/app-shell@0.27.0`.
 */
export const NIMI_REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
]);

export function isNimiRevocationReasonCode(reasonCode: string | null | undefined): boolean {
  return typeof reasonCode === 'string' && NIMI_REVOCATION_REASON_CODES.has(reasonCode);
}

export function isNimiSnapshotRevoked(
  snapshot: NimiAppSessionSnapshot | null | undefined,
): boolean {
  if (!snapshot) {
    return false;
  }
  return (
    Boolean(snapshot.pendingRevocation) || isNimiRevocationReasonCode(snapshot.issue?.reasonCode)
  );
}

/**
 * Unified `viewKey` resolution matching `@nimiplatform/app-shell@0.27.0` precedence:
 * `ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`.
 * On Desktop (`snapshot.webView === null`), both `nimi:scope-change` and same-tick
 * `nimi:state-change` resolve consistently via `scope?.viewKey ?? null`.
 */
export function resolveNimiViewKey(input: {
  readonly detailViewKey?: string | null;
  readonly scope?: NimiAppScope | null;
  readonly snapshot?: NimiAppSessionSnapshot | null;
}): string | null {
  const runtimeScope =
    input.snapshot?.runtime.status === 'connected' ? input.snapshot.runtime.scope : null;
  const scope = input.scope ?? runtimeScope;
  return input.detailViewKey ?? input.snapshot?.webView?.viewKey ?? scope?.viewKey ?? null;
}

const activeCancelHandlers = new Set<() => void>();

export function registerActiveNimiOperation(cancel: () => void): () => void {
  activeCancelHandlers.add(cancel);
  return () => {
    activeCancelHandlers.delete(cancel);
  };
}

export function abortAllActiveNimiOperations(): number {
  const handlers = [...activeCancelHandlers];
  activeCancelHandlers.clear();
  for (const cancel of handlers) {
    try {
      cancel();
    } catch {
      // Best-effort abort during disconnect or teardown.
    }
  }
  return handlers.length;
}

export interface PassiveNimiLifecycleCallbacks {
  readonly onAbortInFlightWork?: () => void;
  readonly onTransientDisconnect?: () => void;
  readonly onAccountSessionCleared?: () => void;
  readonly onRevoked?: (reasonCode?: string) => void;
  readonly onViewKeyChange?: (viewKey: string | null) => void;
  readonly shell?: NimiShellElement | null;
}

export interface PassiveNimiLifecycleController {
  readonly isRevocationLatched: () => boolean;
  readonly getCurrentViewKey: () => string | null;
  readonly dispose: () => void;
}

/**
 * Passively attaches `@nimiplatform/app-shell@0.27.0` lifecycle listeners to `<nimi-shell>`.
 * - NEVER invokes `requireNimiRuntime` or opens Nimi Center on startup.
 * - Enforces revocation-first (`snapshot.pendingRevocation` + all 6 canonical revocation codes).
 * - Clears revocation latch and private Nimi AI state on explicit `signed-out`.
 * - Handles Desktop `webView === null` consistently across `nimi:scope-change` and same-tick
 *   `nimi:state-change`, retaining the connected NeoDB shelf and drafts across transient outages.
 */
export function createPassiveNimiLifecycleController(
  callbacks: PassiveNimiLifecycleCallbacks = {},
): PassiveNimiLifecycleController {
  let disposed = false;
  let boundShell: NimiShellElement | null = null;
  let revocationLatched = false;
  let hadPrivateSession = false;
  let privateStateCleared = false;
  let lastSessionViewKey: string | null = null;
  let currentViewKey: string | null = null;
  let hasEmittedViewKey = false;

  const emitViewKey = (viewKey: string | null) => {
    if (hasEmittedViewKey && currentViewKey === viewKey) {
      return;
    }
    hasEmittedViewKey = true;
    currentViewKey = viewKey;
    callbacks.onViewKeyChange?.(viewKey);
  };

  const abortActiveWork = () => {
    abortAllActiveNimiOperations();
    callbacks.onAbortInFlightWork?.();
  };

  const clearPrivateState = () => {
    abortActiveWork();
    if (!privateStateCleared) {
      privateStateCleared = true;
      callbacks.onAccountSessionCleared?.();
    }
  };

  const triggerRevocation = (reasonCode?: string) => {
    const wasLatched = revocationLatched;
    revocationLatched = true;
    hadPrivateSession = false;
    lastSessionViewKey = null;
    emitViewKey(null);
    clearPrivateState();
    if (!wasLatched) {
      callbacks.onRevoked?.(reasonCode);
    }
  };

  const isExplicitSignOutSnapshot = (snapshot: NimiAppSessionSnapshot | null): boolean =>
    Boolean(
      snapshot &&
        (snapshot.runtime.status === 'disconnected' || snapshot.runtime.status === 'unavailable') &&
        snapshot.runtime.reason === 'signed-out',
    );

  const triggerExplicitSignOut = (
    snapshot: NimiAppSessionSnapshot | null,
    explicit = false,
  ) => {
    if (isNimiSnapshotRevoked(snapshot)) {
      triggerRevocation(snapshot?.issue?.reasonCode);
      return;
    }
    const isTrulyExplicit = explicit || isExplicitSignOutSnapshot(snapshot);
    const wasLatched = revocationLatched;
    const shouldClearPrivate =
      isTrulyExplicit ||
      wasLatched ||
      hadPrivateSession ||
      lastSessionViewKey !== null;
    if (isTrulyExplicit) {
      revocationLatched = false;
    }
    hadPrivateSession = false;
    lastSessionViewKey = null;
    abortActiveWork();
    emitViewKey(null);
    if (shouldClearPrivate) {
      clearPrivateState();
    }
  };

  const handleConnectedScope = (
    viewKey: string | null,
    snapshot: NimiAppSessionSnapshot | null,
  ) => {
    if (isNimiSnapshotRevoked(snapshot)) {
      triggerRevocation(snapshot?.issue?.reasonCode);
      return;
    }
    if (snapshot?.identity.status === 'signed-out') {
      triggerExplicitSignOut(snapshot, false);
      return;
    }
    if (revocationLatched) {
      revocationLatched = false;
    }
    if (lastSessionViewKey !== null && viewKey !== null && viewKey !== lastSessionViewKey) {
      clearPrivateState();
    }
    if (viewKey !== null) {
      lastSessionViewKey = viewKey;
    }
    hadPrivateSession = true;
    privateStateCleared = false;
    emitViewKey(viewKey);
  };

  const onScopeChange = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        scope?: NimiAppScope | null;
        viewKey?: string | null;
        retained?: boolean;
        reason?: NimiScopeChangeReason;
      }>
    ).detail;
    const snapshot = boundShell?.snapshot ?? null;
    const resolvedViewKey = resolveNimiViewKey({
      detailViewKey: detail?.viewKey,
      scope: detail?.scope ?? null,
      snapshot,
    });

    if (isNimiSnapshotRevoked(snapshot) || detail?.reason === 'revoked') {
      triggerRevocation(snapshot?.issue?.reasonCode);
      return;
    }

    if (isExplicitSignOutSnapshot(snapshot) || (detail?.reason === 'signed-out' && !snapshot)) {
      triggerExplicitSignOut(snapshot, true);
      return;
    }

    if (detail?.scope) {
      handleConnectedScope(resolvedViewKey, snapshot);
      return;
    }

    if (revocationLatched) {
      abortActiveWork();
      emitViewKey(null);
      return;
    }

    if (snapshot?.identity.status === 'signed-out') {
      triggerExplicitSignOut(snapshot, false);
      return;
    }

    abortActiveWork();
    emitViewKey(resolvedViewKey);
    callbacks.onTransientDisconnect?.();
  };

  const onStateChange = (event: Event) => {
    const detail = (event as CustomEvent<{ snapshot?: NimiAppSessionSnapshot }>).detail;
    const snapshot = detail?.snapshot ?? boundShell?.snapshot ?? null;
    if (!snapshot) {
      return;
    }

    const runtimeScope =
      snapshot.runtime.status === 'connected' ? snapshot.runtime.scope : null;
    const resolvedViewKey = resolveNimiViewKey({
      scope: runtimeScope ?? snapshot.webView?.scope ?? null,
      snapshot,
    });

    if (isNimiSnapshotRevoked(snapshot)) {
      triggerRevocation(snapshot.issue?.reasonCode);
      return;
    }

    if (snapshot.identity.status === 'signed-out') {
      triggerExplicitSignOut(snapshot, isExplicitSignOutSnapshot(snapshot));
      return;
    }

    if (runtimeScope) {
      handleConnectedScope(resolvedViewKey, snapshot);
      return;
    }

    if (revocationLatched) {
      abortActiveWork();
      emitViewKey(null);
      return;
    }

    emitViewKey(resolvedViewKey);
  };

  const onDisconnected = () => {
    const snapshot = boundShell?.snapshot ?? null;
    if (isNimiSnapshotRevoked(snapshot)) {
      triggerRevocation(snapshot?.issue?.reasonCode);
      return;
    }
    abortActiveWork();
    if (!revocationLatched) {
      callbacks.onTransientDisconnect?.();
    }
  };

  const onRevoked = (event: Event) => {
    const detail = (event as CustomEvent<{ reasonCode?: string }>).detail;
    triggerRevocation(detail?.reasonCode ?? boundShell?.snapshot?.issue?.reasonCode);
  };

  const bind = (shell: NimiShellElement) => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:state-change', onStateChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);

    const initialSnapshot = shell.snapshot ?? null;
    if (isNimiSnapshotRevoked(initialSnapshot)) {
      triggerRevocation(initialSnapshot?.issue?.reasonCode);
    } else if (shell.scope || initialSnapshot?.runtime.status === 'connected') {
      const initialViewKey = resolveNimiViewKey({
        scope: shell.scope ?? null,
        snapshot: initialSnapshot,
      });
      handleConnectedScope(initialViewKey, initialSnapshot);
    }
  };

  const immediate = callbacks.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 8_000 })
      .then((shell) => bind(shell))
      .catch(() => {
        // Standalone offline or unit-test environment without custom element upgrade.
      });
  }

  return {
    isRevocationLatched: () => revocationLatched,
    getCurrentViewKey: () => currentViewKey,
    dispose: () => {
      disposed = true;
      if (boundShell) {
        boundShell.removeEventListener('nimi:scope-change', onScopeChange);
        boundShell.removeEventListener('nimi:state-change', onStateChange);
        boundShell.removeEventListener('nimi:disconnected', onDisconnected);
        boundShell.removeEventListener('nimi:revoked', onRevoked);
        boundShell = null;
      }
    },
  };
}

export function attachPassiveNimiLifecycle(
  callbacks: PassiveNimiLifecycleCallbacks = {},
): () => void {
  return createPassiveNimiLifecycleController(callbacks).dispose;
}
