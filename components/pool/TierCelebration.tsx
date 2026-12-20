'use client';
import { useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { formatNaira } from '@/lib/format';
import { useSaveData } from '@/lib/network';

interface TierCelebrationProps {
  poolId: string;
  currentPrice: string;
  previousPrice?: string | null;
  tierLevel: number;
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function subscribeMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

const noSubscription = () => () => {};

/**
 * Lightweight, motion-safe banner shown once per tier per device when pool reaches a better tier.
 * Dismissed state remembered per pool and tier in localStorage.
 */
export function TierCelebration({
  poolId,
  currentPrice,
  previousPrice,
  tierLevel,
}: TierCelebrationProps) {
  const t = useTranslations('pool');
  const saveData = useSaveData();
  const storageKey = `tier-celebration-${poolId}-${tierLevel}`;
  const prefersReducedMotion = useSyncExternalStore(subscribeMotion, () => window.matchMedia(REDUCED_MOTION).matches, () => true);
  // The server renders it as dismissed, so nothing flashes before localStorage has been read.
  const dismissed = useSyncExternalStore(noSubscription, () => localStorage.getItem(storageKey) !== null, () => true);
  const [closedKey, setClosedKey] = useState<string | null>(null);
  // Only show if the price actually dropped and we have the previous price.
  const visible = !!previousPrice && !!currentPrice && previousPrice !== currentPrice && !dismissed && closedKey !== storageKey;

  const handleDismiss = () => {
    localStorage.setItem(storageKey, 'true');
    setClosedKey(storageKey);
  };

  if (!visible || !previousPrice) return null;

  const savings = calculateSavings(previousPrice, currentPrice);
  const animationClass = prefersReducedMotion || saveData ? '' : 'animate-slide-in';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl border-2 border-emerald-600 bg-emerald-50 p-4 ${animationClass}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <div className="mb-1 flex items-center gap-2">
            <span className="text-2xl" aria-hidden="true">🎉</span>
            <h3 className="text-lg font-bold text-emerald-900">
              {t('tierReached')}
            </h3>
          </div>
          <p className="text-sm text-emerald-900">
            {t('newPrice')}: <span className="font-bold">₦{currentPrice}</span> per unit
          </p>
          {savings > 0 && (
            <p className="mt-1 text-sm font-medium text-emerald-700">
              {t('savingsNow', { amount: formatNaira(savings) })}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          className="flex min-h-12 min-w-12 items-center justify-center rounded-lg p-2 text-emerald-900 hover:text-emerald-700"
          aria-label="Dismiss"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="size-6"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}

function calculateSavings(oldPrice: string, newPrice: string): number {
  const old = parseFloat(oldPrice.replace(/,/g, ''));
  const current = parseFloat(newPrice.replace(/,/g, ''));
  return Math.max(0, old - current);
}
