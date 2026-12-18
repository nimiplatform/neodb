import type { NimiAppScope, NimiShellElement } from '@nimiplatform/app-shell';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { loadNeoDbState } from '../../neodb/portability';
import { setRequireRuntimeOverride } from '../runtime';

function createStreamingScope(textPayload: string, failCode?: string): NimiAppScope {
  const controller = new AbortController();
  return {
    signal: controller.signal,
    viewKey: 'test-app-view',
    features: {} as NimiAppScope['features'],
    client: {
      ai: {
        text: {
          streamTurn: vi.fn().mockImplementation(async () => {
            async function* gen() {
              if (textPayload) {
                yield { type: 'delta', text: textPayload };
              }
              if (failCode) {
                yield { type: 'failed', reasonCode: failCode, actionHint: 'Check model' };
              } else {
                yield { type: 'completed' };
              }
            }
            const iter = gen();
            return Object.assign(iter, {
              cancel: vi.fn().mockResolvedValue(undefined),
            });
          }),
        },
      },
    } as unknown as NimiAppScope['client'],
  };
}

describe('NeoDB Nimi App UI & Lifecycle Contract', () => {
  it('renders guest-preview shelf with 14 starter works and mounts nimi-model-pill ONLY inside AI drawer', () => {
    const { container } = render(<App />);

    expect(screen.getByTestId('neodb-nav-shelf')).toBeInTheDocument();
    expect(screen.getByTestId('neodb-nav-collections')).toBeInTheDocument();
    expect(screen.getByTestId('neodb-nav-stats')).toBeInTheDocument();
    expect(screen.getByTestId('neodb-item-count')).toHaveTextContent('14');
    expect(screen.getByTestId('neodb-open-ai-btn')).toBeInTheDocument();

    // Non-intrusive rule: zero <nimi-model-pill> outside the on-demand AI drawer
    expect(container.querySelector('nimi-model-pill')).toBeNull();

    // Navigate to Collections and Year in Culture Stats
    fireEvent.click(screen.getByTestId('neodb-nav-collections'));
    expect(screen.getByTestId('neodb-collections-view')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('neodb-nav-stats'));
    expect(screen.getByTestId('neodb-stats-view')).toBeInTheDocument();
    expect(screen.getByTestId('neodb-rating-chart')).toBeInTheDocument();
    expect(screen.getByTestId('neodb-category-donut')).toBeInTheDocument();
    expect(screen.getByTestId('neodb-monthly-timeline')).toBeInTheDocument();
  });

  it('opens AI Cultural Critic drawer, mounts culture_critic pill, curates 3 picks, and adds pick to Wishlist in 1 click', async () => {
    const mockRecommendations = JSON.stringify({
      tasteNote: 'Poetic memory and speculative craft define your shelf.',
      picks: [
        {
          title: 'Piranesi',
          originalTitle: '皮拉内西',
          category: 'book',
          year: 2020,
          creator: 'Susanna Clarke',
          tags: ['labyrinth', 'literary'],
          pitch: 'An evocative architectural mystery echoing Calvino.',
        },
        {
          title: 'Aftersun',
          originalTitle: '晒后假日',
          category: 'movie',
          year: 2022,
          creator: 'Charlotte Wells',
          tags: ['memory', 'slow-cinema'],
          pitch: 'Sun-bleached memories rendered with quiet restraint.',
        },
        {
          title: 'Norco',
          originalTitle: '',
          category: 'game',
          year: 2022,
          creator: 'Geography of Robots',
          tags: ['indie', 'narrative'],
          pitch: 'Literary Southern Gothic companion to Disco Elysium.',
        },
      ],
    });

    setRequireRuntimeOverride(async () => ({
      ok: true,
      scope: createStreamingScope(mockRecommendations),
    }));

    render(<App />);

    fireEvent.click(screen.getByTestId('neodb-open-ai-btn'));
    const drawer = screen.getByTestId('neodb-ai-drawer');
    expect(drawer).toBeInTheDocument();

    const pill = drawer.querySelector('nimi-model-pill');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('slot-id')).toBe('culture_critic');

    fireEvent.click(screen.getByTestId('neodb-ai-recommend-btn'));

    const addButtons = await screen.findAllByTestId('neodb-ai-add-wishlist-btn');
    expect(addButtons).toHaveLength(3);

    fireEvent.click(addButtons[0]);

    expect(screen.getByTestId('neodb-item-count')).toHaveTextContent('15');
    const persisted = loadNeoDbState();
    const added = persisted.items.find((i) => i.title === 'Piranesi');
    expect(added).toBeDefined();
    expect(added?.status).toBe('wishlist');
  });

  it('shows neodb-ai-error when AI Cultural Critic stream fails', async () => {
    setRequireRuntimeOverride(async () => ({
      ok: true,
      scope: createStreamingScope('', 'RUNTIME_UNAVAILABLE'),
    }));

    render(<App />);
    fireEvent.click(screen.getByTestId('neodb-open-ai-btn'));
    fireEvent.click(screen.getByTestId('neodb-ai-recommend-btn'));

    const errBanner = await screen.findByTestId('neodb-ai-error');
    expect(errBanner).toHaveTextContent('RUNTIME_UNAVAILABLE');
  });

  it('retains local catalog, reviews, and collections intact on transient nimi:scope-change disconnect', async () => {
    const fakeShell = document.createElement('nimi-shell') as NimiShellElement;
    document.body.appendChild(fakeShell);

    try {
      render(<App />);

      // Verify initial 14 works
      expect(screen.getByTestId('neodb-item-count')).toHaveTextContent('14');
      expect(screen.getByText('Invisible Cities')).toBeInTheDocument();

      // Add a new work locally before transient disconnect
      fireEvent.click(screen.getByTestId('neodb-add-item-btn'));
      fireEvent.change(screen.getByLabelText(/Title \*/i), {
        target: { value: 'Drive My Car' },
      });
      fireEvent.click(screen.getByTestId('neodb-save-item-btn'));
      expect(screen.getByTestId('neodb-item-count')).toHaveTextContent('15');

      // Fire transient disconnect (`scope: null, retained: true`)
      act(() => {
        fakeShell.dispatchEvent(
          new CustomEvent('nimi:scope-change', {
            detail: {
              scope: null,
              viewKey: 'transient-view',
              retained: true,
              reason: 'transient-disconnect',
            },
          }),
        );
      });

      // Local catalog, new mark, and collections must remain 100% intact
      await waitFor(() => {
        expect(screen.getByTestId('neodb-item-count')).toHaveTextContent('15');
      });
      expect(screen.getByRole('button', { name: 'Drive My Car' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Invisible Cities' })).toBeInTheDocument();
      expect(loadNeoDbState().items).toHaveLength(15);
      expect(loadNeoDbState().collections).toHaveLength(3);
    } finally {
      fakeShell.remove();
    }
  });
});
