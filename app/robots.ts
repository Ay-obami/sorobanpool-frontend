import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/config';

/** Routes that need a signed-in session or hold personal data are kept out of search (#332). */
export const PRIVATE_PREFIXES = [
  '/admin',
  '/arbiter',
  '/supplier',
  '/organize',
  '/settings',
  '/history',
  '/disputes',
  '/onboarding',
  '/pools',
  '/api',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: PRIVATE_PREFIXES }],
    sitemap: SITE_URL ? new URL('/sitemap.xml', SITE_URL).toString() : undefined,
  };
}
