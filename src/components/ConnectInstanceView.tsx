import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  PlugZap,
  ShieldCheck,
} from 'lucide-react';
import { NeoDbLogo } from './NeoDbLogo';
import type {
  NeoDbHostConnectionInfo,
  NeoDbHostVerifiedInfo,
  NeoDbReconnectHint,
} from '@/nimi-elements';

interface ConnectInstanceViewProps {
  readonly initialServerUrl?: string;
  readonly reconnectHint?: NeoDbReconnectHint | null;
  readonly onConnected: (connection: NeoDbHostConnectionInfo) => void;
  readonly onCancelSwitch?: () => void;
}

function formatReconnectNotice(hint: NeoDbReconnectHint): string {
  switch (hint.reason) {
    case 'legacy-plaintext-purged':
      return 'A previously stored unencrypted Personal Access Token was removed for security. Re-enter your Bearer token to reconnect.';
    case 'encryption-unavailable':
      return 'Your saved Personal Access Token could not be decrypted because OS credential encryption is unavailable. Re-enter your Bearer token to connect for this session only.';
    case 'session-only-reconnect':
      return 'Your previous connection was session-only (your Bearer token was kept in memory only and not written to disk). Re-enter your token to reconnect.';
  }
}

export const ConnectInstanceView: React.FC<ConnectInstanceViewProps> = ({
  initialServerUrl = '',
  reconnectHint = null,
  onConnected,
  onCancelSwitch,
}) => {
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [accessToken, setAccessToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [verified, setVerified] = useState<NeoDbHostVerifiedInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hostBridge = window.neodbNimiHost;
  const busy = testing || connecting;

  const extractError = (cause: unknown): string => {
    if (cause instanceof Error) {
      return cause.message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/u, '');
    }
    return String(cause);
  };

  const handleTest = async () => {
    setError(null);
    setVerified(null);
    if (!hostBridge) {
      setError('Desktop companion bridge is unavailable outside the native Electron runtime.');
      return;
    }
    if (!serverUrl.trim() || !accessToken.trim()) {
      setError('Enter both your NeoDB instance URL and Personal Access Token.');
      return;
    }

    setTesting(true);
    try {
      const result = await hostBridge.testConnection({
        serverUrl: serverUrl.trim(),
        accessToken: accessToken.trim(),
      });
      setVerified(result);
    } catch (cause) {
      setError(extractError(cause));
    } finally {
      setTesting(false);
    }
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!hostBridge) {
      setError('Desktop companion bridge is unavailable outside the native Electron runtime.');
      return;
    }
    if (!serverUrl.trim() || !accessToken.trim()) {
      setError('Enter both your NeoDB instance URL and Personal Access Token.');
      return;
    }

    setConnecting(true);
    try {
      const connection = await hostBridge.connect({
        serverUrl: serverUrl.trim(),
        accessToken: accessToken.trim(),
      });
      setAccessToken('');
      onConnected(connection);
    } catch (cause) {
      setError(extractError(cause));
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-6"
      style={{ backgroundColor: 'var(--nd-bg)' }}
    >
      <div className="nd-card w-full max-w-lg p-7 shadow-sm">
        <div className="flex items-center gap-3 mb-5">
          <NeoDbLogo compact size={42} />
          <div>
            <h1
              className="text-xl font-semibold tracking-tight m-0"
              style={{ color: 'var(--nd-text)' }}
            >
              Connect to Your NeoDB Instance
            </h1>
            <p className="text-sm m-0 mt-0.5" style={{ color: 'var(--nd-text-muted)' }}>
              Real NeoDB cultural catalog companion over the official REST API
            </p>
          </div>
        </div>

        <form onSubmit={handleConnect} className="space-y-4">
          {reconnectHint && !onCancelSwitch && (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3 rounded-lg text-xs"
              style={{
                backgroundColor: 'var(--nd-amber-soft)',
                color: 'var(--nd-amber)',
                border: '1px solid color-mix(in srgb, var(--nd-amber) 35%, transparent)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="leading-relaxed">{formatReconnectNotice(reconnectHint)}</div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="neodb-instance-url"
                className="flex items-center gap-1.5 text-sm font-medium"
                style={{ color: 'var(--nd-text)' }}
              >
                <Globe className="w-4 h-4" style={{ color: 'var(--nd-accent)' }} />
                NeoDB Instance URL
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setServerUrl('https://neodb.social');
                  setVerified(null);
                  setError(null);
                }}
                className="text-xs px-2 py-0.5 rounded-md cursor-pointer bg-transparent"
                style={{
                  color: 'var(--nd-accent)',
                  border: '1px solid var(--nd-accent-border)',
                }}
              >
                Use neodb.social
              </button>
            </div>
            <input
              id="neodb-instance-url"
              type="url"
              required
              autoFocus
              value={serverUrl}
              onChange={(e) => {
                setServerUrl(e.target.value);
                setVerified(null);
              }}
              placeholder="https://neodb.social or https://neodb.example.com"
              className="nd-input w-full px-3.5 py-2.5 text-sm"
              disabled={busy}
            />
            <p className="text-xs mt-1.5 m-0" style={{ color: 'var(--nd-text-subtle)' }}>
              Connect to <code className="nd-mono">https://neodb.social</code> or your own
              self-hosted <code className="nd-mono">http://</code> /{' '}
              <code className="nd-mono">https://</code> NeoDB server.
            </p>
          </div>

          <div>
            <label
              htmlFor="neodb-access-token"
              className="flex items-center gap-1.5 text-sm font-medium mb-1.5"
              style={{ color: 'var(--nd-text)' }}
            >
              <KeyRound className="w-4 h-4" style={{ color: 'var(--nd-accent)' }} />
              Personal Access Token (Bearer)
            </label>
            <div className="relative">
              <input
                id="neodb-access-token"
                type={showToken ? 'text' : 'password'}
                required
                value={accessToken}
                onChange={(e) => {
                  setAccessToken(e.target.value);
                  setVerified(null);
                }}
                placeholder="Paste your NeoDB access token"
                className="nd-input w-full pl-3.5 pr-10 py-2.5 text-sm nd-mono"
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
              />
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={showToken ? 'Hide access token' : 'Show access token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md cursor-pointer border-0 bg-transparent"
                style={{ color: 'var(--nd-text-subtle)' }}
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-xs mt-1.5 m-0" style={{ color: 'var(--nd-text-subtle)' }}>
              Generate a Bearer token with <strong>read</strong> and <strong>write</strong> scopes
              from your instance’s <code className="nd-mono">/developer/</code> console or
              Authorized Apps settings.
            </p>
          </div>

          {verified && (
            <div
              className="flex items-start gap-2.5 p-3 rounded-lg text-sm"
              style={{
                backgroundColor: 'var(--nd-sage-soft)',
                color: 'var(--nd-sage)',
                border: '1px solid color-mix(in srgb, var(--nd-sage) 35%, transparent)',
              }}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-medium">
                  Verified @{verified.username}
                  {verified.displayName ? ` (${verified.displayName})` : ''}
                </div>
                <div className="text-xs opacity-90 truncate">
                  Authenticated against <span className="nd-mono">{verified.serverOrigin}</span> via{' '}
                  <span className="nd-mono">GET /api/me</span>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-lg text-sm"
              style={{
                backgroundColor: 'var(--nd-coral-soft)',
                color: 'var(--nd-coral)',
                border: '1px solid color-mix(in srgb, var(--nd-coral) 35%, transparent)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="break-words">{error}</div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={busy || !serverUrl.trim() || !accessToken.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: 'var(--nd-surface-muted)',
                color: 'var(--nd-text)',
                border: '1px solid var(--nd-border-strong)',
              }}
            >
              {testing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PlugZap className="w-4 h-4" />
              )}
              Test Connection
            </button>

            <button
              type="submit"
              disabled={busy || !serverUrl.trim() || !accessToken.trim()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white cursor-pointer border-0 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: 'var(--nd-accent)' }}
            >
              {connecting && <Loader2 className="w-4 h-4 animate-spin" />}
              {connecting ? 'Connecting…' : 'Connect'}
            </button>

            {onCancelSwitch && (
              <button
                type="button"
                onClick={onCancelSwitch}
                disabled={busy}
                className="px-3.5 py-2.5 rounded-lg text-sm cursor-pointer bg-transparent"
                style={{
                  color: 'var(--nd-text-muted)',
                  border: '1px solid var(--nd-border)',
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div
          className="mt-6 pt-4 flex items-start gap-2.5 text-xs"
          style={{
            borderTop: '1px solid var(--nd-border)',
            color: 'var(--nd-text-subtle)',
          }}
        >
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--nd-accent)' }} />
          <p className="m-0 leading-relaxed">
            Your Bearer token is encrypted via OS <code className="nd-mono">safeStorage</code> with
            serialized atomic <code className="nd-mono">0600</code> writes inside the Nimi desktop
            profile and injected strictly by the scoped main-process proxy only for this NeoDB
            origin and session. It is never persisted in plaintext — if OS encryption is
            unavailable, your token stays in memory for this session only. No Django/Postgres
            server is bundled and no fake demo shelf is preloaded.
          </p>
        </div>
      </div>
    </div>
  );
};
