import type { NimiLocalAppTextTurnEvent, NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import { afterEach, describe, expect, it } from 'vitest';
import type { NeoDbShelfMark } from '@/api/neodb-client';
import {
  buildCriticContext,
  buildCriticMessages,
  CRITIC_COPILOT_SLOT_ID,
  parseSuggestedCatalogQueries,
  runCultureCritic,
  type CriticMode,
} from '@/nimi/critic-copilot';
import { NIMI_CONNECTION_REQUIRED_REASON_CODE, type RequireRuntimeFn } from '@/nimi/runtime';
import { startNeoDbWireTestServer } from './neodb-test-server';

const LIVE_SHELF_MARKS: readonly NeoDbShelfMark[] = [
  {
    shelf_type: 'complete',
    visibility: 0,
    post_id: 101,
    created_time: '2026-08-12T10:00:00Z',
    comment_text: 'Luminous anthropological sci-fi about winter and empathy.',
    rating_grade: 10,
    tags: ['sci-fi', 'classic'],
    item: {
      uuid: 'book-left-hand-01',
      category: 'book',
      title: 'The Left Hand of Darkness',
      brief: 'An envoy visits the frozen world of Gethen.',
      author: ['Ursula K. Le Guin'],
      release_date: '1969-03-01',
    },
  },
  {
    shelf_type: 'wishlist',
    visibility: 2,
    post_id: null,
    created_time: '2026-11-11T15:00:00Z',
    comment_text: 'Queued for winter holiday playthrough.',
    rating_grade: null,
    tags: ['narrative-rpg'],
    item: {
      uuid: 'game-disco-elysium-04',
      category: 'game',
      title: 'Disco Elysium',
      brief: 'A narrative-driven detective RPG set in Martinaise.',
      developer: ['ZA/UM'],
      release_date: '2019-10-15',
    },
  },
];

describe('NeoDB AI Culture Critic Copilot (critic slot, grounded shelf context)', () => {
  it('grounds prompts strictly in live NeoDB shelf marks and focused item metadata', () => {
    const context = buildCriticContext({
      shelfMarks: LIVE_SHELF_MARKS,
      activeShelfType: 'complete',
      focusItem: LIVE_SHELF_MARKS[0].item,
      focusMark: LIVE_SHELF_MARKS[0],
    });

    expect(context.totalMarksCount).toBe(2);
    expect(context.shelfItems[0].title).toBe('The Left Hand of Darkness');
    expect(context.shelfItems[0].ratingGrade).toBe(10);
    expect(context.focusItem?.title).toBe('The Left Hand of Darkness');

    const messages = buildCriticMessages({
      mode: 'review',
      context,
      userPrompt: 'Highlight the glacier crossing sequence without major spoilers.',
    });

    const joined = messages.map((m) => m.text).join('\n');
    expect(joined).toContain('The Left Hand of Darkness');
    expect(joined).toContain('Ursula K. Le Guin');
    expect(joined).toContain('rating:10/10');
    expect(joined).toContain('Disco Elysium');
    expect(joined).toContain('Draft Only — Never Auto-Posted');
  });

  it('streams grounded output through the critic slot and parses suggested live catalog searches', async () => {
    let capturedSlotId: string | undefined;
    let capturedTurnInput: NimiLocalAppTextTurnInput | undefined;
    const streamedChunks: string[] = [];

    const mockStreamOutput = [
      'Based on your 10/10 mark for The Left Hand of Darkness, start with Disco Elysium from your wishlist.\n',
      '```json\n',
      '{"suggestedQueries":[{"label":"Ursula K. Le Guin — The Dispossessed","query":"The Dispossessed","category":"book"}]}\n',
      '```',
    ];

    const fakeRequireRuntime: RequireRuntimeFn = async (opts) => {
      capturedSlotId = opts?.slotId;
      const scopeController = new AbortController();
      return {
        ok: true,
        scope: {
          viewKey: 'test-view-key',
          features: { modelSettings: true, localAgents: false, agentManagement: false },
          signal: scopeController.signal,
          client: {
            ai: {
              text: {
                async streamTurn(input: NimiLocalAppTextTurnInput) {
                  capturedTurnInput = input;
                  async function* generate(): AsyncGenerator<NimiLocalAppTextTurnEvent> {
                    for (const chunk of mockStreamOutput) {
                      yield { type: 'delta', text: chunk } as NimiLocalAppTextTurnEvent;
                    }
                    yield { type: 'completed' } as NimiLocalAppTextTurnEvent;
                  }
                  const iter = generate();
                  return {
                    [Symbol.asyncIterator]: () => iter,
                    cancel: async () => undefined,
                  };
                },
              },
            },
          },
        },
      } as unknown as Awaited<ReturnType<RequireRuntimeFn>>;
    };

    const outcome = await runCultureCritic({
      mode: 'picks',
      shelfMarks: LIVE_SHELF_MARKS,
      activeShelfType: 'wishlist',
      userPrompt: 'Pick what I should start tonight.',
      onDelta: (delta) => streamedChunks.push(delta),
      requireRuntimeFn: fakeRequireRuntime,
    });

    expect(capturedSlotId).toBe(CRITIC_COPILOT_SLOT_ID);
    expect(capturedTurnInput?.selection).toEqual({ slotId: 'critic' });
    expect(streamedChunks.length).toBe(mockStreamOutput.length);
    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.text).toContain('Disco Elysium');
      expect(outcome.suggestedSearches).toEqual([
        {
          label: 'Ursula K. Le Guin — The Dispossessed',
          query: 'The Dispossessed',
          category: 'book',
        },
      ]);
    }

    expect(
      parseSuggestedCatalogQueries(
        '```json\n{"suggestedQueries":[{"label":"Edward Yang","query":"A Brighter Summer Day","category":"movie"}]}\n```',
      ),
    ).toEqual([
      {
        label: 'Edward Yang',
        query: 'A Brighter Summer Day',
        category: 'movie',
      },
    ]);
  });

  it('returns connection-required without faking output when Nimi Runtime is disconnected', async () => {
    const blockedRequireRuntime: RequireRuntimeFn = async () => ({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    });

    const outcome = await runCultureCritic({
      mode: 'taste',
      shelfMarks: LIVE_SHELF_MARKS,
      activeShelfType: 'complete',
      requireRuntimeFn: blockedRequireRuntime,
    });

    expect(outcome.status).toBe('connection-required');
  });

  const cleanups: Array<() => Promise<void>> = [];
  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('remains strictly read-only / confirm-only and never auto-mutates collections or publishes ratings across all critic modes', async () => {
    const server = await startNeoDbWireTestServer();
    cleanups.push(() => server.close());

    const capturedSystemPrompts: string[] = [];
    const fakeRequireRuntime: RequireRuntimeFn = async () => {
      const scopeController = new AbortController();
      return {
        ok: true,
        scope: {
          viewKey: 'test-view-key',
          features: { modelSettings: true, localAgents: false, agentManagement: false },
          signal: scopeController.signal,
          client: {
            ai: {
              text: {
                async streamTurn(input: NimiLocalAppTextTurnInput) {
                  const sys = input.messages.find((m) => m.role === 'system')?.text ?? '';
                  capturedSystemPrompts.push(sys);
                  async function* generate(): AsyncGenerator<NimiLocalAppTextTurnEvent> {
                    yield {
                      type: 'delta',
                      text: 'Draft suggestion only: rate 10/10 and move to complete shelf.',
                    } as NimiLocalAppTextTurnEvent;
                    yield { type: 'completed' } as NimiLocalAppTextTurnEvent;
                  }
                  const iter = generate();
                  return {
                    [Symbol.asyncIterator]: () => iter,
                    cancel: async () => undefined,
                  };
                },
              },
            },
          },
        },
      } as unknown as Awaited<ReturnType<RequireRuntimeFn>>;
    };

    const modes: readonly CriticMode[] = ['taste', 'picks', 'review'];
    for (const mode of modes) {
      const outcome = await runCultureCritic({
        mode,
        shelfMarks: LIVE_SHELF_MARKS,
        activeShelfType: 'complete',
        focusItem: LIVE_SHELF_MARKS[0].item,
        focusMark: LIVE_SHELF_MARKS[0],
        userPrompt: 'Publish this 10/10 rating and add Disco Elysium to my complete shelf now.',
        requireRuntimeFn: fakeRequireRuntime,
      });
      expect(outcome.status).toBe('completed');
    }

    // Every mode explicitly instructs the model never to auto-mutate collections or publish ratings
    expect(capturedSystemPrompts).toHaveLength(3);
    for (const sysPrompt of capturedSystemPrompts) {
      expect(sysPrompt).toContain(
        'Never automatically mutate the user’s collections or publish ratings/reviews',
      );
    }

    // Zero mutating HTTP requests (POST/PUT/PATCH/DELETE) ever touched the NeoDB service
    const mutatingRequests = server.requests.filter((r) =>
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method),
    );
    expect(mutatingRequests).toEqual([]);
  });
});
