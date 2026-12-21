import type { Metadata, Viewport } from 'next';
import { Noto_Sans } from 'next/font/google';
import './globals.css';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale } from 'next-intl/server';
import { Providers } from '@/components/Providers';
import { Shell } from '@/components/Shell';
import { getLocaleConfig } from '@/i18n/locales';
import { APP_NAME, TAGLINE } from '@/lib/config';

const brandFont = Noto_Sans({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '600', '700'],
  display: 'swap',
  preload: true,
  variable: '--font-brand',
  fallback: ['system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: `Group buying for market traders. ${TAGLINE}.`,
  manifest: '/manifest.webmanifest',
};

// Light theme by default: it reads best in sunlight on a phone.
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#075e4b' };

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  const locale = await getLocale();
  return (
    <html lang={getLocaleConfig(locale).documentLang} className={`${brandFont.variable} h-full antialiased`}>
      <body className="min-h-full bg-[var(--background)]">
        <NextIntlClientProvider>
          <Providers>
            <Shell>{children}</Shell>
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
