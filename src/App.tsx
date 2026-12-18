import { useEffect, useMemo, useState } from 'react';
import {
  AiCriticDrawer,
  type CriticDraftState,
  type CriticDrawerTab,
} from './components/AiCriticDrawer';
import { CollectionsView } from './components/CollectionsView';
import { Header } from './components/Header';
import { ItemEditorModal, type ItemEditorSavePayload } from './components/ItemEditorModal';
import { ShelfView } from './components/ShelfView';
import { StatsView } from './components/StatsView';
import { computeCatalogAnalytics, filterAndSortCatalog } from './neodb/catalog';
import { CATEGORY_META } from './neodb/config';
import {
  exportCatalogCsv,
  exportCatalogJson,
  exportCatalogMarkdown,
  importCatalogCsv,
  importCatalogJson,
  loadNeoDbState,
  saveNeoDbState,
} from './neodb/portability';
import {
  CULTURAL_CATEGORIES,
  type ActiveView,
  type CatalogItem,
  type CatalogSortOption,
  type CulturalCategory,
  type NeoDbState,
  type ShelfStatus,
} from './neodb/types';
import type { CultureRecommendationPick, ParsedReviewPromptResult } from './nimi/critic';
import { startPassiveNimiLifecycleObserver } from './nimi/runtime';

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function App() {
  const [state, setState] = useState<NeoDbState>(() => loadNeoDbState());
  const [activeView, setActiveView] = useState<ActiveView>('shelf');
  const [activeCategory, setActiveCategory] = useState<CulturalCategory | 'all'>('all');
  const [activeStatus, setActiveStatus] = useState<ShelfStatus | 'all'>('all');
  const [activeTag, setActiveTag] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<CatalogSortOption>('markedDate');

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);

  const [criticOpen, setCriticOpen] = useState(false);
  const [criticTab, setCriticTab] = useState<CriticDrawerTab>('recommend');
  const [criticDraft, setCriticDraft] = useState<CriticDraftState>(() => ({
    targetCategory: 'all',
    moodPrompt: '',
    recommendRawText: '',
    recommendResult: null,
    prompterItemId: '',
    prompterMode: 'review',
    bulletNotes: '',
    prompterRawText: '',
    prompterResult: null,
  }));

  const [toast, setToast] = useState<{
    readonly message: string;
    readonly tone: 'info' | 'error';
  } | null>(null);

  useEffect(() => {
    saveNeoDbState(state);
  }, [state]);

  useEffect(() => {
    // Passive disconnect cancellation only — NEVER clears local catalog/reviews/collections.
    return startPassiveNimiLifecycleObserver();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = (message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
  };

  const countsByCategory = useMemo(() => {
    const counts: Record<CulturalCategory, number> = {
      book: 0,
      movie: 0,
      tv: 0,
      music: 0,
      game: 0,
      podcast: 0,
    };
    for (const item of state.items) {
      counts[item.category] += 1;
    }
    return counts;
  }, [state.items]);

  const countsByStatus = useMemo(() => {
    const counts: Record<ShelfStatus, number> = {
      wishlist: 0,
      progress: 0,
      complete: 0,
      dropped: 0,
    };
    for (const item of state.items) {
      counts[item.status] += 1;
    }
    return counts;
  }, [state.items]);

  const filteredItems = useMemo(
    () =>
      filterAndSortCatalog(state.items, {
        category: activeCategory,
        status: activeStatus,
        tag: activeTag,
        search,
        sort,
      }),
    [state.items, activeCategory, activeStatus, activeTag, search, sort],
  );

  const analytics = useMemo(() => computeCatalogAnalytics(state), [state]);

  const handleOpenAddItem = () => {
    setEditingItem(null);
    setItemModalOpen(true);
  };

  const handleEditItem = (item: CatalogItem) => {
    setEditingItem(item);
    setItemModalOpen(true);
  };

  const handleQuickStatusChange = (itemId: string, nextStatus: ShelfStatus) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              status: nextStatus,
              markedDate: now.slice(0, 10),
              updatedAt: now,
            }
          : item,
      ),
    }));
  };

  const handleSaveItem = (payload: ItemEditorSavePayload) => {
    const now = new Date().toISOString();
    const targetId = payload.id ?? createId('neodb');
    const selectedCols = new Set(payload.collectionIds);

    setState((prev) => {
      const existing = prev.items.find((i) => i.id === targetId);
      const nextItem: CatalogItem = {
        id: targetId,
        title: payload.title,
        originalTitle: payload.originalTitle,
        category: payload.category,
        status: payload.status,
        rating10: payload.rating10,
        year: payload.year,
        creator: payload.creator,
        subtitle: payload.subtitle,
        tags: payload.tags,
        briefComment: payload.briefComment,
        reviewTitle: payload.reviewTitle,
        reviewBody: payload.reviewBody,
        markedDate: payload.markedDate,
        coverTheme: payload.coverTheme,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const nextItems = existing
        ? prev.items.map((item) => (item.id === targetId ? nextItem : item))
        : [nextItem, ...prev.items];

      const nextCollections = prev.collections.map((col) => {
        const has = col.itemIds.includes(targetId);
        const shouldHave = selectedCols.has(col.id);
        if (has === shouldHave) return col;
        return {
          ...col,
          itemIds: shouldHave
            ? [...col.itemIds, targetId]
            : col.itemIds.filter((id) => id !== targetId),
          updatedAt: now,
        };
      });

      return {
        ...prev,
        items: nextItems,
        collections: nextCollections,
      };
    });

    setItemModalOpen(false);
    setEditingItem(null);
    showToast(payload.id ? `Updated "${payload.title}"` : `Marked "${payload.title}" on your shelf`);
  };

  const handleDeleteItem = (itemId: string) => {
    const removed = state.items.find((i) => i.id === itemId);
    setState((prev) => ({
      ...prev,
      items: prev.items.filter((i) => i.id !== itemId),
      collections: prev.collections.map((col) => ({
        ...col,
        itemIds: col.itemIds.filter((id) => id !== itemId),
      })),
    }));
    setItemModalOpen(false);
    setEditingItem(null);
    if (removed) showToast(`Removed "${removed.title}"`);
  };

  const handleCreateCollection = (input: {
    name: string;
    subtitle: string;
    description: string;
    curatorTag: string;
    itemIds: string[];
  }) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      collections: [
        {
          id: createId('col'),
          name: input.name,
          subtitle: input.subtitle,
          description: input.description,
          curatorTag: input.curatorTag,
          itemIds: input.itemIds,
          createdAt: now,
          updatedAt: now,
        },
        ...prev.collections,
      ],
    }));
    showToast(`Created collection "${input.name}"`);
  };

  const handleUpdateCollection = (
    collectionId: string,
    input: {
      name: string;
      subtitle: string;
      description: string;
      curatorTag: string;
      itemIds: string[];
    },
  ) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      collections: prev.collections.map((col) =>
        col.id === collectionId
          ? {
              ...col,
              name: input.name,
              subtitle: input.subtitle,
              description: input.description,
              curatorTag: input.curatorTag,
              itemIds: input.itemIds,
              updatedAt: now,
            }
          : col,
      ),
    }));
    showToast(`Updated collection "${input.name}"`);
  };

  const handleDeleteCollection = (collectionId: string) => {
    const removed = state.collections.find((c) => c.id === collectionId);
    setState((prev) => ({
      ...prev,
      collections: prev.collections.filter((c) => c.id !== collectionId),
    }));
    if (removed) showToast(`Deleted collection "${removed.name}"`);
  };

  const handleToggleItemInCollection = (collectionId: string, itemId: string) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      collections: prev.collections.map((col) => {
        if (col.id !== collectionId) return col;
        const exists = col.itemIds.includes(itemId);
        return {
          ...col,
          itemIds: exists
            ? col.itemIds.filter((id) => id !== itemId)
            : [...col.itemIds, itemId],
          updatedAt: now,
        };
      }),
    }));
  };

  const handleAddPickToWishlist = (pick: CultureRecommendationPick) => {
    const exists = state.items.some(
      (item) => item.title.trim().toLowerCase() === pick.title.trim().toLowerCase(),
    );
    if (exists) return;

    const now = new Date().toISOString();
    const newItem: CatalogItem = {
      id: createId('neodb'),
      title: pick.title,
      originalTitle: pick.originalTitle,
      category: pick.category,
      status: 'wishlist',
      rating10: null,
      year: pick.year,
      creator: pick.creator,
      subtitle: 'Curated via AI Cultural Critic',
      tags: [...pick.tags],
      briefComment: pick.pitch,
      reviewTitle: '',
      reviewBody: '',
      markedDate: now.slice(0, 10),
      coverTheme: CATEGORY_META[pick.category].defaultCoverTheme,
      createdAt: now,
      updatedAt: now,
    };

    setState((prev) => ({
      ...prev,
      items: [newItem, ...prev.items],
    }));
    showToast(`Added "${pick.title}" to Wishlist 想看/想读`);
  };

  const handleSavePromptToItem = (itemId: string, result: ParsedReviewPromptResult) => {
    const now = new Date().toISOString();
    const formattedNotes =
      result.mode === 'discussion' && result.questions.length > 0
        ? `${result.body}\n\nDiscussion Questions:\n${result.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}`
        : result.body;

    setState((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== itemId) return item;
        const combinedBody = item.reviewBody.trim()
          ? `${item.reviewBody.trim()}\n\n---\n${formattedNotes}`
          : formattedNotes;
        return {
          ...item,
          reviewTitle: item.reviewTitle.trim() || result.headline,
          reviewBody: combinedBody,
          updatedAt: now,
        };
      }),
    }));
    showToast('Saved notes to catalog entry');
  };

  const handleOpenReviewPrompter = (item: CatalogItem) => {
    setCriticTab('prompter');
    setCriticDraft((prev) => ({
      ...prev,
      prompterItemId: item.id,
      bulletNotes: item.briefComment || '',
      prompterRawText: '',
      prompterResult: null,
    }));
    setCriticOpen(true);
  };

  const handleExportJson = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `neodb-catalog-${dateStamp}.json`,
      exportCatalogJson(state),
      'application/json',
    );
    showToast('Exported NeoDB JSON archive');
  };

  const handleExportCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `neodb-catalog-${dateStamp}.csv`,
      exportCatalogCsv(state.items),
      'text/csv;charset=utf-8',
    );
    showToast('Exported NeoDB CSV spreadsheet');
  };

  const handleExportMarkdown = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `neodb-journal-${dateStamp}.md`,
      exportCatalogMarkdown(state),
      'text/markdown;charset=utf-8',
    );
    showToast('Exported NeoDB Markdown cultural journal');
  };

  const handleImportFile = (filename: string, text: string) => {
    try {
      const lower = filename.toLowerCase();
      if (lower.endsWith('.csv') || (!text.trim().startsWith('{') && text.includes(','))) {
        const importedItems = importCatalogCsv(text);
        setState((prev) => {
          const existingTitles = new Set(
            prev.items.map((i) => `${i.category}::${i.title.trim().toLowerCase()}`),
          );
          const fresh = importedItems.filter(
            (i) => !existingTitles.has(`${i.category}::${i.title.trim().toLowerCase()}`),
          );
          return {
            ...prev,
            items: [...fresh, ...prev.items],
          };
        });
        showToast(`Imported ${importedItems.length} works from CSV`);
      } else {
        const imported = importCatalogJson(text);
        setState(imported);
        showToast(
          `Restored ${imported.items.length} works & ${imported.collections.length} collections`,
        );
      }
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Failed to import archive file.',
        'error',
      );
    }
  };

  const defaultModalCategory: CulturalCategory =
    activeCategory === 'all' ? CULTURAL_CATEGORIES[0] : activeCategory;

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#1D242B] flex flex-col">
      <Header
        activeView={activeView}
        itemCount={state.items.length}
        collectionCount={state.collections.length}
        onSelectView={setActiveView}
        onOpenAddItem={handleOpenAddItem}
        onOpenAiCritic={() => {
          setCriticTab('recommend');
          setCriticOpen(true);
        }}
      />

      <main className="flex-1">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {activeView === 'shelf' && (
            <ShelfView
              items={filteredItems}
              allItemsCount={state.items.length}
              countsByCategory={countsByCategory}
              countsByStatus={countsByStatus}
              activeCategory={activeCategory}
              activeStatus={activeStatus}
              activeTag={activeTag}
              search={search}
              sort={sort}
              onChangeCategory={setActiveCategory}
              onChangeStatus={setActiveStatus}
              onChangeTag={setActiveTag}
              onChangeSearch={setSearch}
              onChangeSort={setSort}
              onQuickStatusChange={handleQuickStatusChange}
              onEditItem={handleEditItem}
              onOpenReviewPrompter={handleOpenReviewPrompter}
              onOpenAddItem={handleOpenAddItem}
              onExportJson={handleExportJson}
              onExportCsv={handleExportCsv}
              onExportMarkdown={handleExportMarkdown}
              onImportFile={handleImportFile}
            />
          )}

          {activeView === 'collections' && (
            <CollectionsView
              collections={state.collections}
              items={state.items}
              onCreateCollection={handleCreateCollection}
              onUpdateCollection={handleUpdateCollection}
              onDeleteCollection={handleDeleteCollection}
              onToggleItemInCollection={handleToggleItemInCollection}
              onEditItem={handleEditItem}
            />
          )}

          {activeView === 'stats' && (
            <StatsView
              analytics={analytics}
              onSelectItem={handleEditItem}
              onOpenAiCritic={() => {
                setCriticTab('recommend');
                setCriticOpen(true);
              }}
              onExportJson={handleExportJson}
              onExportCsv={handleExportCsv}
              onExportMarkdown={handleExportMarkdown}
              onImportFile={handleImportFile}
            />
          )}
        </div>
      </main>

      <footer className="border-t border-[#E5DDD0] bg-[#F5EFE6]/70 py-4 mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-2 text-xs text-[#7B6E61]">
          <span>
            <strong className="font-editorial text-[#083B66]">NeoDB</strong> · Personal Cultural
            Catalog (AGPL-3.0, adapted from neodb-social/neodb)
          </span>
          <span>Local-first storage · Exportable JSON / CSV / Markdown</span>
        </div>
      </footer>

      <ItemEditorModal
        open={itemModalOpen}
        editingItem={editingItem}
        defaultCategory={defaultModalCategory}
        collections={state.collections}
        onClose={() => {
          setItemModalOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSaveItem}
        onDelete={handleDeleteItem}
        onOpenReviewPrompter={handleOpenReviewPrompter}
      />

      <AiCriticDrawer
        open={criticOpen}
        tab={criticTab}
        items={state.items}
        draft={criticDraft}
        onChangeTab={setCriticTab}
        onUpdateDraft={setCriticDraft}
        onAddPickToWishlist={handleAddPickToWishlist}
        onSavePromptToItem={handleSavePromptToItem}
        onClose={() => setCriticOpen(false)}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="neodb-toast"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border shadow-lg text-xs sm:text-sm font-medium ${
            toast.tone === 'error'
              ? 'bg-[#9B2C20] border-[#7D2218] text-white'
              : 'bg-[#083B66] border-[#052745] text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
