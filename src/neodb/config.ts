import type { CoverTheme, CulturalCategory, ShelfStatus } from './types';

export interface CategoryMeta {
  readonly category: CulturalCategory;
  readonly label: string;
  readonly pluralLabel: string;
  readonly zhLabel: string;
  readonly creatorLabel: string;
  readonly subtitlePlaceholder: string;
  readonly accentHex: string;
  readonly pillClass: string;
  readonly defaultCoverTheme: CoverTheme;
  readonly statusVerbsZh: Readonly<Record<ShelfStatus, string>>;
}

export const CATEGORY_META: Readonly<Record<CulturalCategory, CategoryMeta>> = {
  book: {
    category: 'book',
    label: 'Book',
    pluralLabel: 'Books',
    zhLabel: '图书',
    creatorLabel: 'Author',
    subtitlePlaceholder: 'Publisher · Pages · Translation',
    accentHex: '#C95D42',
    pillClass: 'bg-[#F8EAE5] text-[#9E3F28] border-[#E7C6BC]',
    defaultCoverTheme: 'terracotta',
    statusVerbsZh: {
      wishlist: '想读',
      progress: '在读',
      complete: '读过',
      dropped: '搁置',
    },
  },
  movie: {
    category: 'movie',
    label: 'Movie',
    pluralLabel: 'Movies',
    zhLabel: '电影',
    creatorLabel: 'Director',
    subtitlePlaceholder: 'Region · Runtime · Format',
    accentHex: '#083B66',
    pillClass: 'bg-[#E6EEF5] text-[#083B66] border-[#C2D4E4]',
    defaultCoverTheme: 'indigo',
    statusVerbsZh: {
      wishlist: '想看',
      progress: '在看',
      complete: '看过',
      dropped: '搁置',
    },
  },
  tv: {
    category: 'tv',
    label: 'TV Series',
    pluralLabel: 'TV Series',
    zhLabel: '剧集',
    creatorLabel: 'Creator / Showrunner',
    subtitlePlaceholder: 'Seasons · Episodes · Network',
    accentHex: '#3E8EC0',
    pillClass: 'bg-[#E6F3FA] text-[#1D5E87] border-[#BBD9EC]',
    defaultCoverTheme: 'slate',
    statusVerbsZh: {
      wishlist: '想看',
      progress: '在看',
      complete: '看过',
      dropped: '搁置',
    },
  },
  music: {
    category: 'music',
    label: 'Music Album',
    pluralLabel: 'Music Albums',
    zhLabel: '音乐',
    creatorLabel: 'Artist',
    subtitlePlaceholder: 'Label · Format · Tracks',
    accentHex: '#6E8F58',
    pillClass: 'bg-[#EAF1E5] text-[#415C30] border-[#C6D8BA]',
    defaultCoverTheme: 'sage',
    statusVerbsZh: {
      wishlist: '想听',
      progress: '在听',
      complete: '听过',
      dropped: '搁置',
    },
  },
  game: {
    category: 'game',
    label: 'Game',
    pluralLabel: 'Games',
    zhLabel: '游戏',
    creatorLabel: 'Studio / Developer',
    subtitlePlaceholder: 'Platform · Genre · Hours',
    accentHex: '#8A567C',
    pillClass: 'bg-[#F3EBF1] text-[#6B3A5E] border-[#DCC6D6]',
    defaultCoverTheme: 'plum',
    statusVerbsZh: {
      wishlist: '想玩',
      progress: '在玩',
      complete: '玩过',
      dropped: '搁置',
    },
  },
  podcast: {
    category: 'podcast',
    label: 'Podcast',
    pluralLabel: 'Podcasts',
    zhLabel: '播客',
    creatorLabel: 'Host / Network',
    subtitlePlaceholder: 'Frequency · Network · Language',
    accentHex: '#C68A2E',
    pillClass: 'bg-[#FBF2E1] text-[#8A5B14] border-[#E8D2A9]',
    defaultCoverTheme: 'ochre',
    statusVerbsZh: {
      wishlist: '想听',
      progress: '在听',
      complete: '听过',
      dropped: '搁置',
    },
  },
};

export interface ShelfStatusMeta {
  readonly status: ShelfStatus;
  readonly label: string;
  readonly bilingualLabel: string;
  readonly shortZh: string;
  readonly badgeClass: string;
  readonly dotClass: string;
}

