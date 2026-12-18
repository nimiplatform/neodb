export const CULTURAL_CATEGORIES = [
  'book',
  'movie',
  'tv',
  'music',
  'game',
  'podcast',
] as const;

export type CulturalCategory = (typeof CULTURAL_CATEGORIES)[number];

export const SHELF_STATUSES = [
  'wishlist',
  'progress',
  'complete',
  'dropped',
] as const;

export type ShelfStatus = (typeof SHELF_STATUSES)[number];

export const COVER_THEMES = [
  'terracotta',
  'indigo',
  'sage',
  'ochre',
  'plum',
  'slate',
  'vermilion',
  'teal',
] as const;

export type CoverTheme = (typeof COVER_THEMES)[number];

export interface CatalogItem {
  readonly id: string;
  readonly title: string;
  readonly originalTitle: string;
  readonly category: CulturalCategory;
  readonly status: ShelfStatus;
  /** Authentic NeoDB 10-point scale (1..10 => 0.5..5.0 stars), or null if unrated. */
  readonly rating10: number | null;
  readonly year: number | null;
  readonly creator: string;
  readonly subtitle: string;
  readonly tags: readonly string[];
  readonly briefComment: string;
  readonly reviewTitle: string;
  readonly reviewBody: string;
  /** YYYY-MM-DD date of shelf mark for Year-in-Culture timeline. */
  readonly markedDate: string;
  readonly coverTheme: CoverTheme;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CuratedCollection {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly description: string;
  readonly curatorTag: string;
  readonly itemIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface NeoDbState {
  readonly version: 1;
  readonly items: readonly CatalogItem[];
  readonly collections: readonly CuratedCollection[];
}

export type ActiveView = 'shelf' | 'collections' | 'stats';

export type CatalogSortOption = 'markedDate' | 'rating' | 'title' | 'year';

export interface RatingBucket {
  readonly score10: number;
  readonly stars: number;
  readonly count: number;
  readonly percentage: number;
}

export interface CategoryBreakdownEntry {
  readonly category: CulturalCategory;
  readonly count: number;
  readonly completedCount: number;
  readonly averageRating10: number | null;
  readonly sharePercentage: number;
}

export interface MonthlyActivityPoint {
  readonly monthKey: string;
  readonly shortLabel: string;
  readonly count: number;
  readonly completedCount: number;
}

export interface CatalogAnalytics {
  readonly totalItems: number;
  readonly completedCount: number;
  readonly progressCount: number;
  readonly wishlistCount: number;
  readonly droppedCount: number;
  readonly ratedCount: number;
  readonly reviewsCount: number;
  readonly collectionsCount: number;
  readonly averageRating10: number | null;
  readonly averageStars: number | null;
  readonly ratingDistribution: readonly RatingBucket[];
  readonly categoryBreakdown: readonly CategoryBreakdownEntry[];
  readonly monthlyActivity: readonly MonthlyActivityPoint[];
  readonly topTags: readonly { readonly tag: string; readonly count: number }[];
  readonly hallOfFame: readonly CatalogItem[];
}
