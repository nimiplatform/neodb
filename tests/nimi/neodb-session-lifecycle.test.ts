import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import { describe, expect, it, vi } from 'vitest';
import {
  createPassiveNimiLifecycleController,
  isNimiSnapshotRevoked,
  NIMI_REVOCATION_REASON_CODES,
  registerActiveNimiOperation,
  resolveNimiViewKey,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiShellElement,
} from '@/nimi/runtime';
import {
  createNeoDbSessionLifecycleHandlers,
  type NeoDbStoppableCompanion,
} from '../../src-electron/neodb-session-lifecycle';

function makeScope(viewKey: string): NimiAppScope {
  const controller = new AbortController();
  return {
    client: {} as NimiAppScope['client'],
    features: {} as NimiAppScope['features'],
    signal: controller.signal,
    viewKey,
  };
}

function makeSnapshot(overrides: Partial<NimiAppSessionSnapshot> = {}): NimiAppSessionSnapshot {
  return {
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected' },
    busy: 'none',
    issue: null,
    pendingRevocation: false,
    webView: null,
    ...overrides,
  };
}

class FakeNimiShell extends EventTarget {
  scope: NimiAppScope | null = null;
  snapshot: NimiAppSessionSnapshot = makeSnapshot();
  requireRuntimeCalled = 0;
  openCenterCalled = 0;

  requireRuntime() {
    this.requireRuntimeCalled += 1;
    throw new Error('Passive lifecycle MUST NOT invoke requireRuntime');
  }

  openCenter() {
    this.openCenterCalled += 1;
    throw new Error('Passive lifecycle MUST NOT invoke openCenter');
  }

  emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

describe('NeoDB Desktop onSessionInvalidated unconditional teardown', () => {
  it('stops active companion and resets renderer unconditionally with zero cause.retryable retention', () => {
    const stoppedIds: string[] = [];
    let nextId = 0;
    const resetRenderer = vi.fn();

    const lifecycle = createNeoDbSessionLifecycleHandlers({
      createCompanion: () => {
        nextId += 1;
        const id = `companion-${nextId}`;
        const companion: NeoDbStoppableCompanion = {
          stop: () => {
            stoppedIds.push(id);
          },
          serve: async () => undefined,
        };
        return companion;
      },
      resetRenderer,
    });

    const fakeServices = {} as NimiElectronAppBusinessServices;

    // Case 1: retryable: true cause MUST STILL unconditionally stop companion & reset renderer
    lifecycle.onSessionReady(fakeServices);
    lifecycle.onSessionInvalidated({ retryable: true, reasonCode: 'TRANSIENT_IPC_RESET' });
    expect(stoppedIds).toEqual(['companion-1']);
    expect(resetRenderer).toHaveBeenCalledTimes(1);

    // Case 2: retryable: false cause unconditionally stops companion & resets renderer
    lifecycle.onSessionReady(fakeServices);
    lifecycle.onSessionInvalidated({ retryable: false, reasonCode: 'SESSION_REVOKED' });
    expect(stoppedIds).toEqual(['companion-1', 'companion-2']);
    expect(resetRenderer).toHaveBeenCalledTimes(2);

    // Case 3: undefined cause unconditionally stops companion & resets renderer
    lifecycle.onSessionReady(fakeServices);
    lifecycle.onSessionInvalidated(undefined);
    expect(stoppedIds).toEqual(['companion-1', 'companion-2', 'companion-3']);
    expect(resetRenderer).toHaveBeenCalledTimes(3);

    // Case 4: calling onSessionReady twice tears down prior companion before starting new one
    lifecycle.onSessionReady(fakeServices);
    lifecycle.onSessionReady(fakeServices);
    expect(stoppedIds).toEqual(['companion-1', 'companion-2', 'companion-3', 'companion-4']);
    lifecycle.stop();
    expect(stoppedIds).toEqual([
      'companion-1',
      'companion-2',
      'companion-3',
      'companion-4',
      'companion-5',
    ]);
  });
});

describe('NeoDB Desktop app-shell@0.27.0 passive lifecycle', () => {
  it('enforces unified viewKey precedence: detailViewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null', () => {
    const scope = makeScope('scope-vk');
    const snapshotWithWebView = makeSnapshot({
      runtime: { status: 'connected', scope },
      webView: { viewKey: 'webview-vk', scope },
    });
    const desktopSnapshot = makeSnapshot({
      runtime: { status: 'connected', scope },
      webView: null,
    });

    expect(
      resolveNimiViewKey({
        detailViewKey: 'detail-vk',
        scope,
        snapshot: snapshotWithWebView,
      }),
    ).toBe('detail-vk');

    expect(
      resolveNimiViewKey({
        detailViewKey: null,
        scope,
        snapshot: snapshotWithWebView,
      }),
    ).toBe('webview-vk');

    expect(
      resolveNimiViewKey({
        detailViewKey: null,
        scope,
        snapshot: desktopSnapshot,
      }),
    ).toBe('scope-vk');

    expect(
      resolveNimiViewKey({
        detailViewKey: null,
        scope: null,
        snapshot: makeSnapshot({ webView: null }),
      }),
    ).toBeNull();
  });

  it('enforces revocation-first for pendingRevocation and all 6 canonical REVOCATION_REASON_CODES, clearing latch on explicit signed-out', () => {
    const canonicalCodes = [
      'RUNTIME_CLIENT_SOURCE_PAUSED',
      'RUNTIME_CLIENT_NOT_ADMITTED',
      'SOURCE_NOT_ALLOWED',
      'RUNTIME_CLIENT_CONTEXT_INVALID',
      'PRIMARY_RUNTIME_BINDING_CHANGED',
      'RUNTIME_CLIENT_SOURCE_CHANGED',
    ] as const;

    expect(NIMI_REVOCATION_REASON_CODES.size).toBe(6);
    for (const code of canonicalCodes) {
      expect(NIMI_REVOCATION_REASON_CODES.has(code)).toBe(true);
      expect(
        isNimiSnapshotRevoked(
          makeSnapshot({
            issue: { area: 'runtime', message: 'Revoked', reasonCode: code },
          }),
        ),
      ).toBe(true);
    }

    // Test every canonical code plus pendingRevocation end-to-end through passive lifecycle
    for (const trigger of ['pendingRevocation', ...canonicalCodes] as const) {
      const shell = new FakeNimiShell();
      const cleared = vi.fn();
      const revoked = vi.fn();
      const aborted = vi.fn();
      const unregisterOp = registerActiveNimiOperation(aborted);

      const controller = createPassiveNimiLifecycleController({
        shell: shell as unknown as NimiShellElement,
        onAccountSessionCleared: cleared,
        onRevoked: revoked,
      });

      // Startup binding must be strictly passive
      expect(shell.requireRuntimeCalled).toBe(0);
      expect(shell.openCenterCalled).toBe(0);

      // Establish Desktop session (webView === null)
      const scope = makeScope('desktop-vk-1');
      const identityController = new AbortController();
      shell.scope = scope;
      shell.snapshot = makeSnapshot({
        identity: {
          status: 'signed-in',
          user: { displayName: 'Alice', accountId: 'acct-1' },
          viewKey: 'desktop-vk-1',
          signal: identityController.signal,
        },
        runtime: { status: 'connected', scope },
        webView: null,
      });
      shell.emit('nimi:scope-change', {
        scope,
        viewKey: 'desktop-vk-1',
        retained: false,
        reason: 'connected',
      });
      shell.emit('nimi:state-change', { snapshot: shell.snapshot });
      expect(controller.getCurrentViewKey()).toBe('desktop-vk-1');
      expect(controller.isRevocationLatched()).toBe(false);

      // Deliver revocation (revocation-first, even if identity also flips or stays signed-in)
      const revokedSnapshot = makeSnapshot({
        identity: { status: 'signed-out' },
        runtime: { status: 'disconnected' },
        pendingRevocation: trigger === 'pendingRevocation',
        issue:
          trigger === 'pendingRevocation'
            ? null
            : { area: 'runtime', message: 'Revoked', reasonCode: trigger },
        webView: null,
      });
      shell.scope = null;
      shell.snapshot = revokedSnapshot;
      shell.emit('nimi:scope-change', {
        scope: null,
        viewKey: null,
        retained: false,
        reason: 'revoked',
      });
      shell.emit('nimi:state-change', { snapshot: revokedSnapshot });

      expect(controller.isRevocationLatched()).toBe(true);
      expect(controller.getCurrentViewKey()).toBeNull();
      expect(aborted).toHaveBeenCalledTimes(1);
      expect(cleared).toHaveBeenCalledTimes(1);
      expect(revoked).toHaveBeenCalledTimes(1);

      // Stale non-signed-out state-change MUST NOT clear the revocation latch
      const staleSnapshot = makeSnapshot({
        identity: {
          status: 'signed-in',
          user: { displayName: 'Alice', accountId: 'acct-1' },
          viewKey: 'desktop-vk-1',
          signal: identityController.signal,
        },
        runtime: { status: 'disconnected' },
        pendingRevocation: false,
        issue: null,
        webView: null,
      });
      shell.snapshot = staleSnapshot;
      shell.emit('nimi:state-change', { snapshot: staleSnapshot });
      expect(controller.isRevocationLatched()).toBe(true);

      // Non-explicit signed-out snapshot (same-tick unexpected sign-out without runtime.reason='signed-out')
      // MUST preserve the active revocation latch!
      const nonExplicitSignedOutSnapshot = makeSnapshot({
        identity: { status: 'signed-out' },
        runtime: { status: 'disconnected' },
        pendingRevocation: false,
        issue: null,
        webView: null,
      });
      shell.snapshot = nonExplicitSignedOutSnapshot;
      shell.emit('nimi:state-change', { snapshot: nonExplicitSignedOutSnapshot });
      expect(controller.isRevocationLatched()).toBe(true);
      expect(controller.getCurrentViewKey()).toBeNull();

      // Explicit signed-out (pendingRevocation=false, issue=null) clears the latch cleanly
      const signedOutSnapshot = makeSnapshot({
        identity: { status: 'signed-out' },
        runtime: { status: 'disconnected', reason: 'signed-out' },
        pendingRevocation: false,
        issue: null,
        webView: null,
      });
      shell.snapshot = signedOutSnapshot;
      shell.emit('nimi:state-change', { snapshot: signedOutSnapshot });
      expect(controller.isRevocationLatched()).toBe(false);
      expect(controller.getCurrentViewKey()).toBeNull();

      unregisterOp();
      controller.dispose();
    }
  });

  it('preserves revocation latch across same-tick unexpected sign-out sequence until explicit runtime.reason="signed-out"', () => {
    const shell = new FakeNimiShell();
    const cleared = vi.fn();
    const controller = createPassiveNimiLifecycleController({
      shell: shell as unknown as NimiShellElement,
      onAccountSessionCleared: cleared,
    });
    const scope1 = makeScope('desktop-vk-unexp');
    shell.scope = scope1;
    shell.snapshot = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice', accountId: 'acct-1' },
        viewKey: 'identity-1',
        signal: new AbortController().signal,
      },
      runtime: { status: 'connected', scope: scope1 },
      webView: null,
    });
    shell.emit('nimi:scope-change', { scope: scope1, viewKey: 'desktop-vk-unexp', reason: 'connected' });
    expect(controller.isRevocationLatched()).toBe(false);

    // Real app-shell@0.27.0 same-tick unexpected sign-out sequence:
    const nonExplicitSnapshot = makeSnapshot({
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected' },
      pendingRevocation: false,
      issue: null,
      webView: null,
    });
    shell.scope = null;
    shell.snapshot = nonExplicitSnapshot;
    shell.emit('nimi:revoked', { reason: 'unexpected-sign-out' });
    shell.emit('nimi:scope-change', { scope: null, viewKey: null, retained: false, reason: 'revoked' });
    shell.emit('nimi:state-change', { snapshot: nonExplicitSnapshot });
    expect(controller.isRevocationLatched()).toBe(true);
    expect(controller.getCurrentViewKey()).toBeNull();
    expect(cleared).toHaveBeenCalledTimes(1);

    // Explicit nimi:state-change-only signed-out clears latch cleanly:
    const explicitSnapshot = makeSnapshot({
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      pendingRevocation: false,
      issue: null,
      webView: null,
    });
    shell.snapshot = explicitSnapshot;
    shell.emit('nimi:state-change', { snapshot: explicitSnapshot });
    expect(controller.isRevocationLatched()).toBe(false);
    controller.dispose();
  });

  it('keeps Desktop webView === null consistent across nimi:scope-change and same-tick nimi:state-change, preserving work on transient disconnect and clearing on viewKey switch', () => {
    const shell = new FakeNimiShell();
    const viewKeys: Array<string | null> = [];
    const transientDisconnects = vi.fn();
    const accountCleared = vi.fn();
    const inFlightAbort = vi.fn();

    const controller = createPassiveNimiLifecycleController({
      shell: shell as unknown as NimiShellElement,
      onViewKeyChange: (vk) => viewKeys.push(vk),
      onTransientDisconnect: transientDisconnects,
      onAccountSessionCleared: accountCleared,
    });

    const unregisterOp = registerActiveNimiOperation(inFlightAbort);
    const idCtrl1 = new AbortController();
    const scope1 = makeScope('desktop-vk-A');

    // 1. Connect on Desktop (webView === null): same-tick scope-change + state-change emit viewKey ONCE
    shell.scope = scope1;
    shell.snapshot = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice', accountId: 'acct-A' },
        viewKey: 'desktop-vk-A',
        signal: idCtrl1.signal,
      },
      runtime: { status: 'connected', scope: scope1 },
      webView: null,
    });
    shell.emit('nimi:scope-change', {
      scope: scope1,
      viewKey: 'desktop-vk-A',
      retained: false,
      reason: 'connected',
    });
    shell.emit('nimi:state-change', { snapshot: shell.snapshot });

    expect(viewKeys).toEqual(['desktop-vk-A']);
    expect(accountCleared).not.toHaveBeenCalled();

    // 2. Desktop transient disconnect (webView === null, reason === 'session-changed' + runtime === 'recovering')
    shell.scope = null;
    shell.snapshot = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice', accountId: 'acct-A' },
        viewKey: 'desktop-vk-A',
        signal: idCtrl1.signal,
      },
      runtime: { status: 'recovering' },
      webView: null,
    });
    shell.emit('nimi:scope-change', {
      scope: null,
      viewKey: null,
      retained: false,
      reason: 'session-changed',
    });
    shell.emit('nimi:state-change', { snapshot: shell.snapshot });

    // In-flight AI work aborted, viewKey consistently null, private state preserved!
    expect(inFlightAbort).toHaveBeenCalledTimes(1);
    expect(transientDisconnects).toHaveBeenCalledTimes(1);
    expect(accountCleared).not.toHaveBeenCalled();
    expect(viewKeys).toEqual(['desktop-vk-A', null]);

    // 3. Reconnect with DIFFERENT viewKey ('desktop-vk-B') -> clears prior private AI state
    const idCtrl2 = new AbortController();
    const scope2 = makeScope('desktop-vk-B');
    shell.scope = scope2;
    shell.snapshot = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Bob', accountId: 'acct-B' },
        viewKey: 'desktop-vk-B',
        signal: idCtrl2.signal,
      },
      runtime: { status: 'connected', scope: scope2 },
      webView: null,
    });
    shell.emit('nimi:scope-change', {
      scope: scope2,
      viewKey: 'desktop-vk-B',
      retained: false,
      reason: 'connected',
    });
    shell.emit('nimi:state-change', { snapshot: shell.snapshot });

    expect(accountCleared).toHaveBeenCalledTimes(1);
    expect(viewKeys).toEqual(['desktop-vk-A', null, 'desktop-vk-B']);

    unregisterOp();
    controller.dispose();
  });
});
