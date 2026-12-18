import { useId } from 'react';
import { CATEGORY_META, COVER_THEME_PALETTE } from '../neodb/config';
import type { CatalogItem } from '../neodb/types';

function truncateLabel(value: string, maxLen: number): string {
  const clean = value.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

export function EditorialCover({
  item,
  size = 'card',
}: {
  readonly item: Pick<
    CatalogItem,
    'title' | 'originalTitle' | 'category' | 'creator' | 'year' | 'coverTheme'
  >;
  readonly size?: 'mini' | 'card';
}) {
  const uid = useId();
  const palette = COVER_THEME_PALETTE[item.coverTheme];
  const catMeta = CATEGORY_META[item.category];
  const isSquare = item.category === 'music' || item.category === 'podcast';

  const dimensionsClass =
    size === 'mini'
      ? isSquare
        ? 'w-14 h-14'
        : 'w-12 h-16'
      : isSquare
        ? 'w-20 h-20 sm:w-24 sm:h-24'
        : 'w-20 h-28 sm:w-24 sm:h-34';

  const viewW = isSquare ? 140 : 120;
  const viewH = isSquare ? 140 : 172;

  return (
    <div
      className={`${dimensionsClass} shrink-0 rounded-lg overflow-hidden shadow-sm ring-1 ring-black/10`}
    >
      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        className="w-full h-full block"
        role="img"
        aria-label={`${item.title} ${catMeta.label} cover`}
      >
        <defs>
          <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={palette.bgFrom} />
            <stop offset="100%" stopColor={palette.bgTo} />
          </linearGradient>
        </defs>
        <rect width={viewW} height={viewH} fill={`url(#${uid}-bg)`} />

        {/* Subtle editorial frame & domain motif */}
        <rect
          x="7"
          y="7"
          width={viewW - 14}
          height={viewH - 14}
          rx="4"
          fill="none"
          stroke={palette.accent}
          strokeOpacity="0.32"
          strokeWidth="1"
        />

        {item.category === 'music' && (
          <g opacity="0.22">
            <circle cx={viewW - 22} cy={viewH - 22} r="36" fill="none" stroke={palette.accent} strokeWidth="1.5" />
            <circle cx={viewW - 22} cy={viewH - 22} r="24" fill="none" stroke={palette.accent} strokeWidth="1" />
            <circle cx={viewW - 22} cy={viewH - 22} r="9" fill={palette.accent} />
          </g>
        )}

        {item.category === 'movie' && (
          <g opacity="0.22" fill={palette.accent}>
            <rect x="12" y="14" width="6" height="4" rx="1" />
            <rect x="22" y="14" width="6" height="4" rx="1" />
            <rect x="32" y="14" width="6" height="4" rx="1" />
            <rect x={viewW - 38} y="14" width="6" height="4" rx="1" />
            <rect x={viewW - 28} y="14" width="6" height="4" rx="1" />
            <rect x={viewW - 18} y="14" width="6" height="4" rx="1" />
          </g>
        )}

        {item.category === 'book' && (
          <line
            x1="16"
            y1="8"
            x2="16"
            y2={viewH - 8}
            stroke={palette.accent}
            strokeOpacity="0.28"
            strokeWidth="1.5"
          />
        )}

        {item.category === 'podcast' && (
          <g opacity="0.26" stroke={palette.accent} strokeWidth="2" strokeLinecap="round">
            <line x1={viewW - 36} y1={viewH - 28} x2={viewW - 36} y2={viewH - 16} />
            <line x1={viewW - 29} y1={viewH - 36} x2={viewW - 29} y2={viewH - 12} />
            <line x1={viewW - 22} y1={viewH - 32} x2={viewW - 22} y2={viewH - 14} />
            <line x1={viewW - 15} y1={viewH - 25} x2={viewW - 15} y2={viewH - 18} />
          </g>
        )}

        {item.category === 'game' && (
          <polygon
            points={`${viewW - 34},${viewH - 16} ${viewW - 14},${viewH - 36} ${viewW - 14},${viewH - 16}`}
            fill={palette.accent}
            opacity="0.2"
          />
        )}

        {item.category === 'tv' && (
          <rect
            x="14"
            y={viewH - 32}
            width={viewW - 28}
            height="2"
            fill={palette.accent}
            opacity="0.28"
          />
        )}

        {/* Domain kicker */}
        <text
          x={item.category === 'book' ? 23 : 14}
          y={item.category === 'movie' ? 32 : 26}
          fill={palette.accent}
          fontSize="8.5"
          fontWeight="700"
          letterSpacing="0.08em"
        >
          {catMeta.label.toUpperCase()}
        </text>

        {/* Primary display title */}
        <text
          x={item.category === 'book' ? 23 : 14}
          y={item.category === 'movie' ? 54 : 49}
          fill={palette.ink}
          fontSize={size === 'mini' ? '12' : '12.5'}
          fontWeight="700"
          fontFamily="Georgia, 'Songti SC', serif"
        >
          {truncateLabel(item.title, size === 'mini' ? 11 : 13)}
        </text>

        {item.originalTitle && size !== 'mini' && (
          <text
            x={item.category === 'book' ? 23 : 14}
            y={item.category === 'movie' ? 72 : 67}
            fill={palette.accent}
            fontSize="10"
            opacity="0.92"
          >
            {truncateLabel(item.originalTitle, 10)}
          </text>
        )}

        {/* Bottom colophon */}
        {size !== 'mini' && (
          <>
            <text
              x={item.category === 'book' ? 23 : 14}
              y={viewH - 28}
              fill={palette.accent}
              fontSize="8.5"
              opacity="0.88"
            >
              {truncateLabel(item.creator || catMeta.zhLabel, 14)}
            </text>
            <text
              x={item.category === 'book' ? 23 : 14}
              y={viewH - 16}
              fill={palette.ink}
              fontSize="8"
              opacity="0.72"
            >
              {item.year ?? catMeta.zhLabel}
            </text>
          </>
        )}
      </svg>
    </div>
  );
}
