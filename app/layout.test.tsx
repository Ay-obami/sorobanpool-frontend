import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const fontCalls: Array<Record<string, unknown>> = [];

vi.mock('next/font/google', () => ({
  Noto_Sans: (opts: Record<string, unknown>) => {
    fontCalls.push(opts);
    return { variable: '--font-brand', className: 'brand-font' };
  },
}));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'yo',
}));
vi.mock('@/components/Providers', () => ({
  Providers: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/Shell', () => ({
  Shell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

describe('Brand font configuration (#273)', () => {
  it('configures Latin + Latin-ext subsets, font-display swap, and preloaded critical weights', async () => {
    const { default: RootLayout } = await import('./layout');
    expect(fontCalls).toHaveLength(1);
    const opts = fontCalls[0];
    expect(opts.subsets).toEqual(expect.arrayContaining(['latin', 'latin-ext']));
    expect(opts.display).toBe('swap');
    expect(opts.preload).toBe(true);
    expect(opts.weight).toEqual(expect.arrayContaining(['400', '600', '700']));
    expect(opts.variable).toBe('--font-brand');

    const markup = renderToStaticMarkup(await RootLayout({ children: <p>Hello</p>, params: Promise.resolve({}) }));
    expect(markup).toContain('--font-brand');
  });

  it('wires --font-brand into --font-sans in globals.css', () => {
    const css = fs.readFileSync(path.resolve(__dirname, './globals.css'), 'utf8');
    expect(css).toContain('--font-sans: var(--font-brand)');
  });
});
