import React from 'react';

interface HandUnderlineProps {
  children: React.ReactNode;
}

export const HandUnderline: React.FC<HandUnderlineProps> = ({ children }) => (
  <span className="relative inline-block whitespace-nowrap">
    {children}
    <svg
      viewBox="0 0 180 16"
      fill="none"
      aria-hidden="true"
      className="pointer-events-none absolute left-0 -bottom-[0.18em] w-full h-[0.28em]"
      preserveAspectRatio="none"
    >
      <path
        d="M3 10.5C44 4.2 118 2.8 176 7.5"
        stroke="var(--wood)"
        strokeWidth="3.5"
        strokeLinecap="round"
        pathLength={1}
        className="pro-underline-path"
      />
      <path
        d="M16 13.5C68 9.2 128 8.8 164 11.2"
        stroke="var(--wood-dark)"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.7"
        pathLength={1}
        className="pro-underline-path-2"
      />
    </svg>
  </span>
);
