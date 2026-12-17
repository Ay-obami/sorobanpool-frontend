import type { PoolView } from '@/lib/types';

/** Only these fields reach the page. Members, supplier contacts and addresses stay out (#331). */
export type PoolJsonLdInput = Pick<PoolView, 'id' | 'shareSlug' | 'state' | 'currentUnitPriceNaira' | 'offer'>;

/**
 * schema.org Product and Offer data for a public pool page (#331). Returns null
 * when the pool has no title, so no empty Product is emitted.
 */
export function buildPoolJsonLd(pool: PoolJsonLdInput, siteUrl?: string): Record<string, unknown> | null {
  const name = pool.offer?.title?.trim();
  if (!name) return null;

  const offer: Record<string, unknown> = {
    '@type': 'Offer',
    priceCurrency: 'NGN',
    availability: pool.state === 'Open' ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
  };
  const price = pool.currentUnitPriceNaira;
  if (price !== null && price !== undefined && String(price) !== '') offer.price = String(price);

  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    offers: offer,
  };
  if (siteUrl) {
    data.url = `${siteUrl.replace(/\/$/, '')}/p/${encodeURIComponent(pool.shareSlug)}`;
  }
  return data;
}

/** Escapes characters that could end the script element early. */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
