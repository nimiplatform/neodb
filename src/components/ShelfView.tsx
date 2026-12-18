import {
  BookOpen,
  Download,
  FileText,
  Film,
  Gamepad2,
  Headphones,
  MessageSquareQuote,
  Music,
  PenLine,
  Plus,
  Search,
  Sparkles,
  Tag,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import {
  CATEGORY_META,
  getCategoryStatusLabel,
  SHELF_STATUS_META,
} from '../neodb/config';
import {
  CULTURAL_CATEGORIES,
  SHELF_STATUSES,
  type CatalogItem,
  type CatalogSortOption,
  type CulturalCategory,
  type ShelfStatus,
} from '../neodb/types';
import { EditorialCover } from './EditorialCover';
import { StarRatingDisplay } from './StarRating';

const CATEGORY_ICONS: Readonly<Record<CulturalCategory, typeof BookOpen>> = {
  book: BookOpen,
  movie: Film,
  tv: Tv,
  music: Music,
  game: Gamepad2,
  podcast: Headphones,
};

export interface ShelfViewProps {
  readonly items: readonly CatalogItem[];
  readonly allItemsCount: number;
  readonly countsByCategory: Readonly<Record<CulturalCategory, number>>;
  readonly countsByStatus: Readonly<Record<ShelfStatus, number>>;
  readonly activeCategory: CulturalCategory | 'all';
  readonly activeStatus: ShelfStatus | 'all';
  readonly activeTag: string;
  readonly search: string;
  readonly sort: CatalogSortOption;
  readonly onChangeCategory: (cat: CulturalCategory | 'all') => void;
  readonly onChangeStatus: (status: ShelfStatus | 'all') => void;
  readonly onChangeTag: (tag: string) => void;
  readonly onChangeSearch: (query: string) => void;
  readonly onChangeSort: (sort: CatalogSortOption) => void;
  readonly onQuickStatusChange: (itemId: string, status: ShelfStatus) => void;
  readonly onEditItem: (item: CatalogItem) => void;
  readonly onOpenReviewPrompter: (item: CatalogItem) => void;
  readonly onOpenAddItem: () => void;
  readonly onExportJson: () => void;
  readonly onExportCsv: () => void;
  readonly onExportMarkdown: () => void;
  readonly onImportFile: (filename: string, text: string) => void;
}

export function ShelfView({
  items,
  allItemsCount,
  countsByCategory,
  countsByStatus,
  activeCategory,
  activeStatus,
  activeTag,
  search,
  sort,
  onChangeCategory,
  onChangeStatus,
  onChangeTag,
  onChangeSearch,
  onChangeSort,
  onQuickStatusChange,
  onEditItem,
  onOpenReviewPrompter,
  onOpenAddItem,
  onExportJson,
  onExportCsv,
  onExportMarkdown,
  onImportFile,
}: ShelfViewProps) {
  const [expandedReviewIds, setExpandedReviewIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleReviewExpand = (id: string) => {
    setExpandedReviewIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-6" data-testid="neodb-shelf-view">
      {/* Editorial Intro Banner */}
      <section className="rounded-2xl bg-gradient-to-br from-[#FFFDF9] via-[#FAF4EA] to-[#F3E9DB] border border-[#E5DDD0] p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C95D42]">
              <span>Personal Cultural Catalog</span>
              <span className="text-[#C7B9A5]">·</span>
              <span>书影音游播客个人档案</span>
            </div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-[#083B66] tracking-tight">
              Your Cultural Shelf & Reading Journal
            </h1>
            <p className="text-sm text-[#5F5448] leading-relaxed">
              Mark books, films, TV series, albums, indie games, and podcasts across NeoDB’s
              10-point half-star scale, collect reading notes, and curate salon lists locally.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((v) => !v)}
                data-testid="neodb-export-menu-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-[#FAF6F0] border border-[#DED4C4] text-xs font-medium text-[#3F372F] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#083B66]" />
                <span>Export</span>
              </button>
              {exportMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-48 rounded-xl bg-white border border-[#E2D6C5] shadow-lg py-1.5 z-20">
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      onExportJson();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-[#2B2520] hover:bg-[#FAF6F0] flex items-center justify-between cursor-pointer"
                  >
                    <span>JSON Archive</span>
                    <span className="text-[10px] text-[#8A7D6F]">.json</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      onExportCsv();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-[#2B2520] hover:bg-[#FAF6F0] flex items-center justify-between cursor-pointer"
                  >
                    <span>Spreadsheet CSV</span>
                    <span className="text-[10px] text-[#8A7D6F]">.csv</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      onExportMarkdown();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-[#2B2520] hover:bg-[#FAF6F0] flex items-center justify-between cursor-pointer"
                  >
                    <span>Markdown Journal</span>
                    <span className="text-[10px] text-[#8A7D6F]">.md</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-testid="neodb-import-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-[#FAF6F0] border border-[#DED4C4] text-xs font-medium text-[#3F372F] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#C95D42]" />
              <span>Import JSON/CSV</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv,application/json,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    onImportFile(file.name, reader.result);
                  }
                };
                reader.readAsText(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </section>

      {/* 6-Domain Cultural Category Bar */}
      <section aria-label="Cultural domain filters" className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onChangeCategory('all')}
          data-testid="neodb-category-all"
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
            activeCategory === 'all'
              ? 'bg-[#083B66] text-white border-[#083B66] shadow-xs'
              : 'bg-white text-[#4A4036] border-[#E5DDD0] hover:border-[#083B66]/40'
          }`}
        >
          <span>All Domains</span>
          <span
            className={`px-1.5 py-0.2 rounded-full text-[11px] tabular-nums ${
              activeCategory === 'all'
                ? 'bg-white/20 text-white'
                : 'bg-[#F3ECE1] text-[#6B5E52]'
            }`}
          >
            {allItemsCount}
          </span>
        </button>

        {CULTURAL_CATEGORIES.map((category) => {
          const meta = CATEGORY_META[category];
          const Icon = CATEGORY_ICONS[category];
          const active = activeCategory === category;
          return (
            <button
              key={category}
              type="button"
              onClick={() => onChangeCategory(category)}
              data-testid={`neodb-category-${category}`}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#083B66] text-white border-[#083B66] shadow-xs'
                  : 'bg-white text-[#4A4036] border-[#E5DDD0] hover:border-[#083B66]/40'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{meta.pluralLabel}</span>
              <span className="opacity-70 text-[11px]">{meta.zhLabel}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[11px] tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-[#F3ECE1] text-[#6B5E52]'
                }`}
              >
                {countsByCategory[category]}
              </span>
            </button>
          );
        })}
      </section>

      {/* Shelf Status Tabs + Search & Sort Controls */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#E5DDD0]">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="NeoDB shelf status">
          <button
            type="button"
            role="tab"
            aria-selected={activeStatus === 'all'}
            data-testid="neodb-status-all"
            onClick={() => onChangeStatus('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeStatus === 'all'
                ? 'bg-[#F3ECE1] text-[#083B66] font-semibold ring-1 ring-[#D9CCB8]'
                : 'text-[#6A5E52] hover:bg-[#F3ECE1]/60'
            }`}
          >
            All States ({allItemsCount})
          </button>

          {SHELF_STATUSES.map((status) => {
            const meta = SHELF_STATUS_META[status];
            const active = activeStatus === status;
            return (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`neodb-status-${status}`}
                onClick={() => onChangeStatus(status)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#F3ECE1] text-[#083B66] font-semibold ring-1 ring-[#D9CCB8]'
                    : 'text-[#6A5E52] hover:bg-[#F3ECE1]/60'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                <span>{meta.bilingualLabel}</span>
                <span className="text-[11px] opacity-70 tabular-nums">
                  {countsByStatus[status]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-none sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#8D8173] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => onChangeSearch(e.target.value)}
              data-testid="neodb-search-input"
              placeholder="Search title, 中文名, author, tag..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white border border-[#DED4C4] text-xs text-[#1D242B] placeholder-[#9B8F81] focus:outline-none focus:ring-2 focus:ring-[#083B66]/25 focus:border-[#083B66]"
            />
          </div>

          <select
            aria-label="Sort catalog"
            value={sort}
            onChange={(e) => onChangeSort(e.target.value as CatalogSortOption)}
            data-testid="neodb-sort-select"
            className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DED4C4] text-xs text-[#3B332B] focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
          >
            <option value="markedDate">Recently Marked</option>
            <option value="rating">Highest Rated</option>
            <option value="year">Release Year</option>
            <option value="title">Title (A–Z)</option>
          </select>
        </div>
      </section>

      {/* Active Tag Filter Pill */}
      {activeTag && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-[#6E6256]">Filtered by tag:</span>
          <button
            type="button"
            onClick={() => onChangeTag('')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#083B66] text-white font-medium cursor-pointer"
          >
            <Tag className="w-3 h-3" />
            <span>#{activeTag}</span>
            <X className="w-3 h-3 ml-0.5" />
          </button>
        </div>
      )}

      {/* Catalog Grid */}
      {items.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-[#D8CCBA] p-12 text-center space-y-3">
          <p className="font-editorial text-lg font-semibold text-[#083B66]">
            No cultural works match this shelf view
          </p>
          <p className="text-sm text-[#6E6256] max-w-md mx-auto">
            Try clearing a filter or mark a new book, film, TV series, music album, game, or
            podcast onto your shelf.
          </p>
          <div className="pt-2 flex justify-center gap-2">
            {(activeCategory !== 'all' || activeStatus !== 'all' || activeTag || search) && (
              <button
                type="button"
                onClick={() => {
                  onChangeCategory('all');
                  onChangeStatus('all');
                  onChangeTag('');
                  onChangeSearch('');
                }}
                className="px-3.5 py-2 rounded-lg bg-[#F3ECE1] hover:bg-[#E9DFCE] text-xs font-semibold text-[#3C332B] cursor-pointer"
              >
                Reset Filters
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAddItem}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#083B66] hover:bg-[#0B4D85] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Mark New Work</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {items.map((item) => {
            const catMeta = CATEGORY_META[item.category];
            const statusMeta = SHELF_STATUS_META[item.status];
            const hasLongReview = Boolean(item.reviewBody.trim());
            const reviewExpanded = expandedReviewIds.has(item.id);

            return (
              <article
                key={item.id}
                data-testid="neodb-catalog-card"
                className="group rounded-2xl bg-white border border-[#E5DDD0] hover:border-[#C95D42]/55 transition-all p-4 sm:p-5 flex flex-col justify-between gap-3.5 shadow-[0_1px_2px_rgba(30,24,18,0.03)]"
              >
                <div className="flex gap-4">
                  <button
                    type="button"
                    onClick={() => onEditItem(item)}
                    className="shrink-0 focus:outline-none cursor-pointer"
                    aria-label={`Open ${item.title}`}
                  >
                    <EditorialCover item={item} />
                  </button>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${catMeta.pillClass}`}
                          >
                            <span>{catMeta.label}</span>
                            <span className="opacity-75">{catMeta.zhLabel}</span>
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${statusMeta.badgeClass}`}
                          >
                            {getCategoryStatusLabel(item.category, item.status)}
                          </span>
                        </div>

                        <h2 className="font-editorial text-lg font-bold text-[#083B66] leading-snug">
                          <button
                            type="button"
                            onClick={() => onEditItem(item)}
                            className="text-left hover:text-[#C95D42] transition-colors cursor-pointer"
                          >
                            {item.title}
                          </button>
                        </h2>
                        {item.originalTitle && (
                          <p className="text-xs text-[#786C5F] font-medium">
                            {item.originalTitle}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onEditItem(item)}
                        aria-label={`Edit ${item.title}`}
                        className="p-1.5 rounded-lg text-[#8D8173] hover:text-[#083B66] hover:bg-[#F3ECE1] transition-colors shrink-0 cursor-pointer"
                      >
                        <PenLine className="w-4 h-4" />
                      </button>
                    </div>

                    <p className="text-xs text-[#6B5F53]">
                      {[item.creator, item.year ? String(item.year) : '', item.subtitle]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <StarRatingDisplay rating10={item.rating10} size="sm" showNumeric />
                      <span className="text-[11px] text-[#918477] tabular-nums">
                        Marked {item.markedDate}
                      </span>
                    </div>

                    {item.briefComment && (
                      <p className="text-xs sm:text-[13px] text-[#352F29] leading-relaxed bg-[#FAF6F0] border-l-2 border-[#D9644A] pl-3 py-1.5 rounded-r-md">
                        {item.briefComment}
                      </p>
                    )}

                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {item.tags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => onChangeTag(activeTag === tag ? '' : tag)}
                            className={`text-[11px] px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                              activeTag.toLowerCase() === tag.toLowerCase()
                                ? 'bg-[#083B66] text-white'
                                : 'bg-[#F3ECE1] text-[#605447] hover:bg-[#E7DCCB]'
                            }`}
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Expandable Long-Form Review & Reading Notes */}
                {hasLongReview && reviewExpanded && (
                  <div className="rounded-xl bg-[#FDFBF7] border border-[#E7DEC9] p-4 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#083B66]">
                      <MessageSquareQuote className="w-3.5 h-3.5 text-[#C95D42]" />
                      <span>{item.reviewTitle || 'Long-Form Review & Reading Notes'}</span>
                    </div>
                    <div className="font-editorial text-sm text-[#2A241E] whitespace-pre-wrap leading-relaxed">
                      {item.reviewBody}
                    </div>
                  </div>
                )}

                {/* Card Footer: Quick Shelf State Switch + Review / AI Prompter */}
                <div className="pt-2.5 border-t border-[#EFE8DC] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {SHELF_STATUSES.map((st) => {
                      const active = item.status === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => onQuickStatusChange(item.id, st)}
                          className={`px-2 py-0.5 rounded-md text-[11px] transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#083B66] text-white font-semibold'
                              : 'text-[#7A6D60] hover:bg-[#F3ECE1]'
                          }`}
                        >
                          {CATEGORY_META[item.category].statusVerbsZh[st]}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    {hasLongReview && (
                      <button
                        type="button"
                        onClick={() => toggleReviewExpand(item.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#083B66] hover:text-[#C95D42] cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{reviewExpanded ? 'Hide Notes' : 'Read Review'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenReviewPrompter(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#FAF3EB] hover:bg-[#F4E4D4] border border-[#EAD4BE] text-[11px] font-semibold text-[#9E4229] transition-colors cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Review / Club Prompts</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
