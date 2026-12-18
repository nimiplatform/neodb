import { CATEGORY_META, clampRating10, rating10ToStars, SHELF_STATUS_META } from './config';
import { createStarterNeoDbState } from './starterData';
import {
  COVER_THEMES,
  CULTURAL_CATEGORIES,
  SHELF_STATUSES,
  type CatalogItem,
  type CoverTheme,
  type CulturalCategory,
  type CuratedCollection,
  type NeoDbState,
  type ShelfStatus,
} from './types';

export const NEODB_STORAGE_KEY = 'neodb.nimi.catalog.v1';

function isCulturalCategory(value: unknown): value is CulturalCategory {
  return typeof value === 'string' && (CULTURAL_CATEGORIES as readonly string[]).includes(value);
}

function isShelfStatus(value: unknown): value is ShelfStatus {
  return typeof value === 'string' && (SHELF_STATUSES as readonly string[]).includes(value);
}

function isCoverTheme(value: unknown): value is CoverTheme {
  return typeof value === 'string' && (COVER_THEMES as readonly string[]).includes(value);
}

export function normalizeCulturalCategory(
  raw: unknown,
  fallback: CulturalCategory = 'book',
): CulturalCategory {
  if (isCulturalCategory(raw)) return raw;
  if (typeof raw !== 'string') return fallback;
  const key = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (key === 'book' || key === 'books' || key === 'novel' || key === 'literature') return 'book';
  if (key === 'movie' || key === 'movies' || key === 'film' || key === 'cinema') return 'movie';
  if (key === 'tv' || key === 'tvseries' || key === 'tvshow' || key === 'series' || key === 'drama') return 'tv';
  if (key === 'music' || key === 'album' || key === 'musicalbum' || key === 'musicalbums' || key === 'record') return 'music';
  if (key === 'game' || key === 'games' || key === 'videogame' || key === 'videogames') return 'game';
  if (key === 'podcast' || key === 'podcasts' || key === 'audio') return 'podcast';
  return fallback;
}

export function normalizeShelfStatus(
  raw: unknown,
  fallback: ShelfStatus = 'complete',
): ShelfStatus {
  if (isShelfStatus(raw)) return raw;
  if (typeof raw !== 'string') return fallback;
  const key = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (key === 'wishlist' || key === 'wish' || key === 'planned' || key === 'toread' || key === 'towatch') return 'wishlist';
  if (key === 'progress' || key === 'inprogress' || key === 'doing' || key === 'reading' || key === 'watching') return 'progress';
  if (key === 'complete' || key === 'completed' || key === 'done' || key === 'read' || key === 'watched') return 'complete';
  if (key === 'dropped' || key === 'shelved' || key === 'paused' || key === 'abandoned') return 'dropped';
  return fallback;
}

function sanitizeTags(raw: unknown): string[] {
  const rawList = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;|]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'string') continue;
    const cleaned = entry.trim().replace(/^#/, '');
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 12) break;
  }
  return out;
}

function sanitizeYear(raw: unknown): number | null {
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

function sanitizeDate(raw: unknown, fallbackIso: string): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.trim())) {
    return raw.trim().slice(0, 10);
  }
  return fallbackIso.slice(0, 10);
}

function sanitizeItem(raw: unknown, index: number): CatalogItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) return null;

  const now = new Date().toISOString();
  const category = normalizeCulturalCategory(obj.category, 'book');
  const status = normalizeShelfStatus(obj.status, 'complete');

  let rating10: number | null = null;
  if (typeof obj.rating10 === 'number') {
    rating10 = clampRating10(obj.rating10);
  } else if (typeof obj.stars === 'number' && Number.isFinite(obj.stars)) {
    rating10 = clampRating10(obj.stars * 2);
  } else if (typeof obj.rating10 === 'string' && obj.rating10.trim()) {
    const num = Number.parseFloat(obj.rating10);
    rating10 = Number.isFinite(num) ? clampRating10(num) : null;
  }

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `neodb-item-${Date.now().toString(36)}-${index}`,
    title,
    originalTitle: typeof obj.originalTitle === 'string' ? obj.originalTitle.trim() : '',
    category,
    status,
    rating10,
    year: sanitizeYear(obj.year),
    creator: typeof obj.creator === 'string' ? obj.creator.trim() : '',
    subtitle: typeof obj.subtitle === 'string' ? obj.subtitle.trim() : '',
    tags: sanitizeTags(obj.tags),
    briefComment: typeof obj.briefComment === 'string' ? obj.briefComment.trim() : '',
    reviewTitle: typeof obj.reviewTitle === 'string' ? obj.reviewTitle.trim() : '',
    reviewBody: typeof obj.reviewBody === 'string' ? obj.reviewBody.trim() : '',
    markedDate: sanitizeDate(obj.markedDate, now),
    coverTheme: isCoverTheme(obj.coverTheme)
      ? obj.coverTheme
      : CATEGORY_META[category].defaultCoverTheme,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : now,
  };
}

