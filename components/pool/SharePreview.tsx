'use client';
import { useTranslations } from 'next-intl';
import { ProductImage } from './ProductImage';
import { UserText } from '@/components/ui/UserText';

export function SharePreview({ title, image }: { title: string; image?: string }) {
  const t = useTranslations('organize');
  return (
    <section aria-label={t('sharePreview')} className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4">
      <h2 className="font-semibold">{t('sharePreview')}</h2>
      <p className="text-sm text-neutral-700">{t('sharePreviewHelp')}</p>
      <ProductImage key={image ?? ''} src={image} alt={title} />
      <UserText as="p" className="text-lg font-bold" value={title} />
    </section>
  );
}
