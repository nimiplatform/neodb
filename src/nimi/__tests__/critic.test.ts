import type { NimiAppScope } from '@nimiplatform/app-shell';
import { describe, expect, it, vi } from 'vitest';
import { createStarterNeoDbState } from '../../neodb/starterData';
import {
  buildRecommendationMessages,
  NEODB_CRITIC_SLOT_ID,
  parseRecommendationJson,
  parseReviewPrompterOutput,
  streamCultureRecommendations,
  streamReviewPrompter,
} from '../critic';
import { NIMI_CONNECTION_REQUIRED_REASON_CODE, setRequireRuntimeOverride } from '../runtime';

function makeMockScope(chunks: readonly string[], failEvent?: { reasonCode: string; actionHint?: string }): NimiAppScope {
  const controller = new AbortController();
  return {
    signal: controller.signal,
    viewKey: 'test-view',
    features: {} as NimiAppScope['features'],
    client: {
      ai: {
        text: {
          streamTurn: vi.fn().mockImplementation(async () => {
            async function* gen() {
              for (const text of chunks) {
                yield { type: 'delta', text };
              }
              if (failEvent) {
                yield { type: 'failed', reasonCode: failEvent.reasonCode, actionHint: failEvent.actionHint };
              } else {
                yield { type: 'completed' };
              }
            }
            const iterable = gen();
            return Object.assign(iterable, {
              cancel: vi.fn().mockResolvedValue(undefined),
            });
          }),
        },
      },
    } as unknown as NimiAppScope['client'],
  };
}

