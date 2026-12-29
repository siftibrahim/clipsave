import React, { useId } from 'react';
import { useApp } from '../context/AppContext';

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
  inverted?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  showWordmark = true,
  inverted = false,
}) => {
  const reactId = useId();
  const gradId = `csLogoGrad_${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { settings } = useApp();
  const rawName = (settings.siteName || 'TWING BOX').trim() || 'TWING BOX';
  const nameParts = rawName.split(/\s+/);
  const firstWord = nameParts.length > 1 ? nameParts.slice(0, -1).join(' ') : rawName;
  const lastWord = nameParts.length > 1 ? nameParts[nameParts.length - 1] : '';
  const customLogo = (settings.logoUrl || '').trim();

  return (
    <span className="inline-flex items-center gap-2 select-none whitespace-nowrap shrink-0">
      {customLogo ? (
        <img
          src={customLogo}
          alt={rawName}
          width={size}
          height={size}
          style={{ width: size, height: size }}
          className="rounded-lg object-cover shrink-0 block"
        />
      ) : (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="shrink-0 block"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={inverted ? '#FFFFFF' : '#FF4D6D'} />
              <stop offset="100%" stopColor={inverted ? '#FFE4E6' : '#E11D48'} />
            </linearGradient>
          </defs>
          <rect
            width="64"
            height="64"
            rx="16"
            fill={inverted ? '#FFFFFF' : `url(#${gradId})`}
          />
          <path
            d="M22 16.5C22 14.8 23.8 13.7 25.3 14.6L45.8 27C47.2 27.8 47.2 30 45.8 30.8L25.3 43.2C23.8 44.1 22 43 22 41.3V16.5Z"
            fill={inverted ? '#F43F5E' : '#FFFFFF'}
          />
          <rect
            x="18"
            y="46.5"
            width="28"
            height="5"
            rx="2.5"
            fill={inverted ? '#F43F5E' : '#FFFFFF'}
          />
          <path
            d="M31.5 22V33.5M31.5 33.5L26.8 29M31.5 33.5L36.2 29"
            stroke={inverted ? '#FFFFFF' : '#E11D48'}
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {showWordmark && (
        <span
          className={`font-display text-lg font-extrabold tracking-tight ${
            inverted ? 'text-white' : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          {firstWord}
          {lastWord && (
            <>
              {' '}
              <span className={inverted ? 'text-amber-200' : 'text-rose-600 dark:text-rose-500'}>
                {lastWord}
              </span>
            </>
          )}
        </span>
      )}
    </span>
  );
};
