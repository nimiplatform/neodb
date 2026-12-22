import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import {
  getItemBrief,
  getItemCreators,
  getItemTitle,
  getItemYear,
  type NeoDbCatalogItem,
  type NeoDbCategory,
  type NeoDbShelfMark,
  type NeoDbShelfType,
} from '@/api/neodb-client';
import {
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const CRITIC_COPILOT_SLOT_ID = 'critic';
export const CRITIC_MAX_TOKENS = 1024;

export type CriticMode = 'taste' | 'picks' | 'review';

export interface CriticShelfRecord {
  readonly uuid: string;
  readonly title: string;
  readonly category: string;
  readonly shelfType: NeoDbShelfType;
  readonly ratingGrade: number | null;
  readonly year: number | null;
  readonly creators: readonly string[];
  readonly tags: readonly string[];
  readonly commentSnippet: string | null;
  readonly briefSnippet: string | null;
}

export interface CriticContextSummary {
  readonly totalMarksCount: number;
  readonly activeShelfType: NeoDbShelfType;
  readonly activeCategory: NeoDbCategory | null;
  readonly focusItem: CriticShelfRecord | null;
  readonly shelfItems: readonly CriticShelfRecord[];
}

export interface SuggestedCatalogSearch {
  readonly label: string;
  readonly query: string;
  readonly category?: NeoDbCategory;
}

export type CultureCriticOutcome =
  | {
      readonly status: 'completed';
      readonly text: string;
      readonly context: CriticContextSummary;
      readonly suggestedSearches: readonly SuggestedCatalogSearch[];
    }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly partialText: string;
    };

export const DEFAULT_CRITIC_PROMPTS: Readonly<Record<CriticMode, string>> = {
  taste:
    'Synthesize my cultural taste profile across my loaded NeoDB shelf—themes, creators, rating tendencies, and cross-media affinities.',
  picks:
    'Recommend what I should read, watch, listen to, or play next from my live NeoDB wishlist and in-progress shelf, grounded in my highest-rated completed marks.',
  review:
    'Draft a thoughtful, spoiler-respectful NeoDB review comment for the selected work based on my impressions (draft only—do not post).',
};

const VALID_SUGGESTION_CATEGORIES = new Set<string>([
  'book',
  'movie',
  'tv',
  'music',
  'game',
  'podcast',
]);

function mapMarkToRecord(mark: NeoDbShelfMark): CriticShelfRecord {
  return {
    uuid: mark.item.uuid,
    title: getItemTitle(mark.item),
    category: mark.item.category || 'other',
    shelfType: mark.shelf_type,
    ratingGrade: mark.rating_grade,
    year: getItemYear(mark.item),
    creators: getItemCreators(mark.item).slice(0, 4),
    tags: mark.tags.slice(0, 8),
    commentSnippet: mark.comment_text?.trim().slice(0, 220) || null,
    briefSnippet: getItemBrief(mark.item).slice(0, 200) || null,
  };
}

function mapFocusItemToRecord(
  item: NeoDbCatalogItem,
  mark?: NeoDbShelfMark | null,
): CriticShelfRecord {
  return {
    uuid: item.uuid,
    title: getItemTitle(item),
    category: item.category || 'other',
    shelfType: mark?.shelf_type ?? 'complete',
    ratingGrade: mark?.rating_grade ?? null,
    year: getItemYear(item),
    creators: getItemCreators(item).slice(0, 5),
    tags: mark?.tags.slice(0, 8) ?? [],
    commentSnippet: mark?.comment_text?.trim().slice(0, 260) || null,
    briefSnippet: getItemBrief(item).slice(0, 280) || null,
  };
}