describe('NeoDB AI Cultural Critic (culture_critic slot)', () => {
  it('parses raw JSON recommendations with 3 deep-cut picks', () => {
    const raw = JSON.stringify({
      tasteNote: 'You gravitate toward architectural restraint and poetic memory.',
      picks: [
        {
          title: 'Piranesi',
          originalTitle: '皮拉内西',
          category: 'book',
          year: 2020,
          creator: 'Susanna Clarke',
          tags: ['labyrinth', 'literary'],
          pitch: 'An endless classical house of tides and statues echoing Calvino’s Invisible Cities.',
        },
        {
          title: 'Aftersun',
          originalTitle: '晒后假日',
          category: 'movie',
          year: 2022,
          creator: 'Charlotte Wells',
          tags: ['memory', 'slow-cinema'],
          pitch: 'MiniDV memories of a Mediterranean holiday unfolding with Wong Kar-wai tenderness.',
        },
        {
          title: 'Norco',
          originalTitle: '',
          category: 'game',
          year: 2022,
          creator: 'Geography of Robots',
          tags: ['indie', 'narrative'],
          pitch: 'Southern Gothic point-and-click literature for fans of Disco Elysium.',
        },
        {
          title: 'Extra Fourth Pick Should Be Capped',
          category: 'music',
          year: 2021,
          creator: 'Someone',
          tags: [],
          pitch: 'Should not exceed 3 picks.',
        },
      ],
    });

    const parsed = parseRecommendationJson(raw);
    expect(parsed.tasteNote).toContain('architectural restraint');
    expect(parsed.picks).toHaveLength(3);
    expect(parsed.picks[0].title).toBe('Piranesi');
    expect(parsed.picks[0].originalTitle).toBe('皮拉内西');
    expect(parsed.picks[1].category).toBe('movie');
    expect(parsed.picks[2].category).toBe('game');
  });

  it('parses code-fenced and prose-wrapped JSON recommendations cleanly', () => {
    const fenced = [
      'Here are three curated recommendations:',
      '```json',
      JSON.stringify({
        tasteNote: 'Nocturnal lyricism.',
        picks: [
          {
            title: 'Chungking Express',
            original_title: '重庆森林',
            type: 'film',
            year: '1994',
            director: 'Wong Kar-wai',
            genres: 'hong-kong, romance',
            reason: 'Kinetic midnight counterpoint to In the Mood for Love.',
          },
        ],
      }),
      '```',
    ].join('\n');

    const parsed = parseRecommendationJson(fenced, 'movie');
    expect(parsed.picks).toHaveLength(1);
    expect(parsed.picks[0].title).toBe('Chungking Express');
    expect(parsed.picks[0].originalTitle).toBe('重庆森林');
    expect(parsed.picks[0].category).toBe('movie');
    expect(parsed.picks[0].year).toBe(1994);
    expect(parsed.picks[0].tags).toEqual(['hong-kong', 'romance']);
  });

  it('falls back to bulleted recommendations when model ignores JSON schema', () => {
    const bullets = [
      '- **The Rings of Saturn** (1995) [book] — Sebald’s meditative walking essays on memory.',
      '- **Drive My Car** (2021) [movie] — Quiet Chekhovian mourning across Hiroshima highways.',
    ].join('\n');

    const parsed = parseRecommendationJson(bullets, 'book');
    expect(parsed.picks).toHaveLength(2);
    expect(parsed.picks[0].title).toBe('The Rings of Saturn');
    expect(parsed.picks[1].category).toBe('movie');
  });

  it('builds recommendation prompts grounded in top-rated works while excluding existing titles', () => {
    const { items } = createStarterNeoDbState();
    const messages = buildRecommendationMessages(items, {
      targetCategory: 'book',
      moodPrompt: 'architectural solitude',
    });
    expect(messages).toHaveLength(2);
    expect(messages[1].text).toContain('Invisible Cities');
    expect(messages[1].text).toContain('DO NOT repeat');
    expect(messages[1].text).toContain('architectural solitude');
    expect(messages[1].text).toContain('"book" category');
  });

  it('streams recommendations through culture_critic slot and respects connection-required guards', async () => {
    const { items } = createStarterNeoDbState();
    const requireSpy = vi.fn().mockResolvedValue({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
      slotId: NEODB_CRITIC_SLOT_ID,
    });
    setRequireRuntimeOverride(requireSpy);

    const blocked = await streamCultureRecommendations({ items });
    expect(blocked.status).toBe('connection-required');
    expect(requireSpy).toHaveBeenCalledWith({
      feature: 'AI Cultural Critic Recommendations',
      action: 'ai',
      slotId: 'culture_critic',
    });

    const jsonPayload = JSON.stringify({
      tasteNote: 'Curated salon picks.',
      picks: [
        {
          title: 'Solaris',
          originalTitle: '索拉里斯星',
          category: 'book',
          year: 1961,
          creator: 'Stanislaw Lem',
          tags: ['sci-fi', 'cosmos'],
          pitch: 'Philosophical first-contact classic.',
        },
      ],
    });
    const mockScope = makeMockScope([jsonPayload.slice(0, 40), jsonPayload.slice(40)]);
    setRequireRuntimeOverride(async () => ({ ok: true, scope: mockScope }));

    const deltas: string[] = [];
    const okOutcome = await streamCultureRecommendations({
      items,
      onDelta: (d) => deltas.push(d),
    });
    expect(okOutcome.status).toBe('completed');
    expect(deltas.length).toBe(2);
    if (okOutcome.status === 'completed') {
      expect(okOutcome.result.picks[0].title).toBe('Solaris');
    }
  });

  it('parses Review & Reading-Club Discussion Prompter output and handles stream failures', async () => {
    const { items } = createStarterNeoDbState();
    const book = items[0];

    const parsed = parseReviewPrompterOutput(
      [
        'HEADLINE: Cities Built Out of Memory',
        'BODY: Calvino invites readers to assemble Venice out of fragments.',
        'QUESTIONS:',
        '- Which invisible city felt closest to a place you remember?',
        '- Why does Kublai Khan still trust Marco Polo’s stories?',
      ].join('\n'),
      'discussion',
      book,
    );
    expect(parsed.headline).toBe('Cities Built Out of Memory');
    expect(parsed.questions).toHaveLength(2);

    const failScope = makeMockScope([], {
      reasonCode: 'MODEL_BUSY',
      actionHint: 'Retry shortly',
    });
    setRequireRuntimeOverride(async () => ({ ok: true, scope: failScope }));
    const failed = await streamReviewPrompter({
      item: book,
      mode: 'review',
      bulletNotes: '- lush imagery',
    });
    expect(failed.status).toBe('failed');
    if (failed.status === 'failed') {
      expect(failed.message).toContain('MODEL_BUSY');
    }
  });
});
