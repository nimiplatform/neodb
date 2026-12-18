import { BookMarked, Check, PenLine, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { CATEGORY_META } from '../neodb/config';
import type { CatalogItem, CuratedCollection } from '../neodb/types';
import { EditorialCover } from './EditorialCover';
import { StarRatingDisplay } from './StarRating';

export interface CollectionsViewProps {
  readonly collections: readonly CuratedCollection[];
  readonly items: readonly CatalogItem[];
  readonly onCreateCollection: (input: {
    name: string;
    subtitle: string;
    description: string;
    curatorTag: string;
    itemIds: string[];
  }) => void;
  readonly onUpdateCollection: (
    collectionId: string,
    input: {
      name: string;
      subtitle: string;
      description: string;
      curatorTag: string;
      itemIds: string[];
    },
  ) => void;
  readonly onDeleteCollection: (collectionId: string) => void;
  readonly onToggleItemInCollection: (collectionId: string, itemId: string) => void;
  readonly onEditItem: (item: CatalogItem) => void;
}

export function CollectionsView({
  collections,
  items,
  onCreateCollection,
  onUpdateCollection,
  onDeleteCollection,
  onToggleItemInCollection,
  onEditItem,
}: CollectionsViewProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [curatorTag, setCuratorTag] = useState('Book Club');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [managingCollectionId, setManagingCollectionId] = useState<string | null>(null);

  const itemMap = new Map(items.map((item) => [item.id, item]));

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setSubtitle('');
    setDescription('');
    setCuratorTag('Book Club');
    setSelectedIds([]);
    setEditorOpen(true);
  };

  const openEdit = (col: CuratedCollection) => {
    setEditingId(col.id);
    setName(col.name);
    setSubtitle(col.subtitle);
    setDescription(col.description);
    setCuratorTag(col.curatorTag);
    setSelectedIds([...col.itemIds]);
    setEditorOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload = {
      name: name.trim(),
      subtitle: subtitle.trim(),
      description: description.trim(),
      curatorTag: curatorTag.trim() || 'Curated List',
      itemIds: selectedIds,
    };
    if (editingId) {
      onUpdateCollection(editingId, payload);
    } else {
      onCreateCollection(payload);
    }
    setEditorOpen(false);
    setEditingId(null);
  };

  const toggleDraftId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div className="space-y-6" data-testid="neodb-collections-view">
      <section className="rounded-2xl bg-gradient-to-br from-[#FFFDF9] to-[#F3ECE1] border border-[#E5DDD0] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#083B66]">
            <span>Curated Lists & Book Clubs</span>
            <span className="text-[#C7B9A5]">·</span>
            <span>文化豆列与读书观影会</span>
          </div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-[#083B66]">
            Curated Collections
          </h1>
          <p className="text-sm text-[#5F5448] max-w-2xl">
            Group books, films, music, games, and podcasts into thematic salon shelves, seasonal
            reading circles, or favorite year-end lists.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          data-testid="neodb-create-collection-btn"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#083B66] hover:bg-[#0B4D85] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Collection</span>
        </button>
      </section>

      {collections.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-[#D8CCBA] p-12 text-center space-y-3">
          <BookMarked className="w-8 h-8 text-[#C95D42] mx-auto" />
          <p className="font-editorial text-lg font-semibold text-[#083B66]">
            Start your first Curated List or Book Club
          </p>
          <p className="text-sm text-[#6E6256]">
            Assemble reading challenges, director retrospectives, or cozy autumn game lists.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#083B66] text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Collection</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {collections.map((col) => {
            const members = col.itemIds
              .map((id) => itemMap.get(id))
              .filter((x): x is CatalogItem => Boolean(x));
            const ratedMembers = members.filter((m) => m.rating10 !== null);
            const avg10 =
              ratedMembers.length > 0
                ? Math.round(
                    (ratedMembers.reduce((s, m) => s + (m.rating10 ?? 0), 0) /
                      ratedMembers.length) *
                      10,
                  ) / 10
                : null;
            const isManaging = managingCollectionId === col.id;

            return (
              <article
                key={col.id}
                data-testid="neodb-collection-card"
                className="rounded-2xl bg-white border border-[#E5DDD0] p-5 space-y-4 shadow-[0_1px_2px_rgba(30,24,18,0.03)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-[#F8EAE5] border border-[#E7C6BC] text-[#9E3F28] text-[10px] font-semibold uppercase tracking-wider">
                        {col.curatorTag}
                      </span>
                      <span className="text-xs text-[#7B6E61] tabular-nums">
                        {members.length} {members.length === 1 ? 'work' : 'works'}
                        {avg10 !== null ? ` · Avg ${(avg10 / 2).toFixed(1)}★ (${avg10}/10)` : ''}
                      </span>
                    </div>
                    <h2 className="font-editorial text-xl font-bold text-[#083B66]">
                      {col.name}
                    </h2>
                    {col.subtitle && (
                      <p className="text-xs font-medium text-[#7D7062]">{col.subtitle}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(col)}
                      aria-label={`Edit collection ${col.name}`}
                      className="p-1.5 rounded-lg text-[#7D7062] hover:text-[#083B66] hover:bg-[#F3ECE1] cursor-pointer"
                    >
                      <PenLine className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCollection(col.id)}
                      aria-label={`Delete collection ${col.name}`}
                      className="p-1.5 rounded-lg text-[#7D7062] hover:text-[#B9382C] hover:bg-[#FCECE9] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {col.description && (
                  <p className="text-sm text-[#4A4036] leading-relaxed">{col.description}</p>
                )}

                {members.length > 0 ? (
                  <div className="space-y-2">
                    {members.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center gap-3 p-2.5 rounded-xl bg-[#FAF6F0] border border-[#ECE3D4] hover:border-[#D9C7AE] transition-colors"
                      >
                        <EditorialCover item={entry} size="mini" />
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onEditItem(entry)}
                            className="font-editorial text-sm font-bold text-[#083B66] hover:text-[#C95D42] truncate block text-left w-full cursor-pointer"
                          >
                            {entry.title}
                            {entry.originalTitle ? ` · ${entry.originalTitle}` : ''}
                          </button>
                          <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-[#736658]">
                            <span>{CATEGORY_META[entry.category].label}</span>
                            {entry.creator && <span>· {entry.creator}</span>}
                            <StarRatingDisplay
                              rating10={entry.rating10}
                              size="sm"
                              showNumeric={false}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleItemInCollection(col.id, entry.id)}
                          aria-label={`Remove ${entry.title} from ${col.name}`}
                          className="p-1 rounded text-[#8E8173] hover:text-[#B9382C] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs italic text-[#8D8173] py-2">
                    No works added to this collection yet.
                  </p>
                )}

                <div className="pt-2 border-t border-[#EFE8DC]">
                  <button
                    type="button"
                    onClick={() =>
                      setManagingCollectionId(isManaging ? null : col.id)
                    }
                    className="text-xs font-semibold text-[#083B66] hover:text-[#C95D42] cursor-pointer"
                  >
                    {isManaging ? 'Done Selecting Works' : '+ Add / Toggle Works from Shelf'}
                  </button>

                  {isManaging && (
                    <div className="mt-3 max-h-48 overflow-y-auto space-y-1 pr-1">
                      {items.map((item) => {
                        const included = col.itemIds.includes(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => onToggleItemInCollection(col.id, item.id)}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-left text-xs border transition-colors cursor-pointer ${
                              included
                                ? 'bg-[#EAF2E6] border-[#C4D8B9] text-[#2F4A20] font-medium'
                                : 'bg-[#FAF6F0] border-[#ECE3D4] text-[#4E443A] hover:bg-[#F3ECE1]'
                            }`}
                          >
                            <span className="truncate">
                              [{CATEGORY_META[item.category].zhLabel}] {item.title}
                            </span>
                            {included && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Collection Editor Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setEditorOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? 'Edit Collection' : 'Create Collection'}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#FFFDF9] border border-[#E2D6C5] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E5DDD0] flex items-center justify-between">
              <h2 className="font-editorial text-lg font-bold text-[#083B66]">
                {editingId ? 'Edit Curated Collection' : 'New Curated Collection'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-lg text-[#7A6D60] hover:bg-[#F3ECE1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#4A4036] mb-1">
                    Collection Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Autumn Reading Club 2026"
                    className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A4036] mb-1">
                    Salon Label
                  </label>
                  <input
                    type="text"
                    value={curatorTag}
                    onChange={(e) => setCuratorTag(e.target.value)}
                    placeholder="Book Club"
                    className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4A4036] mb-1">
                  Bilingual Subtitle (optional)
                </label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="e.g. 秋季读书会精选片单"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4A4036] mb-1">
                  Curator Note
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What connects the works in this list?"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4A4036] mb-1.5">
                  Include Works ({selectedIds.length} selected)
                </label>
                <div className="max-h-44 overflow-y-auto space-y-1 border border-[#E5DDD0] rounded-xl p-2 bg-[#FAF6F0]">
                  {items.map((item) => {
                    const checked = selectedIds.includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white cursor-pointer text-xs text-[#2B2520]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDraftId(item.id)}
                          className="accent-[#083B66]"
                        />
                        <span className="font-medium truncate">{item.title}</span>
                        <span className="text-[11px] text-[#85786B] ml-auto shrink-0">
                          {CATEGORY_META[item.category].label}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 rounded-lg bg-[#F3ECE1] hover:bg-[#E7DCCB] text-xs font-semibold text-[#4A4036] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#083B66] hover:bg-[#0B4D85] text-white text-xs font-semibold cursor-pointer"
                >
                  {editingId ? 'Save Changes' : 'Create Collection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
