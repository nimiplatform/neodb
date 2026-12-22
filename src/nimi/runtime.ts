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

/** Subscribe without opening Nimi Center or replaying work on reconnect. */
export function createPassiveNimiLifecycleController(
  callbacks: PassiveNimiLifecycleCallbacks = {},
): PassiveNimiLifecycleController {
  const controller = new AbortController();
  const { signal } = controller;
  let previous: NimiAppSessionSnapshot | undefined;

  const update = (snapshot: NimiAppSessionSnapshot) => {
    const { identity, revoked, view } = snapshot;
    const scope = revoked ? null : view?.scope ?? null;
    const viewKey = revoked ? null : view?.viewKey ?? null;
    const beforeScope = previous?.view?.scope ?? null;
    const beforeKey = previous?.view?.viewKey ?? null;
    const signedOut = identity.status === 'signed-out';
    const changedIdentity = previous?.identity.status === 'signed-in'
      && identity.status === 'signed-in' && previous.identity.viewKey !== identity.viewKey;
    if (previous && previous.revoked === revoked && previous.identity.status === identity.status
        && !changedIdentity && beforeScope === scope && beforeKey === viewKey) return;

    const newlyRevoked = revoked && !previous?.revoked;
    const signedOutNow = !revoked && signedOut && previous
      && (previous.identity.status !== 'signed-out' || previous.revoked);
    const replacedView = beforeKey !== null && viewKey !== null && beforeKey !== viewKey;
    const clear = newlyRevoked || signedOutNow || changedIdentity || replacedView;
    const dropped = beforeScope !== null && scope !== beforeScope;
    previous = snapshot;
    if (dropped || clear) {
      abortAllActiveNimiOperations();
      callbacks.onAbortInFlightWork?.();
    }
    if (clear) {
      callbacks.onAccountSessionCleared?.();
    } else if (dropped && !scope) {
      callbacks.onTransientDisconnect?.();
    }
    if (newlyRevoked) callbacks.onRevoked?.(snapshot.issue?.reasonCode);
    if (beforeKey !== viewKey) callbacks.onViewKeyChange?.(viewKey);
  };

  const bind = (shell: NimiShellElement) => {
    if (signal.aborted) return;
    const sync = () => update(shell.snapshot);
    shell.addEventListener('nimi:ready', sync, { signal });
    shell.addEventListener('nimi:state-change', sync, { signal });
    if (shell.snapshot) sync();
  };
  const shell = callbacks.shell ?? getNimiShell();
  if (shell) bind(shell);
  else if (typeof document !== 'undefined') {
    void waitForNimiShell({ signal, timeoutMs: 8_000 }).then(bind, () => undefined);
  }
  return {
    isRevocationLatched: () => previous?.revoked ?? false,
    getCurrentViewKey: () => previous?.view?.viewKey ?? null,
    dispose: () => controller.abort(),
  };
}

export function attachPassiveNimiLifecycle(
  callbacks: PassiveNimiLifecycleCallbacks = {},
): () => void {
  return createPassiveNimiLifecycleController(callbacks).dispose;
}
