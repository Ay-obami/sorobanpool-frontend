'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useServiceWorkerUpdate } from './useServiceWorkerUpdate';

/** Registers the service worker (production only) and shows plain-language update prompts. */
export function ServiceWorker() {
  const t = useTranslations('common');
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => setRegistration(reg))
        .catch(() => undefined);
    }
  }, []);

  const { updateReady, formBlocked, applyUpdate, confirmUpdateDuringForm, cancelFormPrompt, dismissUpdate } =
    useServiceWorkerUpdate(registration);

  return (
    <>
      {updateReady && (
        <aside
          role="status"
          aria-label={t('updateBannerLabel')}
          className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3 border-b border-emerald-950 bg-emerald-900 px-4 py-3 text-sm font-medium text-white shadow-md motion-reduce:transition-none"
        >
          <div className="flex-1 space-y-0.5">
            <p className="font-semibold">{t('updateAvailable')}</p>
            <p className="text-xs text-emerald-100">
              {formBlocked ? t('updateFormWarning') : t('updateAvailableDetail')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {formBlocked ? (
              <>
                <button
                  type="button"
                  onClick={confirmUpdateDuringForm}
                  className="flex min-h-12 min-w-12 items-center justify-center rounded-lg bg-white px-4 py-2 font-bold text-emerald-950 shadow hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-900"
                >
                  {t('reloadAnyway')}
                </button>
                <button
                  type="button"
                  onClick={cancelFormPrompt}
                  className="flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-emerald-700 px-4 py-2 font-semibold text-emerald-100 hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-900"
                >
                  {t('keepEditing')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={applyUpdate}
                  className="flex min-h-12 min-w-12 items-center justify-center rounded-lg bg-white px-4 py-2 font-bold text-emerald-950 shadow hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-900"
                >
                  {t('refreshToUpdate')}
                </button>
                <button
                  type="button"
                  onClick={dismissUpdate}
                  aria-label={t('dismiss')}
                  className="flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-emerald-700 px-4 py-2 font-semibold text-emerald-100 hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-900"
                >
                  {t('dismiss')}
                </button>
              </>
            )}
          </div>
        </aside>
      )}
    </>
  );
}

/** Called on sign-out: the cached pool views contain the user's own commitments. */
export function clearApiCache(): void {
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage('CLEAR_API');
  }
}