function sanitizeCollection(
  raw: unknown,
  validItemIds: ReadonlySet<string>,
  index: number,
): CuratedCollection | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) return null;

  const now = new Date().toISOString();
  const itemIds = Array.isArray(obj.itemIds)
    ? [...new Set(obj.itemIds.filter((id): id is string => typeof id === 'string' && validItemIds.has(id)))]
    : [];

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `col-${Date.now().toString(36)}-${index}`,
    name,
    subtitle: typeof obj.subtitle === 'string' ? obj.subtitle.trim() : '',
    description: typeof obj.description === 'string' ? obj.description.trim() : '',
    curatorTag: typeof obj.curatorTag === 'string' && obj.curatorTag.trim() ? obj.curatorTag.trim() : 'Curated List',
    itemIds,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : now,
  };
}

export function loadNeoDbState(): NeoDbState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createStarterNeoDbState();
  }
  try {
    const raw = window.localStorage.getItem(NEODB_STORAGE_KEY);
    if (!raw) return createStarterNeoDbState();
    return importCatalogJson(raw);
  } catch {
    return createStarterNeoDbState();
  }
}

export function saveNeoDbState(state: NeoDbState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(NEODB_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors gracefully.
  }
}

export function exportCatalogJson(state: NeoDbState): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      source: 'NeoDB (Nimi Local-First Edition)',
      items: state.items,
      collections: state.collections,
    },
    null,
    2,
  );
}

