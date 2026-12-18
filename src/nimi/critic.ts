import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import { CATEGORY_META, formatRatingScaleLabel } from '../neodb/config';
import { normalizeCulturalCategory } from '../neodb/portability';
import type { CatalogItem, CulturalCategory } from '../neodb/types';
import {
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  type NimiRequireRuntimeBlockedResult,
} from './runtime';

export const NEODB_CRITIC_SLOT_ID = 'culture_critic' as const;

export interface CultureRecommendationPick {
  readonly title: string;
  readonly originalTitle: string;
  readonly category: CulturalCategory;
  readonly year: number | null;
  readonly creator: string;
  readonly tags: readonly string[];
  readonly pitch: string;
}

export interface ParsedCultureRecommendations {
  readonly tasteNote: string;
  readonly picks: readonly CultureRecommendationPick[];
  readonly rawText: string;
}

export type CultureRecommendationsOutcome =
  | { readonly status: 'completed'; readonly result: ParsedCultureRecommendations }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

export type ReviewPrompterMode = 'review' | 'discussion';

export interface ParsedReviewPromptResult {
  readonly mode: ReviewPrompterMode;
  readonly headline: string;
  readonly body: string;
  readonly questions: readonly string[];
  readonly rawText: string;
}

export type ReviewPrompterOutcome =
  | { readonly status: 'completed'; readonly result: ParsedReviewPromptResult }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

type RawStreamOutcome =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

async function runCriticTextStream(input: {
  readonly feature: string;
  readonly messages: NimiLocalAppTextMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<RawStreamOutcome> {
  const guard = await guardNimiRuntime({
    feature: input.feature,
    action: 'ai',
    slotId: NEODB_CRITIC_SLOT_ID,
  });
  if (!guard.ok) {
    return { status: 'connection-required', blocked: guard };
  }

  const scope = guard.scope;
  if (scope.signal.aborted || input.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let streamCancel: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void streamCancel?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  const onCallerAbort = () => triggerCancel();
  const onScopeAbort = () => triggerCancel();
  input.signal?.addEventListener('abort', onCallerAbort, { once: true });
  scope.signal.addEventListener('abort', onScopeAbort, { once: true });

  let accumulated = '';
  let sawTerminal = false;

  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: NEODB_CRITIC_SLOT_ID },
      messages: input.messages,
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {}),
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    streamCancel = () => stream.cancel();

    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || input.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta') {
        accumulated += event.text;
        input.onDelta?.(event.text, accumulated);
      } else if (event.type === 'completed') {
        sawTerminal = true;
        return { status: 'completed', text: accumulated };
      } else if (event.type === 'failed') {
        sawTerminal = true;
        const message = event.actionHint
          ? `${event.reasonCode}: ${event.actionHint}`
          : `AI Cultural Critic failed (${event.reasonCode})`;
        return { status: 'failed', message, partialText: accumulated };
      }
    }

    if (!sawTerminal) {
      if (cancelled) {
        return { status: 'cancelled', partialText: accumulated };
      }
      if (accumulated.trim().length > 0) {
        return { status: 'completed', text: accumulated };
      }
      return {
        status: 'failed',
        message: 'Stream ended before returning text.',
        partialText: accumulated,
      };
    }

    return { status: 'completed', text: accumulated };
  } catch (error) {
    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    if (isNimiConnectionRequiredResult(error)) {
      return { status: 'connection-required', blocked: error };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    input.signal?.removeEventListener('abort', onCallerAbort);
    scope.signal.removeEventListener('abort', onScopeAbort);
  }
}

function cleanText(value: string): string {
  return value
    .replace(/^\*\*|\*\*$/g, '')
    .replace(/^["“]|["”]$/g, '')
    .trim();
}

function parseOptionalYear(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const y = Math.trunc(raw);
    return y >= 1400 && y <= 2100 ? y : null;
  }
  if (typeof raw === 'string') {
    const m = raw.match(/\d{4}/);
    if (m) {
      const y = Number.parseInt(m[0], 10);
      if (y >= 1400 && y <= 2100) return y;
    }
  }
  return null;
}

