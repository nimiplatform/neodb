import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  ChevronLeft,
  ChevronRight,
  Globe,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  getCategoryLabel,
  getItemBrief,
  getItemCreators,
  getItemTitle,
  getItemYear,
  getShelfLabel,
  getVisibilityLabel,
  NEODB_CATEGORIES,
  NEODB_SHELF_TABS,
  NeoDbApiClient,
  type NeoDbCatalogItem,
  type NeoDbCategory,
  type NeoDbShelfMark,
  type NeoDbShelfType,
} from '@/api/neodb-client';
import type { NeoDbHostConnectionInfo, NeoDbReconnectHint } from '@/nimi-elements';
import type { CriticMode, SuggestedCatalogSearch } from '@/nimi/critic-copilot';
import { attachPassiveNimiLifecycle } from '@/nimi/runtime';
import { ConnectInstanceView } from './components/ConnectInstanceView';
import { CoverArtwork } from './components/CoverArtwork';
import { CultureCriticDrawer } from './components/CultureCriticDrawer';
import { ItemDetailModal } from './components/ItemDetailModal';
import { NeoDbLogo } from './components/NeoDbLogo';
import { StarRatingBadge } from './components/StarRatingControl';

type ActiveView = 'shelf' | 'search';

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [connection, setConnection] = useState<NeoDbHostConnectionInfo | null>(null);
  const [reconnectHint, setReconnectHint] = useState<NeoDbReconnectHint | null>(null);
  const [switchingInstance, setSwitchingInstance] = useState(false);

  const [activeView, setActiveView] = useState<ActiveView>('shelf');
  const [shelfType, setShelfType] = useState<NeoDbShelfType>('complete');
  const [shelfCategory, setShelfCategory] = useState<NeoDbCategory | null>(null);
  const [shelfPage, setShelfPage] = useState(1);
  const [shelfMarks, setShelfMarks] = useState<readonly NeoDbShelfMark[]>([]);
  const [shelfPages, setShelfPages] = useState(0);
  const [shelfCount, setShelfCount] = useState(0);
  const [shelfLoading, setShelfLoading] = useState(false);
  const [shelfError, setShelfError] = useState<string | null>(null);
  const [shelfRefreshNonce, setShelfRefreshNonce] = useState(0);

  // Accumulates live marks fetched from this connected NeoDB instance across shelf tabs
  // so Culture Critic Copilot can ground taste & next-pick insights in real multi-shelf data.
  const [loadedMarksByUuid, setLoadedMarksByUuid] = useState<ReadonlyMap<string, NeoDbShelfMark>>(
    () => new Map(),
  );

  // Live catalog search state
  const [searchInput, setSearchInput] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState<NeoDbCategory | null>(null);
  const [searchPage, setSearchPage] = useState(1);
  const [searchResults, setSearchResults] = useState<readonly NeoDbCatalogItem[]>([]);
  const [searchPages, setSearchPages] = useState(0);
  const [searchCount, setSearchCount] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Item detail & mark editor modal state
  const [selectedItem, setSelectedItem] = useState<{
    readonly item: NeoDbCatalogItem;
    readonly mark: NeoDbShelfMark | null;
  } | null>(null);
  const [draftedCommentForModal, setDraftedCommentForModal] = useState<string | null>(null);

  // Culture Critic Copilot drawer state (Alt+N)
  const [criticOpen, setCriticOpen] = useState(false);
  const [criticSessionEpoch, setCriticSessionEpoch] = useState(0);
  const [criticInitialMode, setCriticInitialMode] = useState<CriticMode>('taste');
  const [criticFocus, setCriticFocus] = useState<{
    readonly item: NeoDbCatalogItem;
    readonly mark: NeoDbShelfMark | null;
  } | null>(null);

  // Passively listen to sibling <nimi-shell> lifecycle events (never prompts on startup).
  // Account sign-out / revocation aborts in-flight AI turns and clears/closes the AI drawer
  // while preserving the user's NeoDB connection, shelf, and unsaved review drafts.
  useEffect(() => {
    return attachPassiveNimiLifecycle({
      onAccountSessionCleared: () => {
        setCriticOpen(false);
        setCriticSessionEpoch((n) => n + 1);
      },
    });
  }, []);

  // Load saved NeoDB instance connection from Electron main process (no raw token returned).
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const hostBridge = window.neodbNimiHost;
        if (!hostBridge) {
          return;
        }
        const [saved, hint] = await Promise.all([
          hostBridge.getConnection(),
          hostBridge.getReconnectHint().catch(() => null),
        ]);
        if (!active) {
          return;
        }
        if (saved) {
          setConnection(saved);
          setReconnectHint(null);
        } else {
          setReconnectHint(hint);
        }
      } catch {
        // Unconfigured or fresh profile.
      } finally {
        if (active) {
          setBooting(false);
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  // Global Alt+N shortcut toggles the on-demand Culture Critic Copilot drawer.
  useEffect(() => {
    if (!connection || switchingInstance) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        setCriticOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connection, switchingInstance]);

  const apiClient = useMemo(() => {
    if (!connection) return null;
    return new NeoDbApiClient({
      proxyBaseUrl: connection.proxyBaseUrl,
      serverOrigin: connection.serverOrigin,
      connectionId: connection.connectionId,
    });
  }, [connection]);

  // Fetch active NeoDB shelf page via GET /api/me/shelf/{type}
  useEffect(() => {
    if (!apiClient || switchingInstance) return;
    const controller = new AbortController();
    setShelfLoading(true);
    setShelfError(null);

    apiClient
      .listShelf({
        shelfType,
        category: shelfCategory,
        page: shelfPage,
        signal: controller.signal,
      })
      .then((res) => {
        if (controller.signal.aborted) return;
        setShelfMarks(res.data);
        setShelfPages(res.pages);
        setShelfCount(res.count);
        setLoadedMarksByUuid((prev) => {
          const next = new Map(prev);
          for (const mark of res.data) {
            if (mark.item?.uuid) {
              next.set(mark.item.uuid, mark);
            }
          }
          return next;
        });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setShelfError(
          cause instanceof Error ? cause.message : 'Unable to load NeoDB shelf from instance.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setShelfLoading(false);
        }
      });

    return () => controller.abort();
  }, [apiClient, switchingInstance, shelfType, shelfCategory, shelfPage, shelfRefreshNonce]);

  // Fetch live catalog search via GET /api/catalog/search
  useEffect(() => {
    if (!apiClient || switchingInstance || activeView !== 'search') return;
    if (!submittedQuery.trim()) {
      setSearchResults([]);
      setSearchPages(0);
      setSearchCount(0);
      setSearchError(null);
      return;
    }

    const controller = new AbortController();
    setSearchLoading(true);
    setSearchError(null);

    apiClient
      .searchCatalog({
        query: submittedQuery,
        category: searchCategory,
        page: searchPage,
        signal: controller.signal,
      })
      .then((res) => {
        if (controller.signal.aborted) return;
        setSearchResults(res.data);
        setSearchPages(res.pages);
        setSearchCount(res.count);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setSearchError(
          cause instanceof Error ? cause.message : 'Failed to search live NeoDB catalog.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setSearchLoading(false);
        }
      });

    return () => controller.abort();
  }, [apiClient, switchingInstance, activeView, submittedQuery, searchCategory, searchPage]);

  const resetRendererWorkspaceState = useCallback(() => {
    setActiveView('shelf');
    setShelfType('complete');
    setShelfCategory(null);
    setShelfPage(1);
    setShelfMarks([]);
    setShelfPages(0);
    setShelfCount(0);
    setShelfError(null);
    setLoadedMarksByUuid(new Map());
    setSearchInput('');
    setSubmittedQuery('');
    setSearchCategory(null);
    setSearchPage(1);
    setSearchResults([]);
    setSearchPages(0);
    setSearchCount(0);
    setSearchError(null);
    setSelectedItem(null);
    setDraftedCommentForModal(null);
    setCriticOpen(false);
    setCriticFocus(null);
  }, []);

  const handleConnected = useCallback(
    (nextConnection: NeoDbHostConnectionInfo) => {
      setConnection(nextConnection);
      setReconnectHint(null);
      setSwitchingInstance(false);
      resetRendererWorkspaceState();
    },
    [resetRendererWorkspaceState],
  );

  const handleDisconnect = useCallback(async () => {
    try {
      await window.neodbNimiHost?.disconnect();
    } catch {
      // Best-effort disconnect.
    }
    setConnection(null);
    setReconnectHint(null);
    setSwitchingInstance(false);
    resetRendererWorkspaceState();
  }, [resetRendererWorkspaceState]);

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setSearchPage(1);
    setSubmittedQuery(searchInput.trim());
  };

  const handleRunSuggestedSearch = useCallback((suggestion: SuggestedCatalogSearch) => {
    setActiveView('search');
    setSearchInput(suggestion.query);
    setSearchCategory(suggestion.category ?? null);
    setSearchPage(1);
    setSubmittedQuery(suggestion.query);
  }, []);

  const allLoadedMarks = useMemo(
    () => [...loadedMarksByUuid.values()],
    [loadedMarksByUuid],
  );

  if (booting) {
    return (
      <div
        className="min-h-screen flex items-center justify-center gap-2 text-sm"
        style={{ backgroundColor: 'var(--nd-bg)', color: 'var(--nd-text-muted)' }}
      >
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading NeoDB Companion…
      </div>
    );
  }

  if (!connection || switchingInstance || !apiClient) {
    return (
      <ConnectInstanceView
        initialServerUrl={connection?.serverUrl ?? reconnectHint?.serverUrl ?? ''}
        reconnectHint={switchingInstance ? null : reconnectHint}
        onConnected={handleConnected}
        onCancelSwitch={connection ? () => setSwitchingInstance(false) : undefined}
      />
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--nd-bg)', color: 'var(--nd-text)' }}
    >
      <header
        className="sticky top-0 z-20 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3"
        style={{
          backgroundColor: 'var(--nd-surface)',
          borderBottom: '1px solid var(--nd-border)',
        }}
      >
        <div className="flex items-center gap-4 min-w-0">
          <NeoDbLogo compact size={34} />

          <nav aria-label="Primary sections" className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveView('shelf')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor:
                  activeView === 'shelf' ? 'var(--nd-accent-soft)' : 'transparent',
                color: activeView === 'shelf' ? 'var(--nd-accent)' : 'var(--nd-text-muted)',
                border:
                  activeView === 'shelf'
                    ? '1px solid var(--nd-accent-border)'
                    : '1px solid transparent',
              }}
            >
              <BookMarked className="w-4 h-4" />
              My Shelf
            </button>
            <button
              type="button"
              onClick={() => setActiveView('search')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor:
                  activeView === 'search' ? 'var(--nd-accent-soft)' : 'transparent',
                color: activeView === 'search' ? 'var(--nd-accent)' : 'var(--nd-text-muted)',
                border:
                  activeView === 'search'
                    ? '1px solid var(--nd-accent-border)'
                    : '1px solid transparent',
              }}
            >
              <Search className="w-4 h-4" />
              Catalog Search
            </button>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs max-w-[260px]"
            style={{
              backgroundColor: 'var(--nd-surface-muted)',
              color: 'var(--nd-text-muted)',
              border: '1px solid var(--nd-border)',
            }}
            title={`Connected NeoDB account @${connection.username} on ${connection.serverOrigin}`}
          >
            <Globe className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--nd-sage)' }} />
            <span className="truncate font-medium">@{connection.username}</span>
            <span className="opacity-65 truncate nd-mono">
              {new URL(connection.serverOrigin).host}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setCriticInitialMode(selectedItem ? 'review' : 'taste');
              setCriticFocus(selectedItem);
              setCriticOpen(true);
            }}
            title="Open Culture Critic Copilot (Alt+N)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--nd-accent-soft)',
              color: 'var(--nd-accent)',
              border: '1px solid var(--nd-accent-border)',
            }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Culture Critic
          </button>

          <button
            type="button"
            onClick={() => setSwitchingInstance(true)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer bg-transparent"
            style={{
              color: 'var(--nd-text-muted)',
              border: '1px solid var(--nd-border)',
            }}
          >
            Switch Instance
          </button>

          <button
            type="button"
            onClick={handleDisconnect}
            aria-label="Disconnect NeoDB instance"
            title="Disconnect and clear saved token"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer bg-transparent"
            style={{
              color: 'var(--nd-coral)',
              border: '1px solid color-mix(in srgb, var(--nd-coral) 35%, transparent)',
            }}
          >
            <LogOut className="w-3.5 h-3.5" />
            Disconnect
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6">
        {activeView === 'shelf' ? (
          <section aria-label="NeoDB Shelf">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist">
                {NEODB_SHELF_TABS.map((tab) => {
                  const active = shelfType === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      aria-selected={active}
                      type="button"
                      onClick={() => {
                        setShelfType(tab.id);
                        setShelfPage(1);
                      }}
                      className="px-3.5 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--nd-accent)' : 'var(--nd-surface)',
                        color: active ? '#ffffff' : 'var(--nd-text-muted)',
                        border: active
                          ? '1px solid var(--nd-accent)'
                          : '1px solid var(--nd-border)',
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs" style={{ color: 'var(--nd-text-subtle)' }}>
                  {shelfLoading
                    ? 'Syncing…'
                    : `${shelfCount} item${shelfCount === 1 ? '' : 's'} in ${getShelfLabel(shelfType)}`}
                </span>
                <button
                  type="button"
                  disabled={shelfLoading}
                  onClick={() => setShelfRefreshNonce((n) => n + 1)}
                  aria-label="Refresh shelf"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer bg-transparent"
                  style={{
                    color: 'var(--nd-text-muted)',
                    border: '1px solid var(--nd-border)',
                  }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${shelfLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 mb-5">
              <button
                type="button"
                onClick={() => {
                  setShelfCategory(null);
                  setShelfPage(1);
                }}
                className="px-3 py-1 rounded-full text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor:
                    shelfCategory === null ? 'var(--nd-accent-soft)' : 'var(--nd-surface)',
                  color: shelfCategory === null ? 'var(--nd-accent)' : 'var(--nd-text-muted)',
                  border:
                    shelfCategory === null
                      ? '1px solid var(--nd-accent-border)'
                      : '1px solid var(--nd-border)',
                }}
              >
                All
              </button>
              {NEODB_CATEGORIES.map((cat) => {
                const active = shelfCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setShelfCategory(cat.id);
                      setShelfPage(1);
                    }}
                    className="px-3 py-1 rounded-full text-xs font-medium cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--nd-accent-soft)' : 'var(--nd-surface)',
                      color: active ? 'var(--nd-accent)' : 'var(--nd-text-muted)',
                      border: active
                        ? '1px solid var(--nd-accent-border)'
                        : '1px solid var(--nd-border)',
                    }}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {shelfError && (
              <div
                role="alert"
                className="flex items-center gap-2 p-3.5 rounded-lg text-sm mb-5"
                style={{
                  backgroundColor: 'var(--nd-coral-soft)',
                  color: 'var(--nd-coral)',
                  border: '1px solid color-mix(in srgb, var(--nd-coral) 35%, transparent)',
                }}
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                {shelfError}
              </div>
            )}

            {shelfLoading && shelfMarks.length === 0 ? (
              <div
                className="nd-card p-10 flex items-center justify-center gap-2 text-sm"
                style={{ color: 'var(--nd-text-muted)' }}
              >
                <Loader2 className="w-4 h-4 animate-spin" />
                Fetching your {getShelfLabel(shelfType)} shelf from {connection.serverOrigin}…
              </div>
            ) : shelfMarks.length === 0 ? (
              <div className="nd-card p-10 text-center">
                <p className="text-sm font-medium m-0 mb-1" style={{ color: 'var(--nd-text)' }}>
                  No marks found on your {getShelfLabel(shelfType)} shelf
                  {shelfCategory ? ` for ${getCategoryLabel(shelfCategory)}` : ''}.
                </p>
                <p className="text-xs m-0 mb-4" style={{ color: 'var(--nd-text-subtle)' }}>
                  Search your NeoDB instance’s live catalog to mark books, movies, TV series,
                  music, games, or podcasts.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveView('search')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer border-0"
                  style={{ backgroundColor: 'var(--nd-accent)' }}
                >
                  <Search className="w-3.5 h-3.5" />
                  Search Live Catalog
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {shelfMarks.map((mark) => {
                    const title = getItemTitle(mark.item);
                    const year = getItemYear(mark.item);
                    const creators = getItemCreators(mark.item);
                    const coverUrl = apiClient.resolveProxiedAssetUrl(mark.item.cover_image_url);
                    return (
                      <article
                        key={`${mark.item.uuid}-${mark.created_time}`}
                        onClick={() => setSelectedItem({ item: mark.item, mark })}
                        className="nd-card nd-item-card p-4 flex items-start gap-3.5 cursor-pointer"
                      >
                        <CoverArtwork
                          src={coverUrl}
                          title={title}
                          category={mark.item.category}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span
                              className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                              style={{
                                backgroundColor: 'var(--nd-surface-muted)',
                                color: 'var(--nd-text-muted)',
                              }}
                            >
                              {getCategoryLabel(mark.item.category)}
                            </span>
                            {year && (
                              <span
                                className="text-[11px]"
                                style={{ color: 'var(--nd-text-subtle)' }}
                              >
                                {year}
                              </span>
                            )}
                            <StarRatingBadge ratingGrade={mark.rating_grade} />
                            <span
                              className="text-[11px] ml-auto"
                              style={{ color: 'var(--nd-text-subtle)' }}
                            >
                              {getVisibilityLabel(mark.visibility)}
                            </span>
                          </div>

                          <h3
                            className="nd-editorial text-base font-bold m-0 leading-snug line-clamp-2"
                            style={{ color: 'var(--nd-text)' }}
                          >
                            {title}
                          </h3>

                          {creators.length > 0 && (
                            <p
                              className="text-xs m-0 mt-0.5 truncate"
                              style={{ color: 'var(--nd-text-muted)' }}
                            >
                              {creators.join(' · ')}
                            </p>
                          )}

                          {mark.comment_text && (
                            <p
                              className="text-xs m-0 mt-2 leading-relaxed line-clamp-2"
                              style={{ color: 'var(--nd-text-muted)' }}
                            >
                              “{mark.comment_text}”
                            </p>
                          )}

                          {mark.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {mark.tags.slice(0, 5).map((tag) => (
                                <span
                                  key={tag}
                                  className="px-1.5 py-0.5 rounded text-[10px]"
                                  style={{
                                    backgroundColor: 'var(--nd-accent-soft)',
                                    color: 'var(--nd-accent)',
                                  }}
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {shelfPages > 1 && (
                  <div className="flex items-center justify-center gap-3 mt-6">
                    <button
                      type="button"
                      disabled={shelfPage <= 1 || shelfLoading}
                      onClick={() => setShelfPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--nd-surface)',
                        color: 'var(--nd-text)',
                        border: '1px solid var(--nd-border)',
                      }}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Previous
                    </button>
                    <span className="text-xs" style={{ color: 'var(--nd-text-muted)' }}>
                      Page {shelfPage} of {shelfPages}
                    </span>
                    <button
                      type="button"
                      disabled={shelfPage >= shelfPages || shelfLoading}
                      onClick={() => setShelfPage((p) => p + 1)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--nd-surface)',
                        color: 'var(--nd-text)',
                        border: '1px solid var(--nd-border)',
                      }}
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        ) : (
          <section aria-label="Live NeoDB Catalog Search">
            <form
              onSubmit={handleSearchSubmit}
              className="nd-card p-4 mb-5 flex flex-wrap items-center gap-2.5"
            >
              <div className="relative flex-1 min-w-[220px]">
                <Search
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--nd-text-subtle)' }}
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search live NeoDB catalog (title, author, director, ISBN, album…)"
                  className="nd-input w-full pl-9 pr-3 py-2 text-sm"
                />
              </div>

              <select
                aria-label="Search category"
                value={searchCategory ?? ''}
                onChange={(e) => {
                  const val = e.target.value as NeoDbCategory | '';
                  setSearchCategory(val || null);
                  setSearchPage(1);
                }}
                className="nd-input px-3 py-2 text-sm"
              >
                <option value="">All Categories</option>
                {NEODB_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>

              <button
                type="submit"
                disabled={!searchInput.trim() || searchLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white cursor-pointer border-0 disabled:opacity-50"
                style={{ backgroundColor: 'var(--nd-accent)' }}
              >
                {searchLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                Search
              </button>
            </form>

            {searchError && (
              <div
                role="alert"
                className="flex items-center gap-2 p-3.5 rounded-lg text-sm mb-5"
                style={{
                  backgroundColor: 'var(--nd-coral-soft)',
                  color: 'var(--nd-coral)',
                  border: '1px solid color-mix(in srgb, var(--nd-coral) 35%, transparent)',
                }}
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                {searchError}
              </div>
            )}

            {!submittedQuery ? (
              <div className="nd-card p-10 text-center">
                <p className="text-sm font-medium m-0 mb-1" style={{ color: 'var(--nd-text)' }}>
                  Search {new URL(connection.serverOrigin).host} Catalog
                </p>
                <p className="text-xs m-0" style={{ color: 'var(--nd-text-subtle)' }}>
                  Enter a book, film, TV show, music album, game, or podcast to query{' '}
                  <code className="nd-mono">GET /api/catalog/search</code> live.
                </p>
              </div>
            ) : searchLoading && searchResults.length === 0 ? (
              <div
                className="nd-card p-10 flex items-center justify-center gap-2 text-sm"
                style={{ color: 'var(--nd-text-muted)' }}
              >
                <Loader2 className="w-4 h-4 animate-spin" />
                Searching live NeoDB catalog for “{submittedQuery}”…
              </div>
            ) : searchResults.length === 0 ? (
              <div className="nd-card p-10 text-center">
                <p className="text-sm font-medium m-0" style={{ color: 'var(--nd-text)' }}>
                  No catalog entries matched “{submittedQuery}”.
                </p>
              </div>
            ) : (
              <>
                <div className="text-xs mb-3" style={{ color: 'var(--nd-text-subtle)' }}>
                  Showing {searchResults.length} of {searchCount} result
                  {searchCount === 1 ? '' : 's'} for “{submittedQuery}”
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {searchResults.map((item) => {
                    const title = getItemTitle(item);
                    const brief = getItemBrief(item);
                    const year = getItemYear(item);
                    const creators = getItemCreators(item);
                    const coverUrl = apiClient.resolveProxiedAssetUrl(item.cover_image_url);
                    const cachedMark = loadedMarksByUuid.get(item.uuid) ?? null;

                    return (
                      <article
                        key={item.uuid}
                        onClick={() => setSelectedItem({ item, mark: cachedMark })}
                        className="nd-card nd-item-card p-4 flex items-start gap-3.5 cursor-pointer"
                      >
                        <CoverArtwork src={coverUrl} title={title} category={item.category} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span
                              className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                              style={{
                                backgroundColor: 'var(--nd-surface-muted)',
                                color: 'var(--nd-text-muted)',
                              }}
                            >
                              {getCategoryLabel(item.category)}
                            </span>
                            {year && (
                              <span
                                className="text-[11px]"
                                style={{ color: 'var(--nd-text-subtle)' }}
                              >
                                {year}
                              </span>
                            )}
                            {typeof item.rating === 'number' && Number.isFinite(item.rating) && (
                              <span
                                className="inline-flex items-center gap-0.5 text-[11px] font-semibold"
                                style={{ color: 'var(--nd-amber)' }}
                              >
                                <Star className="w-3 h-3 fill-current" />
                                {item.rating.toFixed(1)}
                              </span>
                            )}
                            {cachedMark && (
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-semibold ml-auto"
                                style={{
                                  backgroundColor: 'var(--nd-sage-soft)',
                                  color: 'var(--nd-sage)',
                                }}
                              >
                                {getShelfLabel(cachedMark.shelf_type)}
                              </span>
                            )}
                          </div>

                          <h3
                            className="nd-editorial text-base font-bold m-0 leading-snug line-clamp-2"
                            style={{ color: 'var(--nd-text)' }}
                          >
                            {title}
                          </h3>

                          {creators.length > 0 && (
                            <p
                              className="text-xs m-0 mt-0.5 truncate"
                              style={{ color: 'var(--nd-text-muted)' }}
                            >
                              {creators.join(' · ')}
                            </p>
                          )}

                          {brief && (
                            <p
                              className="text-xs m-0 mt-2 leading-relaxed line-clamp-2"
                              style={{ color: 'var(--nd-text-subtle)' }}
                            >
                              {brief}
                            </p>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {searchPages > 1 && (
                  <div className="flex items-center justify-center gap-3 mt-6">
                    <button
                      type="button"
                      disabled={searchPage <= 1 || searchLoading}
                      onClick={() => setSearchPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--nd-surface)',
                        color: 'var(--nd-text)',
                        border: '1px solid var(--nd-border)',
                      }}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Previous
                    </button>
                    <span className="text-xs" style={{ color: 'var(--nd-text-muted)' }}>
                      Page {searchPage} of {searchPages}
                    </span>
                    <button
                      type="button"
                      disabled={searchPage >= searchPages || searchLoading}
                      onClick={() => setSearchPage((p) => p + 1)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--nd-surface)',
                        color: 'var(--nd-text)',
                        border: '1px solid var(--nd-border)',
                      }}
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </main>

      {selectedItem && (
        <ItemDetailModal
          key={`${connection.connectionId}:${selectedItem.item.uuid}`}
          apiClient={apiClient}
          item={selectedItem.item}
          initialMark={selectedItem.mark}
          draftedComment={draftedCommentForModal}
          onConsumeDraftedComment={() => setDraftedCommentForModal(null)}
          onOpenCriticForItem={(detailItem, mark) => {
            setCriticFocus({ item: detailItem, mark });
            setCriticInitialMode('review');
            setCriticOpen(true);
          }}
          onSaved={(update) => {
            if (update) {
              setLoadedMarksByUuid((prev) => {
                const next = new Map(prev);
                if (update.mark) {
                  next.set(update.uuid, update.mark);
                } else {
                  next.delete(update.uuid);
                }
                return next;
              });
            }
            setShelfRefreshNonce((n) => n + 1);
          }}
          onClose={() => {
            setSelectedItem(null);
            setDraftedCommentForModal(null);
          }}
        />
      )}

      <CultureCriticDrawer
        key={`${connection.connectionId}:${criticSessionEpoch}`}
        open={criticOpen}
        initialMode={criticInitialMode}
        onClose={() => setCriticOpen(false)}
        shelfMarks={allLoadedMarks}
        activeShelfType={shelfType}
        activeCategory={shelfCategory}
        focusItem={criticFocus?.item ?? selectedItem?.item ?? null}
        focusMark={criticFocus?.mark ?? selectedItem?.mark ?? null}
        onCopyDraftToMarkEditor={(draftText, targetItem, targetMark) => {
          setSelectedItem({ item: targetItem, mark: targetMark });
          setDraftedCommentForModal(draftText);
        }}
        onRunSuggestedSearch={handleRunSuggestedSearch}
      />
    </div>
  );
};
