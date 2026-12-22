import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Clapperboard,
  Disc3,
  Gamepad2,
  Mic,
  Tv,
  Sparkles,
} from 'lucide-react';
import { getCategoryLabel } from '@/api/neodb-client';

interface CoverArtworkProps {
  readonly src: string | null;
  readonly title: string;
  readonly category: string;
  readonly size?: 'card' | 'detail';
}

function getCategoryPalette(category: string): {
  readonly bg: string;
  readonly fg: string;
  readonly icon: React.FC<{ className?: string }>;
} {
  switch (category.toLowerCase()) {
    case 'book':
      return { bg: 'var(--nd-sage-soft)', fg: 'var(--nd-sage)', icon: BookOpen };
    case 'movie':
      return { bg: 'var(--nd-accent-soft)', fg: 'var(--nd-accent)', icon: Clapperboard };
    case 'tv':
      return { bg: 'var(--nd-sky-soft)', fg: 'var(--nd-sky)', icon: Tv };
    case 'music':
    case 'album':
      return { bg: 'var(--nd-amber-soft)', fg: 'var(--nd-amber)', icon: Disc3 };
    case 'game':
      return { bg: 'var(--nd-coral-soft)', fg: 'var(--nd-coral)', icon: Gamepad2 };
    case 'podcast':
      return { bg: 'var(--nd-sky-soft)', fg: 'var(--nd-sky)', icon: Mic };
    default:
      return { bg: 'var(--nd-surface-muted)', fg: 'var(--nd-text-muted)', icon: Sparkles };
  }
}

export const CoverArtwork: React.FC<CoverArtworkProps> = ({
  src,
  title,
  category,
  size = 'card',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [src]);
  const palette = getCategoryPalette(category);
  const Icon = palette.icon;
  const dims = size === 'detail' ? 'w-32 h-44 sm:w-36 sm:h-52' : 'w-20 h-28';

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={`Cover for ${title}`}
        onError={() => setImgFailed(true)}
        className={`${dims} shrink-0 rounded-lg object-cover`}
        style={{
          backgroundColor: 'var(--nd-surface-muted)',
          border: '1px solid var(--nd-border)',
        }}
      />
    );
  }

  return (
    <div
      className={`${dims} shrink-0 rounded-lg flex flex-col items-center justify-center p-2.5 text-center select-none`}
      style={{
        backgroundColor: palette.bg,
        color: palette.fg,
        border: '1px solid color-mix(in srgb, currentColor 22%, transparent)',
      }}
      aria-label={`${getCategoryLabel(category)} cover placeholder for ${title}`}
    >
      <Icon className={size === 'detail' ? 'w-7 h-7 mb-2 opacity-80' : 'w-5 h-5 mb-1.5 opacity-80'} />
      <span className="text-[10px] font-semibold uppercase tracking-wider opacity-85 line-clamp-2">
        {getCategoryLabel(category)}
      </span>
    </div>
  );
};
