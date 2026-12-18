import { useId } from 'react';
import { clampRating10, rating10ToStars } from '../neodb/config';

const STAR_PATH =
  'M12 2.4l2.92 5.91 6.53.95-4.72 4.6 1.11 6.5L12 17.28 6.16 20.36l1.11-6.5-4.72-4.6 6.53-.95L12 2.4z';

export interface StarRatingDisplayProps {
  readonly rating10: number | null;
  readonly size?: 'sm' | 'md';
  readonly showNumeric?: boolean;
}

export function StarRatingDisplay({
  rating10,
  size = 'sm',
  showNumeric = true,
}: StarRatingDisplayProps) {
  const uid = useId();
  const clamped = clampRating10(rating10);
  const stars = rating10ToStars(clamped);

  if (clamped === null || stars === null) {
    return (
      <span className="inline-flex items-center gap-1 text-xs italic text-[#8D8275]">
        Unrated
      </span>
    );
  }

  const iconClass = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <span
      className="inline-flex items-center gap-1.5"
      aria-label={`Rated ${stars.toFixed(1)} out of 5 stars (${clamped} out of 10)`}
    >
      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((starIndex) => {
          const fullThreshold = starIndex * 2;
          const halfThreshold = fullThreshold - 1;
          const fillState =
            clamped >= fullThreshold
              ? 'full'
              : clamped >= halfThreshold
                ? 'half'
                : 'empty';
          const clipId = `${uid}-half-${starIndex}`;

          return (
            <svg
              key={starIndex}
              viewBox="0 0 24 24"
              className={iconClass}
            >
              {fillState === 'half' && (
                <defs>
                  <clipPath id={clipId}>
                    <rect x="0" y="0" width="12" height="24" />
                  </clipPath>
                </defs>
              )}
              <path
                d={STAR_PATH}
                fill="#EFE6D8"
                stroke="#D9B796"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              {fillState === 'full' && (
                <path
                  d={STAR_PATH}
                  fill="#E8762C"
                  stroke="#D9621C"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              )}
              {fillState === 'half' && (
                <path
                  d={STAR_PATH}
                  fill="#E8762C"
                  stroke="#D9621C"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                  clipPath={`url(#${clipId})`}
                />
              )}
            </svg>
          );
        })}
      </span>
      {showNumeric && (
        <span className="text-xs font-semibold tabular-nums text-[#8F4A18]">
          {stars.toFixed(1)}
          <span className="text-[11px] font-normal text-[#8D8275] ml-1">
            ({clamped}/10)
          </span>
        </span>
      )}
    </span>
  );
}

export interface StarRatingPickerProps {
  readonly value: number | null;
  readonly onChange: (next: number | null) => void;
}

export function StarRatingPicker({ value, onChange }: StarRatingPickerProps) {
  const clamped = clampRating10(value);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StarRatingDisplay rating10={clamped} size="md" showNumeric />
        {clamped !== null && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-xs text-[#7B6E62] hover:text-[#C95D42] underline underline-offset-2 cursor-pointer"
          >
            Clear rating
          </button>
        )}
      </div>

      <div
        className="grid grid-cols-5 sm:grid-cols-10 gap-1"
        role="radiogroup"
        aria-label="10-point NeoDB star rating"
      >
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => {
          const selected = clamped === score;
          const active = clamped !== null && score <= clamped;
          const starLabel = (score / 2).toFixed(1);
          return (
            <button
              key={score}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(selected ? null : score)}
              title={`${starLabel} ★ (${score}/10)`}
              className={`py-1.5 px-1 rounded-md border text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                selected
                  ? 'bg-[#E8762C] border-[#C95E19] text-white shadow-xs'
                  : active
                    ? 'bg-[#FCE8D5] border-[#EAB68B] text-[#8F4A18]'
                    : 'bg-[#FAF6F0] border-[#E5DDD0] text-[#6D6256] hover:border-[#D99D6B]'
              }`}
            >
              {starLabel}★
            </button>
          );
        })}
      </div>
    </div>
  );
}
