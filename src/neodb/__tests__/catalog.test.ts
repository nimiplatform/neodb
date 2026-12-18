import { describe, expect, it } from 'vitest';
import {
  computeCatalogAnalytics,
  computeCategoryBreakdown,
  computeMonthlyActivity,
  computeRatingDistribution10,
  filterAndSortCatalog,
} from '../catalog';
import {
  exportCatalogCsv,
  exportCatalogJson,
  exportCatalogMarkdown,
  importCatalogCsv,
  importCatalogJson,
} from '../portability';
import { createStarterNeoDbState } from '../starterData';
import type { CatalogItem } from '../types';

describe('NeoDB Catalog Analytics, Filtering & Portability', () => {
  it('seeds 14 curated starter works spanning all 6 cultural domains and all 4 shelf states', () => {
    const starter = createStarterNeoDbState();
    expect(starter.items).toHaveLength(14);
    const categories = new Set(starter.items.map((i) => i.category));
    expect([...categories].sort()).toEqual(['book', 'game', 'movie', 'music', 'podcast', 'tv']);
    const statuses = new Set(starter.items.map((i) => i.status));
    expect([...statuses].sort()).toEqual(['complete', 'dropped', 'progress', 'wishlist']);
    expect(starter.collections.length).toBeGreaterThanOrEqual(3);
  });

  it('computes accurate 10-point NeoDB rating distribution math (0.5★ to 5.0★)', () => {
    const sample: CatalogItem[] = [
      { ...createStarterNeoDbState().items[0], id: 'a', rating10: 10 },
      { ...createStarterNeoDbState().items[0], id: 'b', rating10: 10 },
      { ...createStarterNeoDbState().items[0], id: 'c', rating10: 7 },
      { ...createStarterNeoDbState().items[0], id: 'd', rating10: 1 },
      { ...createStarterNeoDbState().items[0], id: 'e', rating10: null },
    ];

    const dist = computeRatingDistribution10(sample);
    expect(dist).toHaveLength(10);
    expect(dist[0]).toEqual({ score10: 1, stars: 0.5, count: 1, percentage: 25 });
    expect(dist[6]).toEqual({ score10: 7, stars: 3.5, count: 1, percentage: 25 });
    expect(dist[9]).toEqual({ score10: 10, stars: 5.0, count: 2, percentage: 50 });
    expect(dist.reduce((sum, b) => sum + b.count, 0)).toBe(4);
    expect(dist.reduce((sum, b) => sum + b.percentage, 0)).toBe(100);
  });

  it('computes category breakdown and 12-month cultural activity timeline', () => {
    const starter = createStarterNeoDbState();
    const breakdown = computeCategoryBreakdown(starter.items);
    expect(breakdown).toHaveLength(6);
    const bookRow = breakdown.find((r) => r.category === 'book');
    expect(bookRow?.count).toBe(4);
    expect(bookRow?.completedCount).toBe(2);

    const timeline = computeMonthlyActivity(starter.items, '2026-12');
    expect(timeline).toHaveLength(12);
    expect(timeline[0].monthKey).toBe('2026-01');
    expect(timeline[11].monthKey).toBe('2026-12');
    expect(timeline.reduce((s, p) => s + p.count, 0)).toBe(14);

    const analytics = computeCatalogAnalytics(starter);
    expect(analytics.totalItems).toBe(14);
    expect(analytics.ratedCount).toBe(12);
    expect(analytics.averageRating10).toBe(8.9);
    expect(analytics.averageStars).toBe(4.45);
  });

  it('filters shelf by category, status, tag, bilingual search, and sorts accurately', () => {
    const { items } = createStarterNeoDbState();

    const books = filterAndSortCatalog(items, { category: 'book' });
    expect(books).toHaveLength(4);
    expect(books.every((b) => b.category === 'book')).toBe(true);

    const wishlist = filterAndSortCatalog(items, { status: 'wishlist' });
    expect(wishlist.map((i) => i.title)).toContain('The Left Hand of Darkness');
    expect(wishlist.map((i) => i.title)).toContain('Kentucky Route Zero');

    const zhSearch = filterAndSortCatalog(items, { search: '花样年华' });
    expect(zhSearch).toHaveLength(1);
    expect(zhSearch[0].title).toBe('In the Mood for Love');

    const tagFiltered = filterAndSortCatalog(items, { tag: 'slow-cinema' });
    expect(tagFiltered).toHaveLength(2);

    const byRating = filterAndSortCatalog(items, { sort: 'rating' });
    expect(byRating[0].rating10).toBe(10);
    expect(byRating[byRating.length - 1].rating10).toBeNull();
  });

  it('exports RFC-4180 CSV and imports CSV back faithfully including commas, quotes, and 5-star scales', () => {
    const starter = createStarterNeoDbState();
    const csv = exportCatalogCsv(starter.items);
    expect(csv.split('\n')[0]).toContain('title,originalTitle,category,status,rating10,stars');
    expect(csv).toContain('看不见的城市');
    expect(csv).toContain('"Every city Marco Polo describes is secretly Venice refracted through memory, desire, and geometry."');

    const roundtripped = importCatalogCsv(csv);
    expect(roundtripped).toHaveLength(14);
    const calvino = roundtripped.find((i) => i.title === 'Invisible Cities');
    expect(calvino?.originalTitle).toBe('看不见的城市');
    expect(calvino?.rating10).toBe(10);
    expect(calvino?.tags).toContain('architecture');

    const goodreadsLike = [
      'Title,Author,My Rating,Exclusive Shelf,Year Published',
      '"Piranesi","Susanna Clarke",4.5,to-read,2020',
    ].join('\n');
    const importedExternal = importCatalogCsv(goodreadsLike);
    expect(importedExternal).toHaveLength(1);
    expect(importedExternal[0].title).toBe('Piranesi');
    expect(importedExternal[0].rating10).toBe(9);
    expect(importedExternal[0].status).toBe('wishlist');
  });

  it('exports structured NeoDB Markdown cultural journal with bilingual shelf sections and collections', () => {
    const starter = createStarterNeoDbState();
    const md = exportCatalogMarkdown(starter);
    expect(md).toContain('# NeoDB Personal Cultural Catalog');
    expect(md).toContain('## Complete 看过/读过');
    expect(md).toContain('## Wishlist 想看/想读');
    expect(md).toContain('### Invisible Cities / 看不见的城市');
    expect(md).toContain('★★★★★ (5.0/5 · 10/10)');
    expect(md).toContain('## Curated Collections 豆列');
    expect(md).toContain('Poetic Memory & Slow Cinema');
  });

  it('exports and restores full JSON archives and rejects malformed payloads', () => {
    const starter = createStarterNeoDbState();
    const json = exportCatalogJson(starter);
    const restored = importCatalogJson(json);
    expect(restored.items).toHaveLength(14);
    expect(restored.collections).toHaveLength(3);

    expect(() => importCatalogJson('{"bad":true}')).toThrow(/missing "items" array/i);
  });
});
