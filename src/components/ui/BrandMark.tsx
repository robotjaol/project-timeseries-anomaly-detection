import React from 'react';
import { cn } from '../../lib/utils';

interface BrandMarkProps {
  className?: string;
}

/**
 * Compact geometric SigLab signal mark matching public/favicon.svg.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ className }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    className={cn('h-5 w-5 shrink-0 select-none', className)}
  >
    <defs>
      <linearGradient id="siglab-mark-grad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0a7aff" />
        <stop offset="100%" stopColor="#0055b8" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#siglab-mark-grad)" />
    <path
      d="M11 35H19.5L24.5 23L31.5 44L37.5 17.5L43 35H53"
      stroke="#ffffff"
      strokeWidth="4.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="37.5" cy="17.5" r="3.75" fill="#ffffff" />
  </svg>
);
