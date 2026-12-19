import React from 'react';

interface NeoDbLogoProps {
  readonly compact?: boolean;
  readonly size?: number;
}

export const NeoDbLogo: React.FC<NeoDbLogoProps> = ({ compact = false, size = 36 }) => {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 96 96"
        width={size}
        height={size}
        className="shrink-0"
        role="img"
        aria-label="NeoDB emblem"
      >
        <defs>
          <mask
            id="neodb-emblem-asterisk"
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width="96"
            height="96"
          >
            <rect x="0" y="0" width="96" height="96" fill="#fff" />
            <path
              d="M57 30.5V22 M57 30.5L65.085 27.873 M57 30.5L61.996 37.377 M57 30.5L52.004 37.377 M57 30.5L48.915 27.873"
              fill="none"
              stroke="#000"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </mask>
        </defs>
        <g mask="url(#neodb-emblem-asterisk)">
          <path
            fill="#8EAD78"
            d="M 22 16 L 74 16 A 6 6 0 0 1 80 22 L 80 38 A 6 6 0 0 1 74 44 L 71.3246 44 A 4.2 4.2 0 0 0 68.4495 51.2617 A 6.5 6.5 0 1 1 59.5505 51.2617 A 4.2 4.2 0 0 0 56.6754 44 L 37.3246 44 A 0.2 0.2 0 0 1 37.1877 43.6542 A 10.5 10.5 0 1 0 22.8123 43.6542 A 0.2 0.2 0 0 1 22.6754 44 L 22 44 A 6 6 0 0 1 16 38 L 16 22 A 6 6 0 0 1 22 16 Z"
          />
          <path
            fill="#4A9FD0"
            d="M 22 48 L 22.6754 48 A 4.2 4.2 0 0 0 25.5505 40.7383 A 6.5 6.5 0 1 1 34.4495 40.7383 A 4.2 4.2 0 0 0 37.3246 48 L 38 48 A 6 6 0 0 1 44 54 L 44 56.6754 A 0.2 0.2 0 0 1 43.6542 56.8123 A 10.5 10.5 0 1 0 43.6542 71.1877 A 0.2 0.2 0 0 1 44 71.3246 L 44 74 A 6 6 0 0 1 38 80 L 22 80 A 6 6 0 0 1 16 74 L 16 54 A 6 6 0 0 1 22 48 Z"
          />
          <path
            fill="#E9795D"
            d="M 54 48 L 56.6754 48 A 0.2 0.2 0 0 1 56.8123 48.3458 A 10.5 10.5 0 1 0 71.1877 48.3458 A 0.2 0.2 0 0 1 71.3246 48 L 74 48 A 6 6 0 0 1 80 54 L 80 74 A 6 6 0 0 1 74 80 L 54 80 A 6 6 0 0 1 48 74 L 48 71.3246 A 4.2 4.2 0 0 0 40.7383 68.4495 A 6.5 6.5 0 1 1 40.7383 59.5505 A 4.2 4.2 0 0 0 48 56.6754 L 48 54 A 6 6 0 0 1 54 48 Z"
          />
        </g>
      </svg>
      <div className="leading-tight">
        <div
          className="nd-editorial text-xl font-bold tracking-tight"
          style={{ color: 'var(--nd-accent)' }}
        >
          NeoDB
        </div>
        {!compact && (
          <div className="text-[11px] italic -mt-0.5" style={{ color: 'var(--nd-text-subtle)' }}>
            cultural catalog companion
          </div>
        )}
      </div>
    </div>
  );
};
