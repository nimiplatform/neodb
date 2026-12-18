import { BarChart3, BookMarked, Library, Plus, Sparkles } from 'lucide-react';
import type { ActiveView } from '../neodb/types';
import { NeoDbLogo } from './NeoDbLogo';

export interface HeaderProps {
  readonly activeView: ActiveView;
  readonly itemCount: number;
  readonly collectionCount: number;
  readonly onSelectView: (view: ActiveView) => void;
  readonly onOpenAddItem: () => void;
  readonly onOpenAiCritic: () => void;
}

export function Header({
  activeView,
  itemCount,
  collectionCount,
  onSelectView,
  onOpenAddItem,
  onOpenAiCritic,
}: HeaderProps) {
  const navItems: readonly {
    readonly id: ActiveView;
    readonly testId: string;
    readonly label: string;
    readonly zh: string;
    readonly icon: typeof Library;
    readonly badge?: number;
  }[] = [
    {
      id: 'shelf',
      testId: 'neodb-nav-shelf',
      label: 'Shelf',
      zh: '书影音架',
      icon: Library,
    },
    {
      id: 'collections',
      testId: 'neodb-nav-collections',
      label: 'Collections',
      zh: '豆列',
      icon: BookMarked,
      badge: collectionCount,
    },
    {
      id: 'stats',
      testId: 'neodb-nav-stats',
      label: 'Year in Culture',
      zh: '文化志',
      icon: BarChart3,
    },
  ];

  return (
    <header className="sticky top-0 z-30 bg-[#FAF6F0]/95 backdrop-blur-sm border-b border-[#E5DDD0]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="min-h-16 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onSelectView('shelf')}
              className="text-left focus:outline-none cursor-pointer"
            >
              <NeoDbLogo />
            </button>

            <span
              data-testid="neodb-item-count"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F3ECE1] border border-[#E2D6C5] text-xs font-medium text-[#5A4F44]"
            >
              <span className="font-semibold tabular-nums text-[#083B66]">{itemCount}</span>
              <span>works logged</span>
            </span>
          </div>

          <nav
            aria-label="Primary NeoDB navigation"
            className="flex items-center gap-1 bg-[#F3ECE1] p-1 rounded-xl border border-[#E5DDD0]"
          >
            {navItems.map((nav) => {
              const Icon = nav.icon;
              const active = activeView === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  data-testid={nav.testId}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectView(nav.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer ${
                    active
                      ? 'bg-white text-[#083B66] shadow-xs ring-1 ring-[#E2D6C5]'
                      : 'text-[#62564A] hover:text-[#083B66] hover:bg-white/60'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{nav.label}</span>
                  <span className="hidden md:inline text-[11px] opacity-65">{nav.zh}</span>
                  {nav.badge !== undefined && (
                    <span className="ml-0.5 text-[11px] px-1.5 py-0.2 rounded-full bg-[#FAF6F0] text-[#7A6B5C] tabular-nums">
                      {nav.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenAddItem}
              data-testid="neodb-add-item-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#083B66] hover:bg-[#0B4D85] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Mark Work</span>
            </button>

            <button
              type="button"
              onClick={onOpenAiCritic}
              data-testid="neodb-open-ai-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C95D42] hover:bg-[#B34D34] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span className="hidden sm:inline">AI Cultural Critic</span>
              <span className="sm:hidden">AI Critic</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
