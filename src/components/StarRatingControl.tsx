import React from 'react';
import { Star } from 'lucide-react';

interface StarRatingBadgeProps {
  readonly ratingGrade: number | null;
}

export const StarRatingBadge: React.FC<StarRatingBadgeProps> = ({ ratingGrade }) => {
  if (ratingGrade === null || ratingGrade <= 0) {
    return null;
  }
  const stars = (ratingGrade / 2).toFixed(1).replace(/\.0$/u, '');
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold"
      style={{
        backgroundColor: 'var(--nd-amber-soft)',
        color: 'var(--nd-amber)',
      }}
      title={`Your rating: ${ratingGrade}/10 (${stars} stars)`}
    >
      <Star className="w-3 h-3 fill-current" />
      {ratingGrade}/10
    </span>
  );
};

interface StarRatingPickerProps {
  readonly value: number;
  readonly onChange: (nextGrade: number) => void;
  readonly disabled?: boolean;
}

export const StarRatingPicker: React.FC<StarRatingPickerProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(0)}
          className="px-2 py-1 rounded-md text-xs font-medium cursor-pointer"
          style={{
            backgroundColor: value === 0 ? 'var(--nd-accent-soft)' : 'var(--nd-surface-muted)',
            color: value === 0 ? 'var(--nd-accent)' : 'var(--nd-text-muted)',
            border:
              value === 0
                ? '1px solid var(--nd-accent-border)'
                : '1px solid var(--nd-border)',
          }}
        >
          Unrated
        </button>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((grade) => {
          const active = value === grade;
          return (
            <button
              key={grade}
              type="button"
              disabled={disabled}
              onClick={() => onChange(grade)}
              aria-label={`Rate ${grade} out of 10`}
              className="w-7 h-7 rounded-md text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: active
                  ? 'var(--nd-amber)'
                  : grade <= value
                    ? 'var(--nd-amber-soft)'
                    : 'var(--nd-surface-muted)',
                color: active
                  ? '#ffffff'
                  : grade <= value
                    ? 'var(--nd-amber)'
                    : 'var(--nd-text-muted)',
                border: active
                  ? '1px solid var(--nd-amber)'
                  : '1px solid var(--nd-border)',
              }}
            >
              {grade}
            </button>
          );
        })}
      </div>
      <div className="text-xs" style={{ color: 'var(--nd-text-subtle)' }}>
        {value > 0
          ? `${value}/10 (${(value / 2).toFixed(1)} / 5.0 stars)`
          : 'No rating selected (0 clears rating on save)'}
      </div>
    </div>
  );
};