export function buildCriticContext(options: {
  readonly shelfMarks: readonly NeoDbShelfMark[];
  readonly activeShelfType: NeoDbShelfType;
  readonly activeCategory?: NeoDbCategory | null;
  readonly focusItem?: NeoDbCatalogItem | null;
  readonly focusMark?: NeoDbShelfMark | null;
  readonly maxItems?: number;
}): CriticContextSummary {
  const maxItems = options.maxItems ?? 30;
  const deduped = new Map<string, NeoDbShelfMark>();
  for (const mark of options.shelfMarks) {
    if (!mark?.item?.uuid) continue;
    if (!deduped.has(mark.item.uuid)) {
      deduped.set(mark.item.uuid, mark);
    }
  }

  const orderedMarks = [...deduped.values()].sort((a, b) => {
    const scoreA = a.rating_grade ?? -1;
    const scoreB = b.rating_grade ?? -1;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return (b.created_time || '').localeCompare(a.created_time || '');
  });

  const shelfItems = orderedMarks.slice(0, maxItems).map(mapMarkToRecord);
  const focusItem = options.focusItem
    ? mapFocusItemToRecord(options.focusItem, options.focusMark)
    : options.focusMark
      ? mapMarkToRecord(options.focusMark)
      : null;

  return {
    totalMarksCount: deduped.size,
    activeShelfType: options.activeShelfType,
    activeCategory: options.activeCategory ?? null,
    focusItem,
    shelfItems,
  };
}

function formatRecordLine(rec: CriticShelfRecord): string {
  const metaParts = [
    rec.category,
    rec.year ? String(rec.year) : null,
    rec.creators.length > 0 ? `by ${rec.creators.join(', ')}` : null,
    `shelf:${rec.shelfType}`,
    rec.ratingGrade !== null ? `rating:${rec.ratingGrade}/10` : 'unrated',
  ].filter(Boolean);
  const tagPart = rec.tags.length > 0 ? ` | tags:${rec.tags.join(', ')}` : '';
  const commentPart = rec.commentSnippet ? ` | note:"${rec.commentSnippet}"` : '';
  return `- ${rec.title} (${metaParts.join(' · ')})${tagPart}${commentPart}`;
}

export function buildCriticMessages(options: {
  readonly mode: CriticMode;
  readonly context: CriticContextSummary;
  readonly userPrompt?: string;
}): readonly NimiLocalAppTextMessage[] {
  const prompt =
    options.userPrompt?.trim().slice(0, 600) || DEFAULT_CRITIC_PROMPTS[options.mode];

  const shelfLines = options.context.shelfItems.map(formatRecordLine).join('\n');

  const modeInstructions: Record<CriticMode, string> = {
    taste: [
      'Mode: Taste Profile Synthesis.',
      'Analyze only the real NeoDB shelf works supplied below: identify recurring themes, favorite genres/creators, rating calibration, and notable cross-media bridges.',
      'Never fabricate shelf history or claim the user read/watched works not listed below.',
    ].join('\n'),
    picks: [
      'Mode: Next-to-Read / Watch / Play Picks.',
      'Prioritize ranking concrete items already on the user’s real wishlist or in-progress shelf against their highest-rated completed marks, explaining why each fits their taste.',
      'Optionally suggest 1-3 follow-up titles to search on their live NeoDB catalog, and if you do, end with ONE compact JSON block wrapped in ```json ... ```:',
      '{"suggestedQueries":[{"label":"Short display label","query":"Exact title or creator to search","category":"book|movie|tv|music|game|podcast"}]}',
    ].join('\n'),
    review: [
      'Mode: Draft Review Assistance (Draft Only — Never Auto-Posted).',
      'Draft a crisp, engaging NeoDB short review (2-5 sentences, spoiler-free unless the user asked otherwise) for the focused work using only the metadata and user notes supplied.',
      'Do NOT include boilerplate prefixes like "Here is your review:"; output clean review prose ready for the user to inspect, edit, and manually save in NeoDB.',
    ].join('\n'),
  };

  const systemText = [
    'You are NeoDB Culture Critic Copilot.',
    'Ground every observation strictly in the live NeoDB shelf items and metadata provided below.',
    'Never invent ratings, shelf states, or personal history that was not supplied.',
    'Never automatically mutate the user’s collections or publish ratings/reviews; all outputs are read-only suggestions or drafts requiring explicit user review and action.',
    modeInstructions[options.mode],
  ].join('\n');

  const userParts: string[] = [
    `Request: ${prompt}`,
    `Active Shelf View: ${options.context.activeShelfType}${options.context.activeCategory ? ` · category:${options.context.activeCategory}` : ''}`,
  ];

  if (options.context.focusItem) {
    userParts.push(
      'Focused Work:',
      formatRecordLine(options.context.focusItem),
      ...(options.context.focusItem.briefSnippet
        ? [`Synopsis: ${options.context.focusItem.briefSnippet}`]
        : []),
    );
  }

  userParts.push(
    `Loaded Live NeoDB Shelf Marks (${options.context.shelfItems.length} of ${options.context.totalMarksCount}):`,
    shelfLines || '(No shelf items currently loaded)',
  );

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: userParts.join('\n') },
  ];
}

