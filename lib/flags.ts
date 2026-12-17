/**
 * Typed feature flags (#333). Each flag reads `NEXT_PUBLIC_FLAG_<NAME>`:
 * `1`, `true`, `on` or `yes` enable it; `0`, `false`, `off` or `no` disable it.
 * Anything else, including an unset variable, falls back to the default below.
 *
 * Tests call `resolveFlags` with their own environment object, so overrides
 * need no build or global mutation.
 */
export const FLAG_DEFAULTS = {
  /** Shows the offline banner with a retry control (#330). */
  offlineBanner: true,
  /** Emits JSON-LD on public pool pages (#331). */
  poolStructuredData: true,
  /** Serves `/sitemap.xml` for public routes (#332). Needs NEXT_PUBLIC_SITE_URL. */
  sitemap: true,
} as const;

export type FlagName = keyof typeof FLAG_DEFAULTS;
export type Flags = Record<FlagName, boolean>;

export function parseFlag(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  const value = raw.trim().toLowerCase();
  if (['1', 'true', 'on', 'yes'].includes(value)) return true;
  if (['0', 'false', 'off', 'no'].includes(value)) return false;
  return fallback;
}

export function resolveFlags(env: Partial<Record<string, string | undefined>>): Flags {
  return {
    offlineBanner: parseFlag(env.NEXT_PUBLIC_FLAG_OFFLINE_BANNER, FLAG_DEFAULTS.offlineBanner),
    poolStructuredData: parseFlag(env.NEXT_PUBLIC_FLAG_POOL_STRUCTURED_DATA, FLAG_DEFAULTS.poolStructuredData),
    sitemap: parseFlag(env.NEXT_PUBLIC_FLAG_SITEMAP, FLAG_DEFAULTS.sitemap),
  };
}

// Next only inlines NEXT_PUBLIC_* values referenced by their full literal name, so they are read here explicitly.
export const FLAGS: Flags = resolveFlags({
  NEXT_PUBLIC_FLAG_OFFLINE_BANNER: process.env.NEXT_PUBLIC_FLAG_OFFLINE_BANNER,
  NEXT_PUBLIC_FLAG_POOL_STRUCTURED_DATA: process.env.NEXT_PUBLIC_FLAG_POOL_STRUCTURED_DATA,
  NEXT_PUBLIC_FLAG_SITEMAP: process.env.NEXT_PUBLIC_FLAG_SITEMAP,
});
