import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  FilePenLine,
  Loader2,
  PenLine,
  Search,
  Sparkles,
  Square,
  UserCheck,
  X,
} from 'lucide-react';
import {
  getCategoryLabel,
  getItemTitle,
  type NeoDbCatalogItem,
  type NeoDbCategory,
  type NeoDbShelfMark,
  type NeoDbShelfType,
} from '@/api/neodb-client';
import {
  DEFAULT_CRITIC_PROMPTS,
  runCultureCritic,
  type CriticMode,
  type SuggestedCatalogSearch,
} from '@/nimi/critic-copilot';

interface CultureCriticDrawerProps {
  readonly open: boolean;
  readonly initialMode?: CriticMode;
  readonly onClose: () => void;
  readonly shelfMarks: readonly NeoDbShelfMark[];
  readonly activeShelfType: NeoDbShelfType;
  readonly activeCategory: NeoDbCategory | null;
  readonly focusItem: NeoDbCatalogItem | null;
  readonly focusMark: NeoDbShelfMark | null;
  readonly onCopyDraftToMarkEditor?: (
    draftText: string,
    targetItem: NeoDbCatalogItem,
    targetMark: NeoDbShelfMark | null,
  ) => void;
  readonly onRunSuggestedSearch?: (suggestion: SuggestedCatalogSearch) => void;
}

const MODE_TABS: readonly {
  readonly id: CriticMode;
  readonly label: string;
  readonly icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'taste', label: 'Taste Profile', icon: UserCheck },
  { id: 'picks', label: 'Next Picks', icon: Compass },
  { id: 'review', label: 'Draft Review', icon: PenLine },
];

