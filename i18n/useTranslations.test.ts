import { describe, expect, it, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../messages/en.json';
import pcm from '../messages/pcm.json';
import errEn from '../messages/errors.en.json';
import errPcm from '../messages/errors.pcm.json';
import { useTranslations } from './useTranslations';

const bundles = {
  en: { ...en, errors: { ...en.errors, ...errEn } },
  pcm: { ...pcm, errors: { ...pcm.errors, ...errPcm } },
};

function Harness({ locale }: { locale: 'en' | 'pcm' }) {
  const t = useTranslations('pool');
  return (
    <div>
      <span data-testid="existing">{t('join')}</span>
      <span data-testid="missing">{t('this.key.does.not.exist')}</span>
    </div>
  );
}

function renderWith(locale: 'en' | 'pcm') {
  return render(
    <NextIntlClientProvider locale={locale} messages={bundles[locale]}>
      <Harness locale={locale} />
    </NextIntlClientProvider>,
  );
}

describe('useTranslations missing key fallback (#233)', () => {
  it('falls back to English for a missing key without crashing', () => {
    const { getByTestId } = renderWith('pcm');
    // Existing key renders in Pidgin.
    expect(getByTestId('existing').textContent).toBe('Join this group buy');
    // Missing key falls back to English instead of crashing or returning the raw key.
    expect(getByTestId('missing').textContent).toBe('Join this group buy');
  });

  it('warns in development when a key falls back', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      renderWith('pcm');
      // The warning fires async after raw messages load; flush microtasks.
      return new Promise((resolve) => setTimeout(resolve, 0)).then(() => {
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('this.key.does.not.exist'),
          expect.stringContaining('pcm'),
        );
        process.env.NODE_ENV = originalEnv;
        warn.mockRestore();
        resolve();
      });
    } finally {
      process.env.NODE_ENV = originalEnv;
      warn.mockRestore();
    }
  });

  it('does not warn for existing keys', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      renderWith('pcm');
      return new Promise((resolve) => setTimeout(resolve, 0)).then(() => {
        const calls = warn.mock.calls.filter((c) =>
          String(c[0]).includes('Missing translation key'),
        );
        expect(calls).toEqual([]);
        process.env.NODE_ENV = originalEnv;
        warn.mockRestore();
        resolve();
      });
    } finally {
      process.env.NODE_ENV = originalEnv;
      warn.mockRestore();
    }
  });
});
