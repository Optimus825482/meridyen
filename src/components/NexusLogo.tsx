import React, { useId } from 'react';

interface NexusMarkProps {
  size?: number;
  className?: string;
}

export const NexusMark: React.FC<NexusMarkProps> = ({ size = 28, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `nx-bg-${uid}`;
  const bridgeId = `nx-bridge-${uid}`;
  const pillarLId = `nx-pl-${uid}`;
  const pillarRId = `nx-pr-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#171c31" />
          <stop offset="55%" stopColor="#232b48" />
          <stop offset="100%" stopColor="#14182a" />
        </linearGradient>
        <linearGradient id={bridgeId} x1="18" y1="16" x2="46" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ebb57f" />
          <stop offset="50%" stopColor="#c96144" />
          <stop offset="100%" stopColor="#ebb57f" />
        </linearGradient>
        <linearGradient id={pillarLId} x1="19" y1="15" x2="19" y2="49" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fffaf0" />
          <stop offset="100%" stopColor="#d7cbb8" />
        </linearGradient>
        <linearGradient id={pillarRId} x1="45" y1="15" x2="45" y2="49" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f0be88" />
          <stop offset="100%" stopColor="#b86f50" />
        </linearGradient>
      </defs>

      <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${bgId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="14.25"
        stroke="#e4a672"
        strokeOpacity="0.34"
        strokeWidth="1.5"
      />

      <polygon
        points="32,9.5 51.5,20.75 51.5,43.25 32,54.5 12.5,43.25 12.5,20.75"
        stroke="#e4a672"
        strokeOpacity="0.18"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      <rect x="16.5" y="16" width="6.2" height="32" rx="3.1" fill={`url(#${pillarLId})`} />
      <rect x="41.3" y="16" width="6.2" height="32" rx="3.1" fill={`url(#${pillarRId})`} />

      <path
        d="M19.6 19.2 L44.4 44.8"
        stroke={`url(#${bridgeId})`}
        strokeWidth="6.2"
        strokeLinecap="round"
      />
      <path
        d="M19.6 44.5 L44.4 19.5"
        stroke="#e4a672"
        strokeOpacity="0.25"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      <polygon
        points="32,27.2 36.8,32 32,36.8 27.2,32"
        fill="#171c31"
        stroke="#faf6ee"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="32" r="1.8" fill="#ebb57f" />
    </svg>
  );
};

interface NexusLogoProps {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
  compact?: boolean;
}

export const NexusLogo: React.FC<NexusLogoProps> = ({
  size = 30,
  showWordmark = true,
  subtitle,
  compact = false,
}) => {
  return (
    <div className="inline-flex items-center gap-2.5 min-w-0">
      <NexusMark size={size} className="shadow-sm" />
      {showWordmark && (
        <div className="min-w-0 leading-none">
          <div
            className={`font-head font-extrabold tracking-[0.06em] text-[var(--ink)] whitespace-nowrap uppercase ${
              compact ? 'text-[14px]' : 'text-[17px]'
            }`}
          >
            NEXUS
          </div>
          {subtitle && (
            <div className="mt-0.5 text-[9.5px] font-mono tracking-[0.14em] uppercase text-[var(--accent)] truncate">
              {subtitle}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
