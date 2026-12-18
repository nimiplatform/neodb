import {
  BookmarkPlus,
  BookOpenText,
  Check,
  MessageSquareHeart,
  Sparkles,
  Square,
  Star,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CATEGORY_META } from '../neodb/config';
import {
  CULTURAL_CATEGORIES,
  type CatalogItem,
  type CulturalCategory,
} from '../neodb/types';
import {
  NEODB_CRITIC_SLOT_ID,
  streamCultureRecommendations,
  streamReviewPrompter,
  type CultureRecommendationPick,
  type ParsedCultureRecommendations,
  type ParsedReviewPromptResult,
  type ReviewPrompterMode,
} from '../nimi/critic';

export type CriticDrawerTab = 'recommend' | 'prompter';

export interface CriticDraftState {
  readonly targetCategory: CulturalCategory | 'all';
  readonly moodPrompt: string;
  readonly recommendRawText: string;
  readonly recommendResult: ParsedCultureRecommendations | null;
  readonly prompterItemId: string;
  readonly prompterMode: ReviewPrompterMode;
  readonly bulletNotes: string;
  readonly prompterRawText: string;
  readonly prompterResult: ParsedReviewPromptResult | null;
}

export interface AiCriticDrawerProps {
  readonly open: boolean;
  readonly tab: CriticDrawerTab;
  readonly items: readonly CatalogItem[];
  readonly draft: CriticDraftState;
  readonly onChangeTab: (tab: CriticDrawerTab) => void;
  readonly onUpdateDraft: (updater: (prev: CriticDraftState) => CriticDraftState) => void;
  readonly onAddPickToWishlist: (pick: CultureRecommendationPick) => void;
  readonly onSavePromptToItem: (itemId: string, result: ParsedReviewPromptResult) => void;
  readonly onClose: () => void;
}