export function parseSuggestedCatalogQueries(text: string): readonly SuggestedCatalogSearch[] {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(text);
  const candidate = fenced?.[1]?.trim();
  if (!candidate) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return [];
  }
  const rawList = (parsed as { suggestedQueries?: unknown }).suggestedQueries;
  if (!Array.isArray(rawList)) {
    return [];
  }

  const results: SuggestedCatalogSearch[] = [];
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const query = typeof obj.query === 'string' ? obj.query.trim().slice(0, 120) : '';
    if (!query) continue;
    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 80)
        : query;
    const rawCat = typeof obj.category === 'string' ? obj.category.trim().toLowerCase() : '';
    const category = VALID_SUGGESTION_CATEGORIES.has(rawCat)
      ? (rawCat as NeoDbCategory)
      : undefined;
    results.push({ label, query, ...(category ? { category } : {}) });
    if (results.length >= 4) break;
  }
  return results;
}

export async function runCultureCritic(options: {
  readonly mode: CriticMode;
  readonly shelfMarks: readonly NeoDbShelfMark[];
  readonly activeShelfType: NeoDbShelfType;
  readonly activeCategory?: NeoDbCategory | null;
  readonly focusItem?: NeoDbCatalogItem | null;
  readonly focusMark?: NeoDbShelfMark | null;
  readonly userPrompt?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<CultureCriticOutcome> {
  const context = buildCriticContext({
    shelfMarks: options.shelfMarks,
    activeShelfType: options.activeShelfType,
    activeCategory: options.activeCategory,
    focusItem: options.focusItem,
    focusMark: options.focusMark,
  });
  const messages = buildCriticMessages({
    mode: options.mode,
    context,
    userPrompt: options.userPrompt,
  });

  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'Culture Critic Copilot',
    action: 'ai',
    slotId: CRITIC_COPILOT_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  let accumulated = '';
  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: CRITIC_COPILOT_SLOT_ID },
      messages: [...messages],
      maxTokens: CRITIC_MAX_TOKENS,
      temperature: 0.4,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || options.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'Culture Critic generation failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        const trimmed = accumulated.trim();
        if (!trimmed) {
          return {
            status: 'failed',
            message: 'Model returned an empty response. Verify the critic slot model and try again.',
            partialText: '',
          };
        }
        return {
          status: 'completed',
          text: trimmed,
          context,
          suggestedSearches: parseSuggestedCatalogQueries(trimmed),
        };
      }
    }

    if (cancelled) {
      return { status: 'cancelled', partialText: accumulated };
    }

    const trimmed = accumulated.trim();
    if (!trimmed) {
      return {
        status: 'failed',
        message: 'Model finished without returning text.',
        partialText: '',
      };
    }

    return {
      status: 'completed',
      text: trimmed,
      context,
      suggestedSearches: parseSuggestedCatalogQueries(trimmed),
    };
  } catch (cause) {
    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    return {
      status: 'failed',
      message: cause instanceof Error ? cause.message : String(cause),
      partialText: accumulated,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal.removeEventListener('abort', triggerCancel);
  }
}
