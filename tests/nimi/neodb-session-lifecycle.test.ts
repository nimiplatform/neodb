import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import { describe, expect, it, vi } from 'vitest';
import {
  createPassiveNimiLifecycleController,
  registerActiveNimiOperation,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiShellElement,
} from '@/nimi/runtime';
import {
  createNeoDbSessionLifecycleHandlers,
  type NeoDbStoppableCompanion,
} from '../../src-electron/neodb-session-lifecycle';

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

describe('NeoDB critic access', () => {
  function connected(connection: string, account = 'identity-1'): NimiAppSessionSnapshot {
    const scope = { viewKey: connection, signal: new AbortController().signal } as NimiAppScope;
    return {
      identity: { status: 'signed-in', user: null, viewKey: account, signal: new AbortController().signal },
      runtime: { status: 'connected', scope }, issue: null, busy: 'none', pendingRevocation: false,
      revoked: false, view: { viewKey: connection, scope }, webView: null,
    };
  }

  it('reads a Desktop snapshot at mount and stops an interrupted NeoDB critic operation without replay', () => {
    const initial = connected('connection-1');
    const shell = Object.assign(new EventTarget(), { snapshot: initial });
    const clear = vi.fn();
    const interrupted = vi.fn();
    const binding = createPassiveNimiLifecycleController({
      shell: shell as unknown as NimiShellElement,
      onAccountSessionCleared: clear,
      onTransientDisconnect: interrupted,
    });
    expect(binding.getCurrentViewKey()).toBe('connection-1');
    expect(clear).not.toHaveBeenCalled();
    const cancel = vi.fn();
    const unregister = registerActiveNimiOperation(cancel);
    const publish = (snapshot: NimiAppSessionSnapshot) => {
      shell.snapshot = snapshot;
      shell.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot } }));
    };
    publish({ ...initial, runtime: { status: 'recovering' }, view: null });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(interrupted).toHaveBeenCalledTimes(1);
    expect(clear).not.toHaveBeenCalled();
    publish(connected('connection-2'));
    expect(binding.getCurrentViewKey()).toBe('connection-2');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(clear).not.toHaveBeenCalled();
    publish(connected('connection-3', 'other-account'));
    expect(clear).toHaveBeenCalledTimes(1);
    const revoked: NimiAppSessionSnapshot = {
      ...initial, identity: { status: 'signed-out' }, runtime: { status: 'disconnected' },
      view: null, revoked: true, issue: null,
    };
    publish(revoked);
    publish({ ...revoked, runtime: { status: 'disconnected', reason: 'signed-out' }, pendingRevocation: true });
    expect(binding.isRevocationLatched()).toBe(true);
    expect(clear).toHaveBeenCalledTimes(2);
    publish({ ...revoked, revoked: false, runtime: { status: 'disconnected', reason: 'signed-out' } });
    expect(binding.isRevocationLatched()).toBe(false);
    expect(clear).toHaveBeenCalledTimes(3);
    unregister();
    binding.dispose();
    publish(revoked);
    expect(clear).toHaveBeenCalledTimes(3);
  });

  it('handles a revoked first mount and uses the admitted key across a retained connection change', () => {
    const initial = connected('connection-a');
    const shell = Object.assign(new EventTarget(), {
      snapshot: { ...initial, revoked: true, view: null } as NimiAppSessionSnapshot,
    });
    const clear = vi.fn();
    const binding = createPassiveNimiLifecycleController({
      shell: shell as unknown as NimiShellElement,
      onAccountSessionCleared: clear,
    });
    expect(binding.isRevocationLatched()).toBe(true);
    expect(clear).toHaveBeenCalledTimes(1);
    for (const candidate of [initial, null, connected('connection-b')]) {
      const view = { viewKey: 'workspace', scope: candidate?.view?.scope ?? null };
      shell.snapshot = {
        ...initial, runtime: candidate?.runtime ?? { status: 'recovering' }, view, webView: view,
      };
      shell.dispatchEvent(new Event('nimi:scope-change'));
      shell.dispatchEvent(new Event('nimi:state-change'));
      expect(binding.getCurrentViewKey()).toBe('workspace');
      expect(binding.isRevocationLatched()).toBe(false);
    }
    expect(clear).toHaveBeenCalledTimes(1);
    binding.dispose();
  });

});