export function AiCriticDrawer({
  open,
  tab,
  items,
  draft,
  onChangeTab,
  onUpdateDraft,
  onAddPickToWishlist,
  onSavePromptToItem,
  onClose,
}: AiCriticDrawerProps) {
  const [recommendBusy, setRecommendBusy] = useState(false);
  const [recommendError, setRecommendError] = useState('');
  const recommendAbortRef = useRef<AbortController | null>(null);

  const [prompterBusy, setPrompterBusy] = useState(false);
  const [prompterError, setPrompterError] = useState('');
  const [savedToItem, setSavedToItem] = useState(false);
  const prompterAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    setSavedToItem(false);
  }, [draft.prompterItemId, draft.prompterMode]);

  if (!open) return null;

  const existingTitleSet = new Set(items.map((item) => item.title.trim().toLowerCase()));
  const selectedItem =
    items.find((item) => item.id === draft.prompterItemId) ??
    items.find((item) => item.status === 'complete' || item.status === 'progress') ??
    items[0] ??
    null;

  const topSignals = [...items]
    .filter((item) => item.rating10 !== null)
    .sort((a, b) => (b.rating10 ?? 0) - (a.rating10 ?? 0))
    .slice(0, 5);

  const handleRunRecommendations = async () => {
    recommendAbortRef.current?.abort();
    const controller = new AbortController();
    recommendAbortRef.current = controller;
    setRecommendBusy(true);
    setRecommendError('');

    onUpdateDraft((prev) => ({
      ...prev,
      recommendRawText: '',
      recommendResult: null,
    }));

    const outcome = await streamCultureRecommendations({
      items,
      targetCategory: draft.targetCategory,
      moodPrompt: draft.moodPrompt,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        onUpdateDraft((prev) => ({ ...prev, recommendRawText: accumulated }));
      },
    });

    if (recommendAbortRef.current === controller) {
      recommendAbortRef.current = null;
    }
    setRecommendBusy(false);

    if (outcome.status === 'connection-required') {
      // `<nimi-shell>` slides out contextual Nimi Center setup; stay clean and non-intrusive.
      return;
    }
    if (outcome.status === 'cancelled') {
      if (outcome.partialText) {
        onUpdateDraft((prev) => ({ ...prev, recommendRawText: outcome.partialText }));
      }
      return;
    }
    if (outcome.status === 'failed') {
      setRecommendError(outcome.message);
      return;
    }

    onUpdateDraft((prev) => ({
      ...prev,
      recommendRawText: outcome.result.rawText,
      recommendResult: outcome.result,
    }));
  };

  const handleStopRecommendations = () => {
    recommendAbortRef.current?.abort();
    recommendAbortRef.current = null;
    setRecommendBusy(false);
  };

  const handleRunPrompter = async () => {
    if (!selectedItem) return;
    prompterAbortRef.current?.abort();
    const controller = new AbortController();
    prompterAbortRef.current = controller;
    setPrompterBusy(true);
    setPrompterError('');
    setSavedToItem(false);

    onUpdateDraft((prev) => ({
      ...prev,
      prompterItemId: selectedItem.id,
      prompterRawText: '',
      prompterResult: null,
    }));

    const outcome = await streamReviewPrompter({
      item: selectedItem,
      mode: draft.prompterMode,
      bulletNotes: draft.bulletNotes,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        onUpdateDraft((prev) => ({ ...prev, prompterRawText: accumulated }));
      },
    });

    if (prompterAbortRef.current === controller) {
      prompterAbortRef.current = null;
    }
    setPrompterBusy(false);

    if (outcome.status === 'connection-required') {
      return;
    }
    if (outcome.status === 'cancelled') {
      if (outcome.partialText) {
        onUpdateDraft((prev) => ({ ...prev, prompterRawText: outcome.partialText }));
      }
      return;
    }
    if (outcome.status === 'failed') {
      setPrompterError(outcome.message);
      return;
    }

    onUpdateDraft((prev) => ({
      ...prev,
      prompterItemId: selectedItem.id,
      prompterRawText: outcome.result.rawText,
      prompterResult: outcome.result,
    }));
  };

  const handleStopPrompter = () => {
    prompterAbortRef.current?.abort();
    prompterAbortRef.current = null;
    setPrompterBusy(false);
  };

  const activeError = tab === 'recommend' ? recommendError : prompterError;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex justify-end"
      onClick={onClose}
    >
      <aside
        role="complementary"
        aria-label="AI Cultural Critic and Taste Curator"
        data-testid="neodb-ai-drawer"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg h-full bg-[#FAF6F0] border-l border-[#DFD4C3] shadow-2xl flex flex-col"
      >
        {/* Drawer Header */}
        <div className="px-5 py-4 bg-[#FFFDF9] border-b border-[#E5DDD0] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#FCECE6] text-[#C95D42] inline-flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-editorial text-lg font-bold text-[#083B66] leading-tight">
                AI Cultural Critic
              </h2>
              <p className="text-[11px] text-[#7A6D60]">
                Taste-grounded deep cuts & salon review prompter
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Cultural Critic"
            className="p-1.5 rounded-lg text-[#7A6D60] hover:text-[#083B66] hover:bg-[#F3ECE1] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dedicated slot pill — mounted ONLY inside this on-demand AI drawer */}
        <div className="px-5 py-2.5 bg-[#F3ECE1] border-b border-[#E5DDD0] flex items-center justify-between text-xs text-[#5E5247]">
          <span className="font-medium">Critic model</span>
          <nimi-model-pill slot-id={NEODB_CRITIC_SLOT_ID} />
        </div>

        {/* Drawer Mode Tabs */}
        <div
          className="grid grid-cols-2 gap-1.5 p-3 bg-[#FFFDF9] border-b border-[#E5DDD0]"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'recommend'}
            data-testid="neodb-ai-tab-recommend"
            onClick={() => onChangeTab('recommend')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'recommend'
                ? 'bg-[#083B66] text-white'
                : 'bg-[#F3ECE1] text-[#5B4F44] hover:bg-[#E9DFCE]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Taste-Grounded Picks</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'prompter'}
            data-testid="neodb-ai-tab-prompter"
            onClick={() => onChangeTab('prompter')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'prompter'
                ? 'bg-[#083B66] text-white'
                : 'bg-[#F3ECE1] text-[#5B4F44] hover:bg-[#E9DFCE]'
            }`}
          >
            <BookOpenText className="w-3.5 h-3.5" />
            <span>Review & Club Prompter</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeError && (
            <div
              role="alert"
              data-testid="neodb-ai-error"
              className="px-3.5 py-2.5 rounded-xl bg-[#FDF0EE] border border-[#E7B6AE] text-[#9B2C20] text-xs"
            >
              {activeError}
            </div>
          )}

          {tab === 'recommend' ? (
            <>
              <div className="rounded-2xl bg-white border border-[#E5DDD0] p-4 space-y-3.5">
                <div>
                  <p className="text-xs font-semibold text-[#083B66]">
                    Highest-Rated Taste Signals
                  </p>
                  <p className="text-[11px] text-[#75685A] mt-0.5">
                    Reads your top-rated Books, Movies, Music, Games & Podcasts to pitch 3
                    spoiler-free deep cuts.
                  </p>
                  {topSignals.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {topSignals.map((sig) => (
                        <span
                          key={sig.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FAF4EA] border border-[#E7DAC6] text-[11px] text-[#4C4137]"
                        >
                          <Star className="w-3 h-3 text-[#E8762C] fill-[#E8762C]" />
                          <span className="font-semibold tabular-nums">
                            {sig.rating10 ? (sig.rating10 / 2).toFixed(1) : ''}
                          </span>
                          <span className="truncate max-w-[130px]">{sig.title}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="neodb-ai-category"
                      className="block text-xs font-semibold text-[#4A4036] mb-1"
                    >
                      Cultural Domain
                    </label>
                    <select
                      id="neodb-ai-category"
                      value={draft.targetCategory}
                      onChange={(e) =>
                        onUpdateDraft((prev) => ({
                          ...prev,
                          targetCategory: e.target.value as CulturalCategory | 'all',
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg bg-[#FAF6F0] border border-[#DED4C4] text-xs text-[#2B2520] focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
                    >
                      <option value="all">Cross-Domain Mix (All 6)</option>
                      {CULTURAL_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {CATEGORY_META[cat].pluralLabel} ({CATEGORY_META[cat].zhLabel})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="neodb-ai-mood"
                      className="block text-xs font-semibold text-[#4A4036] mb-1"
                    >
                      Mood / Salon Theme
                    </label>
                    <input
                      id="neodb-ai-mood"
                      type="text"
                      value={draft.moodPrompt}
                      onChange={(e) =>
                        onUpdateDraft((prev) => ({ ...prev, moodPrompt: e.target.value }))
                      }
                      placeholder="e.g. Rainy jazz noir, architectural sci-fi..."
                      className="w-full px-2.5 py-2 rounded-lg bg-[#FAF6F0] border border-[#DED4C4] text-xs text-[#2B2520] placeholder-[#9B8F81] focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="neodb-ai-recommend-btn"
                    disabled={recommendBusy}
                    onClick={() => void handleRunRecommendations()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C95D42] hover:bg-[#B34D34] disabled:opacity-60 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {recommendBusy
                        ? 'Curating 3 deep cuts...'
                        : 'Curate 3 Deep-Cut Picks'}
                    </span>
                  </button>
                  {recommendBusy && (
                    <button
                      type="button"
                      onClick={handleStopRecommendations}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F3ECE1] hover:bg-[#E7DCCB] text-[#4A4036] text-xs font-medium cursor-pointer"
                    >
                      <Square className="w-3 h-3" />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              </div>

              {draft.recommendResult ? (
                <div className="space-y-3.5">
                  <div className="rounded-xl bg-[#FFFDF9] border border-[#E3D5C1] p-4 space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#C95D42]">
                      Critic’s Taste Note
                    </div>
                    <p className="font-editorial text-sm text-[#2A241E] leading-relaxed">
                      {draft.recommendResult.tasteNote}
                    </p>
                  </div>

                  {draft.recommendResult.picks.map((pick, idx) => {
                    const catMeta = CATEGORY_META[pick.category];
                    const alreadySaved = existingTitleSet.has(
                      pick.title.trim().toLowerCase(),
                    );
                    return (
                      <article
                        key={`${pick.title}-${idx}`}
                        data-testid="neodb-ai-pick-card"
                        className="rounded-2xl bg-white border border-[#E5DDD0] p-4 space-y-2.5 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="font-editorial text-base font-bold text-[#083B66]">
                              {pick.title}
                            </h3>
                            {pick.originalTitle && (
                              <p className="text-xs text-[#7D7062]">{pick.originalTitle}</p>
                            )}
                            <p className="text-xs text-[#6F6256] mt-0.5">
                              {[pick.creator, pick.year ? String(pick.year) : '']
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${catMeta.pillClass}`}
                          >
                            {catMeta.label} {catMeta.zhLabel}
                          </span>
                        </div>

                        {pick.pitch && (
                          <p className="text-xs text-[#38312A] leading-relaxed">
                            {pick.pitch}
                          </p>
                        )}

                        {pick.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {pick.tags.map((t) => (
                              <span
                                key={t}
                                className="text-[10px] px-2 py-0.5 rounded-full bg-[#F3ECE1] text-[#5F5448]"
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="pt-1">
                          <button
                            type="button"
                            data-testid="neodb-ai-add-wishlist-btn"
                            data-pick-index={idx}
                            disabled={alreadySaved}
                            onClick={() => onAddPickToWishlist(pick)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                              alreadySaved
                                ? 'bg-[#EAF2E6] border border-[#C4D8B9] text-[#3B592B] cursor-default'
                                : 'bg-[#083B66] hover:bg-[#0B4D85] text-white cursor-pointer'
                            }`}
                          >
                            {alreadySaved ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>On Your Shelf</span>
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="w-3.5 h-3.5" />
                                <span>Add Pick to Wishlist</span>
                              </>
                            )}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : draft.recommendRawText ? (
                <div className="rounded-xl bg-white border border-[#E5DDD0] p-4 text-xs text-[#3B332B] whitespace-pre-wrap leading-relaxed">
                  {draft.recommendRawText}
                </div>
              ) : null}
            </>
          ) : (
            <>
              <div className="rounded-2xl bg-white border border-[#E5DDD0] p-4 space-y-3.5">
                <div className="flex items-start gap-2.5">
                  <MessageSquareHeart className="w-4 h-4 text-[#C95D42] shrink-0 mt-0.5" />
                  <p className="text-xs text-[#5E5247] leading-relaxed">
                    Turn rough bullet impressions into a polished NeoDB editorial review or
                    spoiler-conscious book/film club discussion questions.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="neodb-prompter-item"
                    className="block text-xs font-semibold text-[#4A4036] mb-1"
                  >
                    Catalog Work
                  </label>
                  <select
                    id="neodb-prompter-item"
                    value={selectedItem?.id ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const found = items.find((i) => i.id === nextId);
                      onUpdateDraft((prev) => ({
                        ...prev,
                        prompterItemId: nextId,
                        bulletNotes: prev.bulletNotes || found?.briefComment || '',
                      }));
                    }}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#FAF6F0] border border-[#DED4C4] text-xs text-[#2B2520] focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
                  >
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                        {item.originalTitle ? ` (${item.originalTitle})` : ''} ·{' '}
                        {CATEGORY_META[item.category].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDraft((prev) => ({ ...prev, prompterMode: 'review' }))
                    }
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      draft.prompterMode === 'review'
                        ? 'bg-[#C95D42] border-[#C95D42] text-white'
                        : 'bg-[#FAF6F0] border-[#DED4C4] text-[#4E443A]'
                    }`}
                  >
                    Polish NeoDB Review
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDraft((prev) => ({ ...prev, prompterMode: 'discussion' }))
                    }
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      draft.prompterMode === 'discussion'
                        ? 'bg-[#C95D42] border-[#C95D42] text-white'
                        : 'bg-[#FAF6F0] border-[#DED4C4] text-[#4E443A]'
                    }`}
                  >
                    Club Discussion Prompts
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="neodb-prompter-bullets"
                    className="block text-xs font-semibold text-[#4A4036] mb-1"
                  >
                    Rough Bullet Impressions
                  </label>
                  <textarea
                    id="neodb-prompter-bullets"
                    rows={4}
                    value={draft.bulletNotes}
                    onChange={(e) =>
                      onUpdateDraft((prev) => ({ ...prev, bulletNotes: e.target.value }))
                    }
                    placeholder={'- loved the restrained framing and color palette\n- reminded me of Edward Yang\n- unforgettable ending in Angkor Wat'}
                    className="w-full px-3 py-2 rounded-lg bg-[#FAF6F0] border border-[#DED4C4] text-xs text-[#2B2520] placeholder-[#9B8F81] focus:outline-none focus:ring-2 focus:ring-[#083B66]/25"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="neodb-ai-prompter-btn"
                    disabled={prompterBusy || !selectedItem}
                    onClick={() => void handleRunPrompter()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#083B66] hover:bg-[#0B4D85] disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {prompterBusy
                        ? 'Drafting...'
                        : draft.prompterMode === 'review'
                          ? 'Craft Editorial Review'
                          : 'Generate Discussion Prompts'}
                    </span>
                  </button>
                  {prompterBusy && (
                    <button
                      type="button"
                      onClick={handleStopPrompter}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F3ECE1] text-[#4A4036] text-xs font-medium cursor-pointer"
                    >
                      <Square className="w-3 h-3" />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              </div>

              {draft.prompterResult ? (
                <div
                  data-testid="neodb-ai-prompter-result"
                  className="rounded-2xl bg-white border border-[#E5DDD0] p-4 space-y-3"
                >
                  <h3 className="font-editorial text-base font-bold text-[#083B66]">
                    {draft.prompterResult.headline}
                  </h3>
                  <div className="font-editorial text-sm text-[#2B2520] whitespace-pre-wrap leading-relaxed">
                    {draft.prompterResult.body}
                  </div>
                  {draft.prompterResult.questions.length > 0 && (
                    <ol className="list-decimal pl-5 space-y-1.5 text-xs text-[#3C342D] pt-2 border-t border-[#EFE8DC]">
                      {draft.prompterResult.questions.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ol>
                  )}
                  {selectedItem && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onSavePromptToItem(selectedItem.id, draft.prompterResult!);
                          setSavedToItem(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EAF2E6] hover:bg-[#DCEBD4] border border-[#C4D8B9] text-[#2F4A20] text-xs font-semibold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {savedToItem
                            ? 'Saved to Reading Notes'
                            : 'Save to Entry Review & Notes'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ) : draft.prompterRawText ? (
                <div className="rounded-xl bg-white border border-[#E5DDD0] p-4 text-xs text-[#3B332B] whitespace-pre-wrap leading-relaxed">
                  {draft.prompterRawText}
                </div>
              ) : null}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
