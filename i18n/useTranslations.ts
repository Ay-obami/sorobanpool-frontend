'use client';

import { useTranslations as useNextIntlTranslations, useLocale } from 'next-intl';
import { locales } from './locales';

/** Keys already warned about in this session, so we warn at most once per key. */
const warnedKeys = new Set<string>();

function getNested(obj: unknown, key: string): unknown {
  let cur: unknown = obj;
  for (const part of key.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

let rawMessagesPromise: Promise<Record<string, Record<string, unknown>>> | null = null;

/** Loads each locale's own (unmerged) messages so we can detect keys that fall back to English. */
function getRawMessages(): Promise<Record<string, Record<string, unknown>>> {
  if (!rawMessagesPromise) {
    rawMessagesPromise = (async () => {
      const raw: Record<string, Record<string, unknown>> = {};
      for (const code of locales) {
        try {
          // eslint-disable-next-line no-await-in-loop
          const mod = await import(`../messages/${code}.json`);
          raw[code] = mod.default as Record<string, unknown>;
        } catch {
          // Locale missing entirely: treat as all keys falling back.
        }
      }
      return raw;
    })();
  }
  return rawMessagesPromise;
}

/**
 * Wrapper around next-intl's `useTranslations` that emits a dev-only warning when a
 * translation key is missing from the current locale and falls back to English.
 *
 * The fallback chain (pcm/ha/yo/ig → en) is defined in `i18n/request.ts` via `deepMerge`,
 * so a missing key never crashes — it resolves to its English value. This wrapper simply
 * surfaces those fallbacks as warnings during development.
 *
 * Usage is identical to next-intl's `useTranslations`:
 *   const t = useTranslations('pool');
 *   t('join');
 */
export function useTranslations(namespace?: string) {
  const locale = useLocale();
  const t = useNextIntlTranslations(namespace);

  return ((key: string, values?: Record<string, unknown>): string => {
    if (
      process.env.NODE_ENV === 'development' &&
      typeof window !== 'undefined' &&
      locale !== 'en' &&
      key != null
    ) {
      void getRawMessages().then((raw) => {
        const keyPresent = getNested(raw[locale] ?? {}, key) !== undefined;
        if (!keyPresent && !warnedKeys.has(key)) {
          warnedKeys.add(key);
          // eslint-disable-next-line no-console
          console.warn(
            `[i18n] Missing translation key "${key}" for locale "${locale}", falling back to English.`,
          );
        }
      });
    }
    return t(key, values) as string;
  }) as ReturnType<typeof useNextIntlTranslations>;
}
