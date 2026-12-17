'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { useRequireAuth } from '@/lib/auth';
import { isSupplierOpenPath } from '@/lib/supplier-kyb';
import { useSession } from '@/lib/store';

/**
 * The supplier area is for supplier accounts. The home page and the verification page stay open to any signed-in
 * user, because that is where an account applies to become a supplier. Everything else needs the SUPPLIER role.
 */
export default function SupplierLayout({ children }: { children: ReactNode }) {
  const t = useTranslations('supplier.gate');
  const common = useTranslations('common');
  const pathname = usePathname();
  const { ready } = useRequireAuth();
  const me = useSession((s) => s.me);
  if (!ready) return <p>{common('loading')}</p>;
  if (isSupplierOpenPath(pathname) || me?.roles.includes('SUPPLIER')) return <>{children}</>;
  return (
    <div role="status" className="space-y-3 rounded-xl bg-amber-50 p-4">
      <h1 className="text-lg font-bold">{t('title')}</h1>
      <p>{t('body')}</p>
      <Link href="/supplier" className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-800 px-4 font-bold text-white">{t('cta')}</Link>
    </div>
  );
}
