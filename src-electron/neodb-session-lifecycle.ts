import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';

export interface NeoDbStoppableCompanion {
  stop(): void;
  serve(): Promise<void>;
}

export interface NeoDbSessionLifecycleOptions {
  readonly createCompanion: (
    services: NimiElectronAppBusinessServices,
  ) => NeoDbStoppableCompanion | null;
  readonly resetRenderer: () => void;
  readonly onCompanionError?: (error: unknown) => void;
}

export interface NeoDbSessionLifecycleController {
  readonly onSessionReady: (services: NimiElectronAppBusinessServices) => void;
  readonly onSessionInvalidated: (cause?: unknown) => void;
  readonly stop: () => void;
}

/**
 * Manages the Nimi Electron Host session lifecycle for NeoDB Companion.
 * `onSessionInvalidated` is strictly unconditional: it stops the active cross-app
 * companion and resets the account-scoped renderer regardless of any `cause` payload
 * (zero `cause.retryable` retention).
 */
export function createNeoDbSessionLifecycleHandlers(
  options: NeoDbSessionLifecycleOptions,
): NeoDbSessionLifecycleController {
  let activeCompanion: NeoDbStoppableCompanion | undefined;

  return {
    onSessionReady(services: NimiElectronAppBusinessServices): void {
      activeCompanion?.stop();
      activeCompanion = undefined;
      const nextCompanion = options.createCompanion(services);
      if (!nextCompanion) {
        return;
      }
      activeCompanion = nextCompanion;
      void nextCompanion.serve().catch((error: unknown) => {
        options.onCompanionError?.(error);
      });
    },
    onSessionInvalidated(): void {
      activeCompanion?.stop();
      activeCompanion = undefined;
      options.resetRenderer();
    },
    stop(): void {
      activeCompanion?.stop();
      activeCompanion = undefined;
    },
  };
}
