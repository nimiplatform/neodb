import type {
  NimiModelPillIntrinsicProps,
  NimiShellIntrinsicProps,
} from '@nimiplatform/app-shell';

export type NeoDbReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface NeoDbReconnectHint {
  readonly serverUrl: string;
  readonly username: string;
  readonly reason: NeoDbReconnectReason;
}

export interface NeoDbHostConnectionInfo {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly username: string;
  readonly displayName: string | null;
  readonly avatar: string | null;
  readonly profileUrl: string | null;
  readonly connectedAt: string;
  readonly connectionId: string;
  readonly sessionOnly: boolean;
  readonly proxyBaseUrl: string;
}

export interface NeoDbHostVerifiedInfo {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly username: string;
  readonly displayName: string | null;
  readonly avatar: string | null;
  readonly profileUrl: string | null;
}

export interface NeoDbNimiHostBridge {
  readonly getConnection: () => Promise<NeoDbHostConnectionInfo | null>;
  readonly getReconnectHint: () => Promise<NeoDbReconnectHint | null>;
  readonly testConnection: (payload: {
    readonly serverUrl: string;
    readonly accessToken: string;
  }) => Promise<NeoDbHostVerifiedInfo>;
  readonly connect: (payload: {
    readonly serverUrl: string;
    readonly accessToken: string;
  }) => Promise<NeoDbHostConnectionInfo>;
  readonly disconnect: () => Promise<{ readonly ok: boolean }>;
}

declare global {
  const __NIMI_APP_SHELL_BOOTSTRAP__: unknown;

  interface Window {
    readonly neodbNimiHost?: NeoDbNimiHostBridge;
  }
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'nimi-shell': NimiShellIntrinsicProps;
      'nimi-model-pill': NimiModelPillIntrinsicProps;
    }
  }
}

export {};