export function importCatalogJson(rawText: string): NeoDbState {
  const parsed = JSON.parse(rawText) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid NeoDB JSON archive: expected an object.');
  }
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.items)) {
    throw new Error('Invalid NeoDB JSON archive: missing "items" array.');
  }
  const items = obj.items
    .map((entry, idx) => sanitizeItem(entry, idx))
    .filter((entry): entry is CatalogItem => entry !== null);

  const validIds = new Set(items.map((item) => item.id));
  const collections = Array.isArray(obj.collections)
    ? obj.collections
        .map((col, idx) => sanitizeCollection(col, validIds, idx))
        .filter((col): col is CuratedCollection => col !== null)
    : [];

  return {
    version: 1,
    items,
    collections,
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const CSV_HEADERS = [
  'title',
  'originalTitle',
  'category',
  'status',
  'rating10',
  'stars',
  'year',
  'creator',
  'subtitle',
  'markedDate',
  'tags',
  'briefComment',
  'reviewTitle',
  'reviewBody',
] as const;

export function exportCatalogCsv(items: readonly CatalogItem[]): string {
  const headerLine = CSV_HEADERS.join(',');
  const rows = items.map((item) => {
    const stars = rating10ToStars(item.rating10);
    return [
      escapeCsvCell(item.title),
      escapeCsvCell(item.originalTitle),
      escapeCsvCell(item.category),
      escapeCsvCell(item.status),
      escapeCsvCell(item.rating10),
      escapeCsvCell(stars !== null ? stars.toFixed(1) : ''),
      escapeCsvCell(item.year),
      escapeCsvCell(item.creator),
      escapeCsvCell(item.subtitle),
      escapeCsvCell(item.markedDate),
      escapeCsvCell(item.tags.join('; ')),
      escapeCsvCell(item.briefComment),
      escapeCsvCell(item.reviewTitle),
      escapeCsvCell(item.reviewBody),
    ].join(',');
  });
  return [headerLine, ...rows].join('\n');
}

function parseCsvRows(rawCsv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const normalized = rawCsv.replace(/^\uFEFF/, '');

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (normalized[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) {
    rows.push(row);
  }
  return rows;
}

export function importCatalogCsv(rawCsv: string): CatalogItem[] {
  const rows = parseCsvRows(rawCsv);
  if (rows.length < 2) {
    throw new Error('CSV file must contain a header row and at least one catalog entry.');
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const colIndex = (candidates: readonly string[]): number => {
    for (const candidate of candidates) {
      const idx = headers.indexOf(candidate);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const titleIdx = colIndex(['title', 'name', 'work']);
  if (titleIdx === -1) {
    throw new Error('CSV header must include a "title" column.');
  }

  const origIdx = colIndex(['originaltitle', 'alttitle', 'zhtitle']);
  const categoryIdx = colIndex(['category', 'type', 'mediatype', 'domain']);
  const statusIdx = colIndex(['status', 'shelf', 'exclusiveshelf', 'state']);
  const rating10Idx = colIndex(['rating10', 'ratinggrade', 'score10', 'score']);
  const starsIdx = colIndex(['stars', 'myrating', 'rating']);
  const yearIdx = colIndex(['year', 'yearpublished', 'releaseyear']);
  const creatorIdx = colIndex(['creator', 'author', 'director', 'artist', 'developer']);
  const subtitleIdx = colIndex(['subtitle', 'publisher', 'edition', 'studio']);
  const dateIdx = colIndex(['markeddate', 'dateread', 'dateadded', 'date']);
  const tagsIdx = colIndex(['tags', 'bookshelves', 'genres']);
  const commentIdx = colIndex(['briefcomment', 'comment', 'notes']);
  const reviewTitleIdx = colIndex(['reviewtitle']);
  const reviewBodyIdx = colIndex(['reviewbody', 'myreview', 'review']);

  const readCell = (cells: string[], idx: number): string =>
    idx >= 0 && idx < cells.length ? cells[idx].trim() : '';

  const imported: CatalogItem[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const cells = rows[r];
    const title = readCell(cells, titleIdx);
    if (!title) continue;

    const rawRating10 = readCell(cells, rating10Idx);
    const rawStars = readCell(cells, starsIdx);
    let rating10: number | null = null;
    if (rawRating10) {
      const parsed = Number.parseFloat(rawRating10);
      rating10 = Number.isFinite(parsed) ? clampRating10(parsed) : null;
    } else if (rawStars) {
      const parsed = Number.parseFloat(rawStars);
      if (Number.isFinite(parsed) && parsed > 0) {
        rating10 = parsed <= 5 ? clampRating10(parsed * 2) : clampRating10(parsed);
      }
    }

    const item = sanitizeItem(
      {
        title,
        originalTitle: readCell(cells, origIdx),
        category: readCell(cells, categoryIdx) || 'book',
        status: readCell(cells, statusIdx) || 'complete',
        rating10,
        year: readCell(cells, yearIdx),
        creator: readCell(cells, creatorIdx),
        subtitle: readCell(cells, subtitleIdx),
        markedDate: readCell(cells, dateIdx),
        tags: readCell(cells, tagsIdx),
        briefComment: readCell(cells, commentIdx),
        reviewTitle: readCell(cells, reviewTitleIdx),
        reviewBody: readCell(cells, reviewBodyIdx),
      },
      r,
    );
    if (item) imported.push(item);
  }

  if (imported.length === 0) {
    throw new Error('No valid catalog entries found in CSV file.');
  }

  return imported;
}

function renderMarkdownStars(rating10: number | null): string {
  const stars = rating10ToStars(rating10);
  if (stars === null) return 'Unrated';
  const full = Math.floor(stars);
  const hasHalf = stars - full >= 0.5;
  const empty = 5 - full - (hasHalf ? 1 : 0);
  return `${'★'.repeat(full)}${hasHalf ? '½' : ''}${'☆'.repeat(empty)} (${stars.toFixed(1)}/5 · ${rating10}/10)`;
}

export function exportCatalogMarkdown(state: NeoDbState): string {
  const lines: string[] = [
    '# NeoDB Personal Cultural Catalog',
    '',
    `> Exported ${state.items.length} works across ${state.collections.length} curated collections.`,
    '',
  ];

  for (const status of SHELF_STATUSES) {
    const group = state.items.filter((item) => item.status === status);
    if (group.length === 0) continue;
    const statusMeta = SHELF_STATUS_META[status];
    lines.push(`## ${statusMeta.bilingualLabel} (${group.length})`, '');

    for (const item of group) {
      const cat = CATEGORY_META[item.category];
      const titleLine = item.originalTitle
        ? `### ${item.title} / ${item.originalTitle}`
        : `### ${item.title}`;
      lines.push(titleLine);

      const metaParts = [
        `**${cat.label} ${cat.zhLabel}**`,
        item.creator ? item.creator : null,
        item.year ? String(item.year) : null,
        renderMarkdownStars(item.rating10),
        `Marked ${item.markedDate}`,
      ].filter(Boolean);
      lines.push(`- ${metaParts.join(' · ')}`);

      if (item.tags.length > 0) {
        lines.push(`- Tags: ${item.tags.map((t) => `\`#${t}\``).join(' ')}`);
      }
      if (item.briefComment.trim()) {
        lines.push('', `> ${item.briefComment.trim()}`);
      }
      if (item.reviewBody.trim()) {
        lines.push('');
        if (item.reviewTitle.trim()) {
          lines.push(`#### ${item.reviewTitle.trim()}`, '');
        }
        lines.push(item.reviewBody.trim());
      }
      lines.push('');
    }
  }

  if (state.collections.length > 0) {
    lines.push('## Curated Collections 豆列', '');
    const itemById = new Map(state.items.map((item) => [item.id, item]));
    for (const col of state.collections) {
      lines.push(
        col.subtitle ? `### ${col.name} — ${col.subtitle}` : `### ${col.name}`,
      );
      if (col.description.trim()) {
        lines.push('', col.description.trim());
      }
      lines.push('');
      for (const id of col.itemIds) {
        const entry = itemById.get(id);
        if (!entry) continue;
        lines.push(
          `- **${entry.title}**${entry.originalTitle ? ` (${entry.originalTitle})` : ''} — ${CATEGORY_META[entry.category].label}${entry.rating10 ? ` · ${(entry.rating10 / 2).toFixed(1)}★` : ''}`,
        );
      }
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}
