'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, type ReactNode } from 'react';
import { Logo } from '@/components/brand/Logo';
import { ServiceWorker } from '@/components/ServiceWorker';
import { InstallCard } from '@/components/InstallCard';
import { LanguagePicker } from '@/components/LanguagePicker';
import { OfflineBanner } from '@/components/OfflineBanner';
import { FLAGS } from '@/lib/flags';
import { useNetworkQuality } from '@/lib/network';
import { useSession } from '@/lib/store';

// A stable reference: a selector that returns a fresh [] each time makes Zustand 5 re-render forever.
const NO_ROLES: string[] = [];

const baseTabs = [
  { href: '/', key: 'home' },
  { href: '/explore', key: 'explore' },
  { href: '/organize', key: 'organize' },
] as const;

const TESTNET = process.env.NEXT_PUBLIC_STELLAR_NETWORK !== 'mainnet';

const isActive = (href: string, path: string) => (href === '/' ? path === '/' : path.startsWith(href));

/**
 * 360px-first layout: a slim header and a bottom tab bar with 48px+ tap targets; on wide screens the same tabs
 * sit in the header. Only one of the two navs is ever displayed (the other is display:none), so assistive
 * technology sees a single "Main" landmark.
 */
export function Shell({ children }: { children: ReactNode }) {
  const t = useTranslations('nav');
  const f = useTranslations('footer');
  const net = useTranslations('network');
  const path = usePathname();
  const status = useSession((s) => s.status);
  const roles = useSession((s) => s.me?.roles ?? NO_ROLES);
  const network = useNetworkQuality();

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (network.saveData) {
      document.documentElement.dataset.saveData = 'true';
    } else {
      delete document.documentElement.dataset.saveData;
    }
  }, [network.saveData]);

  // Role tabs appear only for people who have the role, so a trader's bar stays four items wide.
  const tabs = [
    ...baseTabs,
    ...(roles.includes('SUPPLIER') ? [{ href: '/supplier', key: 'supplier' } as const] : []),
    ...(roles.includes('ARBITER') ? [{ href: '/arbiter', key: 'arbiter' } as const] : []),
    ...(roles.includes('ADMIN') ? [{ href: '/admin', key: 'admin' } as const] : []),
    { href: '/settings', key: 'settings' } as const,
  ];

  const showNetworkIndicator = !network.online || network.saveData || network.tier !== 'unknown';
  let networkText = '';
  if (!network.online) {
    networkText = net('offline');
  } else if (network.saveData && network.tier === 'slow') {
    networkText = `${net('saveData')} · ${net('slow')}`;
  } else if (network.saveData) {
    networkText = net('saveData');
  } else if (network.tier === 'slow') {
    networkText = net('slow');
  } else if (network.tier === 'fair') {
    networkText = net('fair');
  } else if (network.tier === 'good') {
    networkText = net('good');
  }

  const badgeTone =
    !network.online || network.tier === 'slow' || network.saveData
      ? 'border-amber-300 bg-amber-50 text-amber-900'
      : 'border-neutral-200 bg-neutral-50 text-neutral-700';
  const dotTone =
    !network.online
      ? 'bg-red-600'
      : network.tier === 'slow' || network.saveData
        ? 'bg-amber-600'
        : network.tier === 'fair'
          ? 'bg-amber-500'
          : 'bg-emerald-600';

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col bg-[var(--background)] text-neutral-900">
      <ServiceWorker />
      {FLAGS.offlineBanner && <OfflineBanner />}
      <a href="#main" className="sr-only focus:not-sr-only focus:z-30 absolute top-0 left-0 bg-emerald-900 text-white px-4 py-2 font-semibold rounded-b-lg print:hidden">{t('skipToContent')}</a>
      <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between gap-2 border-b border-neutral-200/80 bg-white/90 px-5 backdrop-blur-xl md:px-10 print:hidden">
        <Link href="/" className="flex min-h-12 min-w-12 items-center"><Logo /></Link>
        <div className="hidden items-center gap-1 md:flex">
          <nav aria-label={t('main')} className="flex items-center">
            {tabs.map(({ href, key }) => (
              <Link key={href} href={href} aria-current={isActive(href, path) ? 'page' : undefined} className={`inline-flex min-h-12 items-center rounded-full px-3 py-2 text-sm font-semibold ${isActive(href, path) ? 'bg-emerald-900 text-white' : 'text-neutral-700 hover:bg-emerald-950/5 hover:text-emerald-950'}`}>
                {t(key)}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          {showNetworkIndicator && (
            <span
              role="status"
              aria-label={`${net('label')}: ${networkText}`}
              data-testid="network-quality-indicator"
              data-network-tier={network.tier}
              data-save-data={network.saveData ? 'true' : 'false'}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${badgeTone}`}
            >
              <span aria-hidden="true" className={`size-2 rounded-full ${dotTone}`} />
              <span>{networkText}</span>
            </span>
          )}
          {status === 'anon' && !path.startsWith('/onboarding') && (
            <Link href="/onboarding" className="flex min-h-12 min-w-12 items-center justify-center rounded-full bg-emerald-900 px-5 text-sm font-semibold text-white shadow-md shadow-emerald-950/15 hover:bg-emerald-800 md:ml-2">
              {t('signIn')}
            </Link>
          )}
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-10 pt-7 md:px-10 md:pb-14 md:pt-10">
        <InstallCard />
        {children}
      </main>
      <footer className="mx-auto w-full max-w-6xl px-4 pb-28 pt-2 text-sm text-neutral-700 md:px-10 md:pb-10 print:hidden">
        <div className="flex flex-col gap-2 border-t border-neutral-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p><span className="font-semibold text-emerald-950">{f('tagline')}</span> <span aria-hidden="true">·</span> {f('built')}</p>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <LanguagePicker compact />
            {TESTNET && <span>{f('testnet')}</span>}
            <a href="https://github.com/SorobanPool" className="inline-flex min-h-12 items-center underline underline-offset-4 hover:text-emerald-900">{f('source')}</a>
          </p>
        </div>
      </footer>
      <nav aria-label={t('main')} className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-md rounded-t-2xl border border-neutral-200/80 bg-white px-2 shadow-[0_-10px_40px_rgba(20,40,30,.08)] md:hidden print:hidden">
        {tabs.map(({ href, key }) => (
          <Link key={href} href={href} aria-current={isActive(href, path) ? 'page' : undefined} className={`m-1 flex min-h-12 flex-1 items-center justify-center rounded-full px-3 text-sm font-semibold ${isActive(href, path) ? 'bg-emerald-900 text-white shadow-md shadow-emerald-950/15' : 'text-neutral-700 hover:bg-emerald-950/5 hover:text-emerald-950'}`}>
            {t(key)}
          </Link>
        ))}
      </nav>
    </div>
  );
}
