import { Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  CATEGORY_META,
  COVER_THEME_PALETTE,
  getCategoryStatusLabel,
} from '../neodb/config';
import {
  COVER_THEMES,
  CULTURAL_CATEGORIES,
  SHELF_STATUSES,
  type CatalogItem,
  type CoverTheme,
  type CulturalCategory,
  type CuratedCollection,
  type ShelfStatus,
} from '../neodb/types';
import { StarRatingPicker } from './StarRating';

export interface ItemEditorSavePayload {
  readonly id?: string;
  readonly title: string;
  readonly originalTitle: string;
  readonly category: CulturalCategory;
  readonly status: ShelfStatus;
  readonly rating10: number | null;
  readonly year: number | null;
  readonly creator: string;
  readonly subtitle: string;
  readonly tags: string[];
  readonly briefComment: string;
  readonly reviewTitle: string;
  readonly reviewBody: string;
  readonly markedDate: string;
  readonly coverTheme: CoverTheme;
  readonly collectionIds: string[];
}

export interface ItemEditorModalProps {
  readonly open: boolean;
  readonly editingItem: CatalogItem | null;
  readonly defaultCategory: CulturalCategory;
  readonly collections: readonly CuratedCollection[];
  readonly onClose: () => void;
  readonly onSave: (payload: ItemEditorSavePayload) => void;
  readonly onDelete: (itemId: string) => void;
  readonly onOpenReviewPrompter?: (item: CatalogItem) => void;
}