function extractBalancedJson(text: string): string | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }

  const startObj = text.indexOf('{');
  const startArr = text.indexOf('[');
  let start = -1;
  let openCh = '{';
  let closeCh = '}';

  if (startObj !== -1 && (startArr === -1 || startObj < startArr)) {
    start = startObj;
    openCh = '{';
    closeCh = '}';
  } else if (startArr !== -1) {
    start = startArr;
    openCh = '[';
    closeCh = ']';
  }
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escapeNext = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === openCh) depth += 1;
      else if (ch === closeCh) {
        depth -= 1;
        if (depth === 0) {
          return text.slice(start, i + 1);
        }
      }
    }
  }
  return null;
}

function normalizePickList(
  rawList: readonly unknown[],
  fallbackCategory: CulturalCategory,
): CultureRecommendationPick[] {
  const seen = new Set<string>();
  const picks: CultureRecommendationPick[] = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? cleanText(obj.title) : '';
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const rawCat = obj.category ?? obj.type ?? obj.mediaType ?? obj.domain;
    const rawTags = obj.tags ?? obj.genres;
    const tags = Array.isArray(rawTags)
      ? rawTags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().replace(/^#/, ''))
          .slice(0, 4)
      : typeof rawTags === 'string'
        ? rawTags
            .split(/[,/]+/)
            .map((t) => t.trim().replace(/^#/, ''))
            .filter(Boolean)
            .slice(0, 4)
        : [];

    const rawPitch = obj.pitch ?? obj.reason ?? obj.why ?? obj.description;
    const rawCreator = obj.creator ?? obj.author ?? obj.director ?? obj.artist ?? obj.studio;

    picks.push({
      title,
      originalTitle:
        typeof obj.originalTitle === 'string'
          ? cleanText(obj.originalTitle)
          : typeof obj.original_title === 'string'
            ? cleanText(obj.original_title)
            : '',
      category: normalizeCulturalCategory(rawCat, fallbackCategory),
      year: parseOptionalYear(obj.year),
      creator: typeof rawCreator === 'string' ? cleanText(rawCreator) : '',
      tags,
      pitch: typeof rawPitch === 'string' ? cleanText(rawPitch) : '',
    });

    if (picks.length >= 3) break;
  }

  return picks;
}

/**
 * Parses NeoDB AI Cultural Critic recommendations from raw JSON, fenced JSON,
 * prose-embedded JSON, or structured markdown fallback.
 */
export function parseRecommendationJson(
  rawText: string,
  fallbackCategory: CulturalCategory = 'book',
): ParsedCultureRecommendations {
  const trimmed = rawText.trim();
  const jsonCandidate = extractBalancedJson(trimmed);

  if (jsonCandidate) {
    try {
      const parsed = JSON.parse(jsonCandidate) as unknown;
      if (Array.isArray(parsed)) {
        const picks = normalizePickList(parsed, fallbackCategory);
        if (picks.length > 0) {
          return {
            tasteNote: 'Three tailored deep cuts curated from your highest-rated works.',
            picks,
            rawText: trimmed,
          };
        }
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const rawPicks = Array.isArray(obj.picks)
          ? obj.picks
          : Array.isArray(obj.recommendations)
            ? obj.recommendations
            : Array.isArray(obj.items)
              ? obj.items
              : [];
        const picks = normalizePickList(rawPicks, fallbackCategory);
        const noteCandidate = obj.tasteNote ?? obj.taste_note ?? obj.summary ?? obj.profile;
        const tasteNote =
          typeof noteCandidate === 'string' && noteCandidate.trim()
            ? cleanText(noteCandidate)
            : 'Three tailored deep cuts curated from your highest-rated works.';
        if (picks.length > 0 || typeof noteCandidate === 'string') {
          return {
            tasteNote,
            picks,
            rawText: trimmed,
          };
        }
      }
    } catch {
      // Fall through to structured text fallback.
    }
  }

  // Fallback for numbered / bulleted recommendations
  const picks: CultureRecommendationPick[] = [];
  const seen = new Set<string>();
  for (const line of trimmed.split(/\r?\n/)) {
    const m = line.match(
      /^(?:[-*]|\d+\.)\s+\*{0,2}([^(\[\-—:]+?)\*{0,2}(?:\s*\((\d{4})\))?(?:\s*\[([^\]]+)\])?\s*(?:—|-|:)\s*(.+)$/,
    );
    if (!m) continue;
    const title = cleanText(m[1]);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    picks.push({
      title,
      originalTitle: '',
      category: normalizeCulturalCategory(m[3], fallbackCategory),
      year: parseOptionalYear(m[2]),
      creator: '',
      tags: [],
      pitch: cleanText(m[4]),
    });
    if (picks.length >= 3) break;
  }

  return {
    tasteNote:
      picks.length > 0
        ? 'Tailored deep cuts grounded in your personal shelf.'
        : trimmed.slice(0, 280) || 'Cultural curation ready.',
    picks,
    rawText: trimmed,
  };
}

export function buildRecommendationMessages(
  items: readonly CatalogItem[],
  options: {
    readonly targetCategory?: CulturalCategory | 'all';
    readonly moodPrompt?: string;
  } = {},
): NimiLocalAppTextMessage[] {
  const topRated = [...items]
    .filter((item) => item.rating10 !== null)
    .sort((a, b) => (b.rating10 ?? 0) - (a.rating10 ?? 0))
    .slice(0, 10);

  const signalItems = topRated.length > 0 ? topRated : items.slice(0, 8);
  const signalLines = signalItems.map((item) => {
    const score = formatRatingScaleLabel(item.rating10);
    const titlePart = item.originalTitle ? `${item.title} (${item.originalTitle})` : item.title;
    const tagsPart = item.tags.length > 0 ? ` [${item.tags.join(', ')}]` : '';
    const notePart = item.briefComment.trim()
      ? ` — "${item.briefComment.trim().slice(0, 100)}"`
      : '';
    return `- [${item.category}] ${titlePart}${item.year ? `, ${item.year}` : ''} by ${item.creator || 'Unknown'} | ${score}${tagsPart}${notePart}`;
  });

  const existingTitles = items.map((item) => item.title).slice(0, 40);
  const domainConstraint =
    options.targetCategory && options.targetCategory !== 'all'
      ? `All 3 picks MUST belong to the "${options.targetCategory}" category (${CATEGORY_META[options.targetCategory].pluralLabel}).`
      : 'Pick 3 distinct deep cuts across Books, Movies, TV Series, Music Albums, Games, or Podcasts.';

  const systemPrompt = [
    'You are NeoDB AI Cultural Critic, an erudite, spoiler-free literary, film, music, and indie-game salon curator.',
    'Analyze the user’s highest-rated cultural works and recommend EXACTLY 3 tailored deep-cut works NOT already in their catalog.',
    'Respond ONLY with valid JSON matching this exact schema (no markdown fences, no commentary outside JSON):',
    '{',
    '  "tasteNote": "1-2 sentences articulating the aesthetic thread linking their favorite works.",',
    '  "picks": [',
    '    {',
    '      "title": "Exact English or international title",',
    '      "originalTitle": "Optional original/Chinese title or empty string",',
    '      "category": "book | movie | tv | music | game | podcast",',
    '      "year": 2018,',
    '      "creator": "Author, Director, Artist, Studio, or Host",',
    '      "tags": ["tag-1", "tag-2", "tag-3"],',
    '      "pitch": "1-2 vivid, strictly spoiler-free sentences connecting this deep cut to specific favorites on their shelf."',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const userLines = [
    'My highest-rated cultural works on NeoDB:',
    ...(signalLines.length > 0
      ? signalLines
      : ['- (Empty shelf — suggest 3 acclaimed literary/cinema/music deep cuts)']),
    '',
    existingTitles.length > 0 ? `Already on my shelf (DO NOT repeat): ${existingTitles.join(', ')}` : '',
    domainConstraint,
    options.moodPrompt?.trim() ? `Current mood / salon focus: ${options.moodPrompt.trim()}` : '',
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export async function streamCultureRecommendations(input: {
  readonly items: readonly CatalogItem[];
  readonly targetCategory?: CulturalCategory | 'all';
  readonly moodPrompt?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<CultureRecommendationsOutcome> {
  const messages = buildRecommendationMessages(input.items, {
    targetCategory: input.targetCategory,
    moodPrompt: input.moodPrompt,
  });

  const outcome = await runCriticTextStream({
    feature: 'AI Cultural Critic Recommendations',
    messages,
    temperature: 0.65,
    maxTokens: 1100,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (outcome.status !== 'completed') return outcome;

  const fallbackCategory: CulturalCategory =
    input.targetCategory && input.targetCategory !== 'all' ? input.targetCategory : 'book';

  return {
    status: 'completed',
    result: parseRecommendationJson(outcome.text, fallbackCategory),
  };
}

export function buildReviewPrompterMessages(
  item: CatalogItem,
  options: {
    readonly mode: ReviewPrompterMode;
    readonly bulletNotes: string;
  },
): NimiLocalAppTextMessage[] {
  const cat = CATEGORY_META[item.category];
  const scoreText = formatRatingScaleLabel(item.rating10);

  const systemPrompt =
    options.mode === 'review'
      ? [
          'You are NeoDB Editorial Review Assistant. Turn rough bullet impressions into a thoughtful, authentic, spoiler-conscious cultural review in the user’s own voice.',
          'Respond using this exact structure:',
          'HEADLINE: <Concise, evocative NeoDB review title>',
          'BODY:',
          '<2 concise, well-crafted editorial paragraphs grounded in the user’s impressions>',
        ].join('\n')
      : [
          'You are NeoDB Reading & Film Club Moderator. Turn the user’s rough notes into 4 thoughtful, open-ended salon discussion questions without major spoilers.',
          'Respond using this exact structure:',
          'HEADLINE: <Salon / Club Discussion Theme Title>',
          'BODY: <2-sentence conversation opener framing the theme>',
          'QUESTIONS:',
          '- <Question 1>',
          '- <Question 2>',
          '- <Question 3>',
          '- <Question 4>',
        ].join('\n');

  const userLines = [
    `Work: ${item.title}${item.originalTitle ? ` (${item.originalTitle})` : ''}`,
    `Category: ${cat.label} (${cat.zhLabel})`,
    item.creator ? `${cat.creatorLabel}: ${item.creator}` : '',
    item.year ? `Year: ${item.year}` : '',
    `My rating: ${scoreText}`,
    item.tags.length > 0 ? `Tags: ${item.tags.join(', ')}` : '',
    `Rough bullet impressions / notes:\n${options.bulletNotes.trim() || item.briefComment || 'Reflect on craft, mood, and lasting resonance.'}`,
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export function parseReviewPrompterOutput(
  rawText: string,
  mode: ReviewPrompterMode,
  item: CatalogItem,
): ParsedReviewPromptResult {
  const trimmed = rawText.trim();
  const headlineMatch = trimmed.match(/^(?:\*\*)?HEADLINE(?:\*\*)?\s*:\s*(.+)$/im);
  const headline = headlineMatch
    ? cleanText(headlineMatch[1])
    : mode === 'review'
      ? `Notes on ${item.title}`
      : `${item.title} · Club Discussion Guide`;

  let body = '';
  const bodyMatch = trimmed.match(
    /^(?:\*\*)?BODY(?:\*\*)?\s*:\s*([\s\S]*?)(?=^(?:\*\*)?QUESTIONS(?:\*\*)?\s*:|$)/im,
  );
  if (bodyMatch) {
    body = bodyMatch[1].trim();
  } else {
    body = trimmed
      .split(/\r?\n/)
      .filter(
        (line) =>
          !/^(?:\*\*)?(?:HEADLINE|BODY|QUESTIONS)(?:\*\*)?\s*:/i.test(line.trim()) &&
          !/^\s*(?:[-*•]|\d+\.)\s+/.test(line),
      )
      .join('\n')
      .trim();
  }

  const questionsSection = trimmed.match(/^(?:\*\*)?QUESTIONS(?:\*\*)?\s*:\s*([\s\S]+)$/im);
  const questions = (questionsSection ? questionsSection[1] : '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+\.)\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 6);

  return {
    mode,
    headline,
    body: body || trimmed,
    questions,
    rawText: trimmed,
  };
}

export async function streamReviewPrompter(input: {
  readonly item: CatalogItem;
  readonly mode: ReviewPrompterMode;
  readonly bulletNotes: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<ReviewPrompterOutcome> {
  const messages = buildReviewPrompterMessages(input.item, {
    mode: input.mode,
    bulletNotes: input.bulletNotes,
  });

  const outcome = await runCriticTextStream({
    feature:
      input.mode === 'review'
        ? 'NeoDB Review Assistant'
        : 'Reading-Club Discussion Prompter',
    messages,
    temperature: 0.55,
    maxTokens: 900,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (outcome.status !== 'completed') return outcome;

  return {
    status: 'completed',
    result: parseReviewPrompterOutput(outcome.text, input.mode, input.item),
  };
}
