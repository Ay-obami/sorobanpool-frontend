import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/config';
import { FLAGS } from '@/lib/flags';

/**
 * Public, unauthenticated routes only (#332). Pool pages are not listed because
 * the app has no public index of pools to enumerate here.
 */
export const PUBLIC_ROUTES = ['/', '/explore', '/help', '/privacy', '/terms'] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  if (!FLAGS.sitemap || !SITE_URL) return [];
  return PUBLIC_ROUTES.map((path) => ({
    url: new URL(path, SITE_URL).toString(),
    changeFrequency: 'weekly',
    priority: path === '/' ? 1 : 0.5,
  }));
}