export function ItemEditorModal({
  open,
  editingItem,
  defaultCategory,
  collections,
  onClose,
  onSave,
  onDelete,
  onOpenReviewPrompter,
}: ItemEditorModalProps) {
  const [title, setTitle] = useState('');
  const [originalTitle, setOriginalTitle] = useState('');
  const [category, setCategory] = useState<CulturalCategory>(defaultCategory);
  const [status, setStatus] = useState<ShelfStatus>('complete');
  const [rating10, setRating10] = useState<number | null>(8);
  const [yearText, setYearText] = useState('');
  const [creator, setCreator] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [briefComment, setBriefComment] = useState('');
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [markedDate, setMarkedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [coverTheme, setCoverTheme] = useState<CoverTheme>('terracotta');
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setTitle(editingItem.title);
      setOriginalTitle(editingItem.originalTitle);
      setCategory(editingItem.category);
      setStatus(editingItem.status);
      setRating10(editingItem.rating10);
      setYearText(editingItem.year !== null ? String(editingItem.year) : '');
      setCreator(editingItem.creator);
      setSubtitle(editingItem.subtitle);
      setTagsText(editingItem.tags.join(', '));
      setBriefComment(editingItem.briefComment);
      setReviewTitle(editingItem.reviewTitle);
      setReviewBody(editingItem.reviewBody);
      setMarkedDate(editingItem.markedDate);
      setCoverTheme(editingItem.coverTheme);
      setSelectedCollections(
        collections
          .filter((col) => col.itemIds.includes(editingItem.id))
          .map((col) => col.id),
      );
    } else {
      setTitle('');
      setOriginalTitle('');
      setCategory(defaultCategory);
      setStatus('complete');
      setRating10(8);
      setYearText(String(new Date().getFullYear()));
      setCreator('');
      setSubtitle('');
      setTagsText('');
      setBriefComment('');
      setReviewTitle('');
      setReviewBody('');
      setMarkedDate(new Date().toISOString().slice(0, 10));
      setCoverTheme(CATEGORY_META[defaultCategory].defaultCoverTheme);
      setSelectedCollections([]);
    }
  }, [open, editingItem, defaultCategory, collections]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const catMeta = CATEGORY_META[category];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const parsedYear = /^\d{4}$/.test(yearText.trim())
      ? Number.parseInt(yearText.trim(), 10)
      : null;
    const tags = tagsText
      .split(/[,，;]+/)
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);

    onSave({
      id: editingItem?.id,
      title: title.trim(),
      originalTitle: originalTitle.trim(),
      category,
      status,
      rating10,
      year: parsedYear,
      creator: creator.trim(),
      subtitle: subtitle.trim(),
      tags: [...new Set(tags)].slice(0, 10),
      briefComment: briefComment.trim(),
      reviewTitle: reviewTitle.trim(),
      reviewBody: reviewBody.trim(),
      markedDate: markedDate || new Date().toISOString().slice(0, 10),
      coverTheme,
      collectionIds: selectedCollections,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingItem ? 'Edit NeoDB Mark' : 'Mark New Work'}
        data-testid="neodb-item-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl bg-[#FFFDF9] border border-[#E2D6C5] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-6 py-4 border-b border-[#E5DDD0] bg-[#FAF4EA] flex items-center justify-between gap-2">
          <div>
            <h2 className="font-editorial text-xl font-bold text-[#083B66]">
              {editingItem ? `Edit Mark · ${editingItem.title}` : 'Mark a Cultural Work'}
            </h2>
            <p className="text-xs text-[#75685A]">
              Shelf state, 10-point NeoDB half-star rating, brief comment & reading notes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mark dialog"
            className="p-1.5 rounded-lg text-[#7A6D60] hover:bg-[#EFE6D8] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {/* Domain Selector */}
          <div>
            <label className="block text-xs font-semibold text-[#4A4036] mb-1.5">
              Cultural Domain 分类
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {CULTURAL_CATEGORIES.map((cat) => {
                const m = CATEGORY_META[cat];
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategory(cat);
                      if (!editingItem) setCoverTheme(m.defaultCoverTheme);
                    }}
                    className={`py-2 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#083B66] border-[#083B66] text-white'
                        : 'bg-white border-[#E2D6C5] text-[#4E443A] hover:border-[#083B66]/40'
                    }`}
                  >
                    <div>{m.label}</div>
                    <div className="text-[10px] opacity-75 font-normal">{m.zhLabel}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Titles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="neodb-field-title" className="block text-xs font-semibold text-[#4A4036] mb-1">
                Title *
              </label>
              <input
                id="neodb-field-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Invisible Cities"
                className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
              />
            </div>

            <div>
              <label htmlFor="neodb-field-orig-title" className="block text-xs font-semibold text-[#4A4036] mb-1">
                Original / Bilingual Title 原名/中文名
              </label>
              <input
                id="neodb-field-orig-title"
                type="text"
                value={originalTitle}
                onChange={(e) => setOriginalTitle(e.target.value)}
                placeholder="e.g. 看不见的城市"
                className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
              />
            </div>
          </div>

          {/* Creator, Year, Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#4A4036] mb-1">
                {catMeta.creatorLabel}
              </label>
              <input
                type="text"
                value={creator}
                onChange={(e) => setCreator(e.target.value)}
                placeholder={catMeta.creatorLabel}
                className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4A4036] mb-1">
                Year
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={yearText}
                onChange={(e) => setYearText(e.target.value)}
                placeholder="2024"
                className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4A4036] mb-1">
                Marked Date
              </label>
              <input
                type="date"
                value={markedDate}
                onChange={(e) => setMarkedDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
              />
            </div>
          </div>

          {/* Edition / Subtitle & Tags */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#4A4036] mb-1">
                Edition / Details
              </label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder={catMeta.subtitlePlaceholder}
                className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4A4036] mb-1">
                Tags (comma-separated)
              </label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="literary, slow-cinema, book-club"
                className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
              />
            </div>
          </div>

          {/* Shelf State */}
          <div>
            <label className="block text-xs font-semibold text-[#4A4036] mb-1.5">
              Shelf Status 标记状态
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SHELF_STATUSES.map((st) => {
                const active = status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatus(st)}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#C95D42] border-[#C95D42] text-white'
                        : 'bg-white border-[#E2D6C5] text-[#4E443A] hover:border-[#C95D42]/40'
                    }`}
                  >
                    {getCategoryStatusLabel(category, st)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 10-Point Star Rating */}
          <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0CF] p-4">
            <label className="block text-xs font-semibold text-[#4A4036] mb-2">
              Rating (0.5–5.0 Stars · NeoDB 10-Point Scale)
            </label>
            <StarRatingPicker value={rating10} onChange={setRating10} />
          </div>

          {/* Brief Comment */}
          <div>
            <label className="block text-xs font-semibold text-[#4A4036] mb-1">
              Brief Comment 短评
            </label>
            <textarea
              rows={2}
              value={briefComment}
              onChange={(e) => setBriefComment(e.target.value)}
              placeholder="A crisp 1–2 sentence impression shown on your shelf card..."
              className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
            />
          </div>

          {/* Long-Form Review & Reading Notes */}
          <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0CF] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#083B66]">
                Long-Form Review & Reading Notes 长评与读书笔记
              </span>
              {editingItem && onOpenReviewPrompter && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenReviewPrompter(editingItem);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#C95D42] hover:text-[#A13E25] cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Polish with AI Critic</span>
                </button>
              )}
            </div>
            <input
              type="text"
              value={reviewTitle}
              onChange={(e) => setReviewTitle(e.target.value)}
              placeholder="Review headline (optional)"
              className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
            />
            <textarea
              rows={4}
              value={reviewBody}
              onChange={(e) => setReviewBody(e.target.value)}
              placeholder="Long-form essay, reading quotes, or book-club reflections..."
              className="w-full px-3 py-2 rounded-lg bg-white border border-[#DED4C4] text-sm font-editorial focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
            />
          </div>

          {/* Cover Theme & Curated Lists */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#4A4036] mb-1.5">
                Editorial Cover Palette
              </label>
              <div className="flex flex-wrap gap-2">
                {COVER_THEMES.map((theme) => {
                  const p = COVER_THEME_PALETTE[theme];
                  const active = coverTheme === theme;
                  return (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => setCoverTheme(theme)}
                      title={p.label}
                      aria-label={`Select ${p.label} cover theme`}
                      className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                        active ? 'border-[#083B66] scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: p.bgFrom }}
                    />
                  );
                })}
              </div>
            </div>

            {collections.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[#4A4036] mb-1.5">
                  Curated Collections 豆列
                </label>
                <div className="space-y-1 max-h-24 overflow-y-auto">
                  {collections.map((col) => {
                    const checked = selectedCollections.includes(col.id);
                    return (
                      <label
                        key={col.id}
                        className="flex items-center gap-2 text-xs text-[#3F362E] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedCollections((prev) =>
                              prev.includes(col.id)
                                ? prev.filter((id) => id !== col.id)
                                : [...prev, col.id],
                            )
                          }
                          className="accent-[#083B66]"
                        />
                        <span className="truncate">{col.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="pt-3 border-t border-[#E5DDD0] flex items-center justify-between gap-2">
            {editingItem ? (
              <button
                type="button"
                onClick={() => onDelete(editingItem.id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#B9382C] hover:bg-[#FCECE9] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Work</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-[#F3ECE1] hover:bg-[#E7DCCB] text-xs font-semibold text-[#4A4036] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="neodb-save-item-btn"
                className="px-4 py-2 rounded-lg bg-[#083B66] hover:bg-[#0B4D85] text-white text-xs font-semibold shadow-xs cursor-pointer"
              >
                {editingItem ? 'Save Mark' : 'Add to Shelf'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
