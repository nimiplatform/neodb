import { clampRating10 } from './config';
import {
  CULTURAL_CATEGORIES,
  type CatalogAnalytics,
  type CatalogItem,
  type CatalogSortOption,
  type CategoryBreakdownEntry,
  type CulturalCategory,
  type MonthlyActivityPoint,
  type NeoDbState,
  type RatingBucket,
  type ShelfStatus,
} from './types';

export interface CatalogFilterOptions {
  readonly category?: CulturalCategory | 'all';
  readonly status?: ShelfStatus | 'all';
  readonly tag?: string;
  readonly search?: string;
  readonly sort?: CatalogSortOption;
}

export function filterAndSortCatalog(
  items: readonly CatalogItem[],
  options: CatalogFilterOptions = {},
): CatalogItem[] {
  const category = options.category ?? 'all';
  const status = options.status ?? 'all';
  const normalizedTag = (options.tag ?? '').trim().toLowerCase();
  const query = (options.search ?? '').trim().toLowerCase();
  const sort = options.sort ?? 'markedDate';

  const filtered = items.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (status !== 'all' && item.status !== status) return false;
    if (
      normalizedTag &&
      !item.tags.some((t) => t.trim().toLowerCase() === normalizedTag)
    ) {
      return false;
    }
    if (query) {
      const haystack = [
        item.title,
        item.originalTitle,
        item.creator,
        item.subtitle,
        item.briefComment,
        item.reviewTitle,
        item.reviewBody,
        ...item.tags,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (sort === 'rating') {
      const ra = a.rating10 ?? -1;
      const rb = b.rating10 ?? -1;
      if (rb !== ra) return rb - ra;
      return b.markedDate.localeCompare(a.markedDate);
    }
    if (sort === 'title') {
      return a.title.localeCompare(b.title);
    }
    if (sort === 'year') {
      const ya = a.year ?? -1;
      const yb = b.year ?? -1;
      if (yb !== ya) return yb - ya;
      return a.title.localeCompare(b.title);
    }
    // Default: markedDate descending, then updatedAt descending
    const dateCmp = b.markedDate.localeCompare(a.markedDate);
    if (dateCmp !== 0) return dateCmp;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  return sorted;
}

/**
 * Computes NeoDB's canonical 10-point rating distribution (scores 1..10 => 0.5★..5.0★).
 */
export function computeRatingDistribution10(
  items: readonly CatalogItem[],
): RatingBucket[] {
  const counts = new Array<number>(10).fill(0);
  let totalRated = 0;

  for (const item of items) {
    const score = clampRating10(item.rating10);
    if (score !== null) {
      counts[score - 1] += 1;
      totalRated += 1;
    }
  }

  return counts.map((count, index) => {
    const score10 = index + 1;
    return {
      score10,
      stars: score10 / 2,
      count,
      percentage: totalRated > 0 ? Math.round((count / totalRated) * 1000) / 10 : 0,
    };
  });
}

export function computeCategoryBreakdown(
  items: readonly CatalogItem[],
): CategoryBreakdownEntry[] {
  const total = items.length;
  return CULTURAL_CATEGORIES.map((category) => {
    const matching = items.filter((item) => item.category === category);
    const completedCount = matching.filter((item) => item.status === 'complete').length;
    const rated = matching
      .map((item) => clampRating10(item.rating10))
      .filter((score): score is number => score !== null);
    const averageRating10 =
      rated.length > 0
        ? Math.round((rated.reduce((sum, n) => sum + n, 0) / rated.length) * 10) / 10
        : null;
    const sharePercentage =
      total > 0 ? Math.round((matching.length / total) * 1000) / 10 : 0;

    return {
      category,
      count: matching.length,
      completedCount,
      averageRating10,
      sharePercentage,
    };
  });
}

const MONTH_SHORT_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function computeMonthlyActivity(
  items: readonly CatalogItem[],
  anchorYearMonth?: string,
): MonthlyActivityPoint[] {
  const validMonths = items
    .map((item) => item.markedDate.slice(0, 7))
    .filter((ym) => /^\d{4}-\d{2}$/.test(ym))
    .sort();

  const fallbackYm = new Date().toISOString().slice(0, 7);
  const endYm =
    anchorYearMonth && /^\d{4}-\d{2}$/.test(anchorYearMonth)
      ? anchorYearMonth
      : validMonths.length > 0
        ? validMonths[validMonths.length - 1]
        : fallbackYm;

  const [endYearStr, endMonthStr] = endYm.split('-');
  const endYear = Number.parseInt(endYearStr, 10);
  const endMonthIndex = Number.parseInt(endMonthStr, 10) - 1; // 0..11

  const monthKeys: string[] = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const totalMonths = endYear * 12 + endMonthIndex - offset;
    const year = Math.floor(totalMonths / 12);
    const monthIdx = ((totalMonths % 12) + 12) % 12;
    const ym = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
    monthKeys.push(ym);
  }

  const counts = new Map<string, { count: number; completed: number }>();
  for (const key of monthKeys) {
    counts.set(key, { count: 0, completed: 0 });
  }

  for (const item of items) {
    const ym = item.markedDate.slice(0, 7);
    const bucket = counts.get(ym);
    if (bucket) {
      bucket.count += 1;
      if (item.status === 'complete') {
        bucket.completed += 1;
      }
    }
  }

  return monthKeys.map((monthKey) => {
    const monthNum = Number.parseInt(monthKey.slice(5, 7), 10);
    const stats = counts.get(monthKey) ?? { count: 0, completed: 0 };
    return {
      monthKey,
      shortLabel: MONTH_SHORT_LABELS[(monthNum - 1) % 12] ?? monthKey.slice(5, 7),
      count: stats.count,
      completedCount: stats.completed,
    };
  });
}

export function computeCatalogAnalytics(state: NeoDbState): CatalogAnalytics {
  const { items, collections } = state;

  let completedCount = 0;
  let progressCount = 0;
  let wishlistCount = 0;
  let droppedCount = 0;
  let reviewsCount = 0;
  let ratingSum = 0;
  let ratedCount = 0;
  const tagCounts = new Map<string, number>();

  for (const item of items) {
    if (item.status === 'complete') completedCount += 1;
    else if (item.status === 'progress') progressCount += 1;
    else if (item.status === 'wishlist') wishlistCount += 1;
    else if (item.status === 'dropped') droppedCount += 1;

    if (item.briefComment.trim() || item.reviewBody.trim()) {
      reviewsCount += 1;
    }

    const score = clampRating10(item.rating10);
    if (score !== null) {
      ratingSum += score;
      ratedCount += 1;
    }

    for (const rawTag of item.tags) {
      const clean = rawTag.trim().toLowerCase();
      if (!clean) continue;
      tagCounts.set(clean, (tagCounts.get(clean) ?? 0) + 1);
    }
  }

  const averageRating10 =
    ratedCount > 0 ? Math.round((ratingSum / ratedCount) * 10) / 10 : null;
  const averageStars =
    averageRating10 !== null ? Math.round((averageRating10 / 2) * 100) / 100 : null;

  const topTags = [...tagCounts.entries()]
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])))
    .slice(0, 14)
    .map(([tag, count]) => ({ tag, count }));

  const hallOfFame = [...items]
    .filter((item) => item.rating10 !== null && item.rating10 >= 9)
    .sort((a, b) => {
      const diff = (b.rating10 ?? 0) - (a.rating10 ?? 0);
      return diff !== 0 ? diff : b.markedDate.localeCompare(a.markedDate);
    })
    .slice(0, 6);

  return {
    totalItems: items.length,
    completedCount,
    progressCount,
    wishlistCount,
    droppedCount,
    ratedCount,
    reviewsCount,
    collectionsCount: collections.length,
    averageRating10,
    averageStars,
    ratingDistribution: computeRatingDistribution10(items),
    categoryBreakdown: computeCategoryBreakdown(items),
    monthlyActivity: computeMonthlyActivity(items),
    topTags,
    hallOfFame,
  };
}