export const CultureCriticDrawer: React.FC<CultureCriticDrawerProps> = ({
  open,
  initialMode,
  onClose,
  shelfMarks,
  activeShelfType,
  activeCategory,
  focusItem,
  focusMark,
  onCopyDraftToMarkEditor,
  onRunSuggestedSearch,
}) => {
  const [mode, setMode] = useState<CriticMode>(initialMode ?? 'taste');
  const [selectedUuid, setSelectedUuid] = useState<string>('');
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestedSearches, setSuggestedSearches] = useState<readonly SuggestedCatalogSearch[]>([]);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && initialMode) {
      setMode(initialMode);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (focusItem?.uuid) {
      setSelectedUuid(focusItem.uuid);
    } else if (!selectedUuid && shelfMarks.length > 0) {
      setSelectedUuid(shelfMarks[0].item.uuid);
    }
  }, [focusItem, shelfMarks, selectedUuid]);

  const effectiveMark =
    focusItem && selectedUuid === focusItem.uuid
      ? focusMark
      : (shelfMarks.find((m) => m.item.uuid === selectedUuid) ?? focusMark ?? null);
  const effectiveFocusItem =
    focusItem && selectedUuid === focusItem.uuid
      ? focusItem
      : (effectiveMark?.item ?? focusItem ?? null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (outputRef.current && running) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [output, running]);

  if (!open) {
    return null;
  }

  const hasContext = shelfMarks.length > 0 || focusItem !== null;

  const handleGenerate = async () => {
    if (running || !hasContext) return;
    setError(null);
    setOutput('');
    setSuggestedSearches([]);
    setCopied(false);

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);

    try {
      const outcome = await runCultureCritic({
        mode,
        shelfMarks,
        activeShelfType,
        activeCategory,
        focusItem: effectiveFocusItem,
        focusMark: effectiveMark,
        userPrompt: prompt,
        signal: controller.signal,
        onDelta: (_delta, accumulated) => {
          setOutput(accumulated);
        },
      });

      if (outcome.status === 'completed') {
        setOutput(outcome.text);
        setSuggestedSearches(outcome.suggestedSearches);
      } else if (outcome.status === 'failed') {
        setError(outcome.message);
      } else if (outcome.status === 'cancelled' && outcome.partialText) {
        setOutput(outcome.partialText);
      }
      // On 'connection-required', sibling <nimi-shell> displays contextual Nimi Center guidance.
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setRunning(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleCopy = async () => {
    if (!output.trim()) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard write unavailable.
    }
  };

  const cleanDraftForEditor = (rawText: string): string =>
    rawText.replace(/```(?:json)?[\s\S]*?```/gu, '').trim();

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      style={{ backgroundColor: 'rgba(10, 14, 22, 0.45)' }}
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-label="Culture Critic Copilot"
        className="w-full max-w-md h-full flex flex-col p-5 shadow-2xl overflow-y-auto nd-scrollbar"
        style={{
          backgroundColor: 'var(--nd-surface)',
          borderLeft: '1px solid var(--nd-border)',
          color: 'var(--nd-text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5" style={{ color: 'var(--nd-accent)' }} />
            <div>
              <h2 className="text-base font-semibold m-0">Culture Critic Copilot</h2>
              <p className="text-xs m-0" style={{ color: 'var(--nd-text-subtle)' }}>
                Grounded in your live NeoDB shelf · Alt+N
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Culture Critic Copilot"
            className="p-1.5 rounded-lg cursor-pointer border-0 bg-transparent"
            style={{ color: 'var(--nd-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className="px-3 py-2 rounded-lg text-xs mb-4 leading-relaxed"
          style={{
            backgroundColor: 'var(--nd-surface-muted)',
            color: 'var(--nd-text-muted)',
            border: '1px solid var(--nd-border)',
          }}
        >
          Grounded on <strong>{Math.min(shelfMarks.length, 30)}</strong> live NeoDB shelf mark
          {shelfMarks.length === 1 ? '' : 's'}
          {effectiveFocusItem ? (
            <>
              {' '}
              · Focused on <strong>“{getItemTitle(effectiveFocusItem)}”</strong> (
              {getCategoryLabel(effectiveFocusItem.category)})
            </>
          ) : null}
          . AI drafts are never auto-posted to NeoDB.
        </div>

        <div className="grid grid-cols-3 gap-1.5 mb-3">
          {MODE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                disabled={running}
                className="flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'var(--nd-accent-soft)' : 'var(--nd-surface-muted)',
                  color: active ? 'var(--nd-accent)' : 'var(--nd-text-muted)',
                  border: active
                    ? '1px solid var(--nd-accent-border)'
                    : '1px solid var(--nd-border)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {mode === 'review' && (shelfMarks.length > 0 || focusItem) && (
          <div className="mb-3">
            <label
              htmlFor="critic-review-item"
              className="block text-xs font-medium mb-1"
              style={{ color: 'var(--nd-text-muted)' }}
            >
              Target Work for Review Draft
            </label>
            <select
              id="critic-review-item"
              value={effectiveFocusItem?.uuid ?? ''}
              onChange={(e) => setSelectedUuid(e.target.value)}
              disabled={running}
              className="nd-input w-full px-3 py-2 text-xs"
            >
              {focusItem && !shelfMarks.some((m) => m.item.uuid === focusItem.uuid) && (
                <option value={focusItem.uuid}>
                  {getItemTitle(focusItem)} ({getCategoryLabel(focusItem.category)})
                </option>
              )}
              {shelfMarks.map((mark) => (
                <option key={mark.item.uuid} value={mark.item.uuid}>
                  {getItemTitle(mark.item)} ({getCategoryLabel(mark.item.category)})
                </option>
              ))}
            </select>
          </div>
        )}

        <label
          htmlFor="critic-prompt-input"
          className="text-xs font-medium mb-1.5"
          style={{ color: 'var(--nd-text-muted)' }}
        >
          Notes or request (optional — leave blank for default{' '}
          {MODE_TABS.find((t) => t.id === mode)?.label})
        </label>
        <textarea
          id="critic-prompt-input"
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={DEFAULT_CRITIC_PROMPTS[mode]}
          disabled={running}
          className="nd-input w-full p-3 text-sm resize-none mb-3"
        />

        <div className="flex items-center gap-2 mb-4">
          {!running ? (
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!hasContext}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white cursor-pointer border-0 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: 'var(--nd-accent)' }}
            >
              <Sparkles className="w-4 h-4" />
              Run Culture Critic
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCancel}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--nd-coral-soft)',
                color: 'var(--nd-coral)',
                border: '1px solid color-mix(in srgb, var(--nd-coral) 35%, transparent)',
              }}
            >
              <Square className="w-3.5 h-3.5" />
              Stop Generation
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 p-3 rounded-lg text-xs"
            style={{
              backgroundColor: 'var(--nd-coral-soft)',
              color: 'var(--nd-coral)',
              border: '1px solid color-mix(in srgb, var(--nd-coral) 35%, transparent)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-medium" style={{ color: 'var(--nd-text-muted)' }}>
            {running ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Streaming critic response…
              </span>
            ) : (
              'Critic Output (AI-generated text)'
            )}
          </span>
          {output.trim() && !running && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded cursor-pointer bg-transparent"
              style={{
                color: 'var(--nd-text-muted)',
                border: '1px solid var(--nd-border)',
              }}
            >
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>

        <div
          ref={outputRef}
          className="rounded-lg p-3.5 text-sm leading-relaxed whitespace-pre-wrap nd-scrollbar"
          style={{
            flexShrink: 0,
            maxHeight: '280px',
            overflowY: 'auto',
            backgroundColor: 'var(--nd-surface-muted)',
            border: '1px solid var(--nd-border)',
            color: output ? 'var(--nd-text)' : 'var(--nd-text-subtle)',
            minHeight: '140px',
          }}
        >
          {output ||
            (!hasContext
              ? 'Load items from your connected NeoDB shelf or open an item detail modal first, then invoke Culture Critic.'
              : 'Click "Run Culture Critic" for a grounded taste profile, next-pick ranking from your real wishlist, or a review draft.')}
        </div>

        {mode === 'review' &&
          output.trim() &&
          !running &&
          effectiveFocusItem &&
          onCopyDraftToMarkEditor && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => {
                  onCopyDraftToMarkEditor(
                    cleanDraftForEditor(output),
                    effectiveFocusItem,
                    effectiveMark,
                  );
                  onClose();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--nd-sage-soft)',
                  color: 'var(--nd-sage)',
                  border: '1px solid color-mix(in srgb, var(--nd-sage) 35%, transparent)',
                }}
              >
                <FilePenLine className="w-3.5 h-3.5" />
                Copy Draft into Mark Editor (Review Before Saving)
              </button>
            </div>
          )}

        {suggestedSearches.length > 0 && !running && onRunSuggestedSearch && (
          <div className="mt-3 space-y-2">
            <div className="text-xs font-medium" style={{ color: 'var(--nd-text-muted)' }}>
              Search Live NeoDB Catalog
            </div>
            {suggestedSearches.map((suggestion) => (
              <div
                key={`${suggestion.query}-${suggestion.category ?? 'all'}`}
                className="p-2.5 rounded-lg flex items-center justify-between gap-2"
                style={{
                  backgroundColor: 'var(--nd-accent-soft)',
                  border: '1px solid var(--nd-accent-border)',
                }}
              >
                <div className="min-w-0">
                  <div
                    className="text-xs font-semibold truncate"
                    style={{ color: 'var(--nd-accent)' }}
                  >
                    {suggestion.label}
                  </div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--nd-text-muted)' }}>
                    Query: “{suggestion.query}”
                    {suggestion.category ? ` · ${getCategoryLabel(suggestion.category)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onRunSuggestedSearch(suggestion);
                    onClose();
                  }}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-white cursor-pointer border-0"
                  style={{ backgroundColor: 'var(--nd-accent)' }}
                >
                  <Search className="w-3 h-3" />
                  Search
                </button>
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
};