export const SHELF_STATUS_META: Readonly<Record<ShelfStatus, ShelfStatusMeta>> = {
  wishlist: {
    status: 'wishlist',
    label: 'Wishlist',
    bilingualLabel: 'Wishlist 想看/想读',
    shortZh: '想看/想读',
    badgeClass: 'bg-[#FBF3E4] text-[#8E5B13] border-[#E7D0A4]',
    dotClass: 'bg-[#D99126]',
  },
  progress: {
    status: 'progress',
    label: 'Progress',
    bilingualLabel: 'Progress 在看/在读',
    shortZh: '在看/在读',
    badgeClass: 'bg-[#E7F2F9] text-[#175B82] border-[#BBD8EA]',
    dotClass: 'bg-[#3E8EC0]',
  },
  complete: {
    status: 'complete',
    label: 'Complete',
    bilingualLabel: 'Complete 看过/读过',
    shortZh: '看过/读过',
    badgeClass: 'bg-[#EAF2E6] text-[#3B592B] border-[#C4D8B9]',
    dotClass: 'bg-[#6E8F58]',
  },
  dropped: {
    status: 'dropped',
    label: 'Dropped',
    bilingualLabel: 'Dropped 搁置',
    shortZh: '搁置',
    badgeClass: 'bg-[#F3ECE9] text-[#6B5A54] border-[#DCD0C9]',
    dotClass: 'bg-[#94837D]',
  },
};

export const COVER_THEME_PALETTE: Readonly<
  Record<
    CoverTheme,
    {
      readonly bgFrom: string;
      readonly bgTo: string;
      readonly accent: string;
      readonly ink: string;
      readonly label: string;
    }
  >
> = {
  terracotta: {
    bgFrom: '#C95D42',
    bgTo: '#8C3522',
    accent: '#F7D8C8',
    ink: '#FFF8F3',
    label: 'Terracotta',
  },
  indigo: {
    bgFrom: '#0F4470',
    bgTo: '#08253E',
    accent: '#BFD9EE',
    ink: '#F5F9FC',
    label: 'Deep Indigo',
  },
  sage: {
    bgFrom: '#6D8D57',
    bgTo: '#3D542E',
    accent: '#DCEAD2',
    ink: '#F6FAF4',
    label: 'Sage Moss',
  },
  ochre: {
    bgFrom: '#C78A2F',
    bgTo: '#7E5114',
    accent: '#FCE8C2',
    ink: '#FFFDF7',
    label: 'Warm Ochre',
  },
  plum: {
    bgFrom: '#7B4A6E',
    bgTo: '#42233A',
    accent: '#EBD3E4',
    ink: '#FCF7FB',
    label: 'Mulberry Plum',
  },
  slate: {
    bgFrom: '#3B6E8C',
    bgTo: '#1F3E52',
    accent: '#CDE3F0',
    ink: '#F4F9FC',
    label: 'Harbor Slate',
  },
  vermilion: {
    bgFrom: '#A8383B',
    bgTo: '#621C1E',
    accent: '#F5CCD0',
    ink: '#FFF7F7',
    label: 'Cinnabar Red',
  },
  teal: {
    bgFrom: '#2F7A78',
    bgTo: '#184746',
    accent: '#C4E7E6',
    ink: '#F2FAFA',
    label: 'Jade Teal',
  },
};

export function clampRating10(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < 1 || rounded > 10) return null;
  return rounded;
}

export function rating10ToStars(rating10: number | null): number | null {
  const clamped = clampRating10(rating10);
  if (clamped === null) return null;
  return clamped / 2;
}

export function formatStarsNumeric(rating10: number | null): string {
  const stars = rating10ToStars(rating10);
  return stars === null ? 'Unrated' : stars.toFixed(1);
}

export function formatRatingScaleLabel(rating10: number | null): string {
  const clamped = clampRating10(rating10);
  if (clamped === null) return 'Unrated';
  return `${(clamped / 2).toFixed(1)} ★ (${clamped}/10)`;
}

export function getCategoryStatusLabel(category: CulturalCategory, status: ShelfStatus): string {
  const base = SHELF_STATUS_META[status].label;
  const zh = CATEGORY_META[category].statusVerbsZh[status];
  return `${base} ${zh}`;
}
